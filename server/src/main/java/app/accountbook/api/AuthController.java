package app.accountbook.api;

import app.accountbook.auth.LoginResult;
import app.accountbook.auth.LoginService;
import app.accountbook.auth.PasswordChangeService;
import app.accountbook.auth.PasswordResetConfirmService;
import app.accountbook.auth.PasswordResetService;
import app.accountbook.auth.WithdrawalService;
import app.accountbook.user.SignupConsent;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirements;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 인증. 이 아래의 경로는 모두 POST이고 출처를 먼저 본다({@link AuthRequestFilter}). 토큰이 든 응답은 캐시하지 않는다
 * ({@link SecurityConfig}의 Cache-Control). access token은 본문으로, refresh token은 쿠키로만 준다({@link RefreshCookie}).
 */
@RestController
@RequestMapping("/api/v1/auth")
class AuthController {

    private final LoginService loginService;
    private final PasswordChangeService passwordChangeService;
    private final PasswordResetService passwordResetService;
    private final PasswordResetConfirmService passwordResetConfirmService;
    private final WithdrawalService withdrawalService;
    private final RefreshCookie refreshCookie;

    AuthController(LoginService loginService, PasswordChangeService passwordChangeService,
                   PasswordResetService passwordResetService,
                   PasswordResetConfirmService passwordResetConfirmService, WithdrawalService withdrawalService,
                   RefreshCookie refreshCookie) {
        this.loginService = loginService;
        this.passwordChangeService = passwordChangeService;
        this.passwordResetService = passwordResetService;
        this.passwordResetConfirmService = passwordResetConfirmService;
        this.withdrawalService = withdrawalService;
        this.refreshCookie = refreshCookie;
    }

    /**
     * produces와 consumes를 적어 줄 수 없는 형식의 응답과 JSON이 아닌 본문을 비밀번호를 확인하기 전에 거절한다(ADR 002 5절).
     * 요청의 refresh 쿠키가 가리키던 계열은 로그인이 성공할 때만 폐기한다(ADR 001 결정 3). 탈퇴 유예 중이었으면 탈퇴를
     * 취소하고 본문의 withdrawalCancelled로 그 한 번만 알린다(F-019, #505).
     */
    @SecurityRequirements
    @ResponseStatus(HttpStatus.OK)
    @ApiResponse(responseCode = "401", ref = "#/components/responses/Error401")
    @ApiResponse(responseCode = "429", ref = "#/components/responses/Error429")
    @PostMapping(path = "/login", consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<LoginResponse> login(@Valid @RequestBody LoginRequest request, HttpServletRequest http) {
        LoginResult result = loginService.login(request.email(), request.password(), refreshCookie.read(http));
        return refreshCookie.respond(HttpStatus.OK, result.tokens(),
                new LoginResponse(result.tokens().accessToken(), result.withdrawalCancelled()));
    }

    /** 가입(F-002)하고 로그인과 같은 토큰을 준다. api는 auth만 부른다(ModuleBoundaryTest). */
    @SecurityRequirements
    @ResponseStatus(HttpStatus.CREATED)
    @ApiResponse(responseCode = "429", ref = "#/components/responses/Error429")
    @PostMapping(path = "/signup", consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<AccessTokenResponse> signup(@RequestBody SignupRequest request, HttpServletRequest http) {
        SignupConsent consent = new SignupConsent(request.termsAgreed(), request.privacyAgreed(),
                request.termsVersion(), request.privacyVersion());
        return refreshCookie.respond(HttpStatus.CREATED, loginService.signup(request.email(), request.password(),
                request.displayName(), consent, refreshCookie.read(http)));
    }

    /**
     * 갱신(#26): refresh 쿠키만으로 인증한다. 화면은 본문과 Content-Type 없이 보낸다. 본문이 있으면 JSON만 받고 읽지 않는다
     * (본문이 필수가 아니면 본문 없는 요청은 consumes를 보지 않는다). 실패는 401이고 쿠키를 지우지 않는다(security 결정).
     */
    @SecurityRequirements
    @ResponseStatus(HttpStatus.OK)
    @ApiResponse(responseCode = "401", ref = "#/components/responses/Error401")
    @PostMapping(path = "/refresh", consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<AccessTokenResponse> refresh(@RequestBody(required = false) Map<String, Object> ignored,
                                                HttpServletRequest http) {
        return refreshCookie.respond(HttpStatus.OK, loginService.refresh(refreshCookie.read(http)));
    }

    /**
     * 로그아웃(#28): refresh 쿠키만으로 그 계열을 폐기하고 쿠키를 지운다. 본문은 갱신과 같이 없어도 되고 있으면 JSON만 받고 읽지
     * 않는다. 쿠키가 없거나, 모르는 값이거나, 이미 폐기됐거나, 회전된 토큰이어도 204다. 화면은 204만 성공으로 본다(ADR 001 결정 3·6).
     * 로그인·갱신과 달리 같은 이름의 쿠키가 여럿이면 받은 값마다 그 계열을 폐기한다(#320).
     */
    @SecurityRequirements
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PostMapping(path = "/logout", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Void> logout(@RequestBody(required = false) Map<String, Object> ignored, HttpServletRequest http) {
        loginService.logout(refreshCookie.readAll(http));
        return refreshCookie.clear();
    }

    /**
     * 비밀번호 재설정 요청(#503, F-012, A-05): 로그인 없이 부른다. 가입된 이메일이면 재설정 링크를 메일로 보낸다. 잘 만든 이메일이면
     * 가입 여부, 1분 안의 다시 요청과 무관하게 본문 없는 202다(가입 여부를 숨긴다). 이메일이 비었거나 형식이 틀리면 400이다.
     */
    @SecurityRequirements
    @ResponseStatus(HttpStatus.ACCEPTED)
    @PostMapping(path = "/password-reset", consumes = MediaType.APPLICATION_JSON_VALUE)
    void requestPasswordReset(@RequestBody PasswordResetRequest request) {
        passwordResetService.request(request.email());
    }

    /**
     * 비밀번호 재설정 링크의 확인(#507, F-013, A-06): 로그인 없이 부른다. 토큰을 쓸 수 있으면 본문 없는 204이고 토큰을 쓰지
     * 않는다. 모르는, 만료된, 쓴, 무효가 된 토큰은 모두 같은 409다.
     */
    @SecurityRequirements
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "409", ref = ApiDoc.CONFLICT)
    @PostMapping(path = "/password-reset/check", consumes = MediaType.APPLICATION_JSON_VALUE)
    void checkPasswordReset(@RequestBody PasswordResetCheckRequest request) {
        passwordResetConfirmService.check(request.token());
    }

    /**
     * 비밀번호 재설정(#507, F-013, A-06): 로그인 없이 부른다. 토큰을 한 번 쓰고 새 비밀번호를 저장하고, 모든 기기의 refresh 계열을
     * 폐기한다. 발급한 access token은 만료까지 그대로다(ADR 001). 쓸 수 없는 토큰은 확인과 같은 409다. 쿠키를 굽지 않는다.
     */
    @SecurityRequirements
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "409", ref = ApiDoc.CONFLICT)
    @ApiResponse(responseCode = "429", ref = "#/components/responses/Error429")
    @PostMapping(path = "/password-reset/confirm", consumes = MediaType.APPLICATION_JSON_VALUE)
    void confirmPasswordReset(@RequestBody PasswordResetConfirmRequest request) {
        passwordResetConfirmService.confirm(request.token(), request.newPassword());
    }

    /**
     * 비밀번호 바꾸기(#31): access token으로 인증하고 refresh 쿠키로는 지금 기기의 계열만 알아내 그 계열만 남긴다. 쿠키가 없거나
     * 쓸 수 없으면 모두 폐기하고 그래도 204다. 지금 계열을 그대로 쓰므로 쿠키를 새로 굽지 않는다(ADR 001 결정 3·4).
     */
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "429", ref = "#/components/responses/Error429")
    @PostMapping(path = "/password", consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Void> changePassword(@AuthenticationPrincipal UUID userId, @RequestBody PasswordChangeRequest request,
                                        HttpServletRequest http) {
        passwordChangeService.changePassword(userId, request.currentPassword(), request.newPassword(),
                refreshCookie.read(http));
        return ResponseEntity.noContent().build();
    }

    /**
     * 탈퇴 신청(#502, F-018): access token으로 인증하고 비밀번호를 다시 받는다. 30일 유예에 넣고 모든 기기를 로그아웃시킨다.
     * 200 본문은 마지막 취소 가능일이고 브라우저의 refresh 쿠키를 지운다. 다른 구성원이 있는 내 장부가 있거나 이미 유예 중이면
     * 409다(ADR 001 결정 3, P-110).
     */
    @ResponseStatus(HttpStatus.OK)
    @ApiResponse(responseCode = "409", ref = ApiDoc.CONFLICT)
    @ApiResponse(responseCode = "429", ref = "#/components/responses/Error429")
    @PostMapping(path = "/withdrawal", consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<WithdrawalResponse> withdraw(@AuthenticationPrincipal UUID userId,
                                                @RequestBody WithdrawalRequest request) {
        return refreshCookie.clear(new WithdrawalResponse(withdrawalService.withdraw(userId, request.password())));
    }
}
