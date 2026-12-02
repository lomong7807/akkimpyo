package app.accountbook.api;

import app.accountbook.auth.InviteGuessGuard;
import app.accountbook.ledger.InviteKey;
import app.accountbook.ledger.LedgerInviteService;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirements;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 초대 보기·참여(계약 2절 {@code POST /invites/lookup}·{@code POST /invites/accept}, #617, ADR 009 결정 7). 장부 경로 밖이고 토큰이나
 * 코드로 장부를 고른다. 토큰과 코드는 본문으로만 받는다. 둘 다 찾지 못하면 404이고 그 실패를 계정(로그인했으면)과 IP별로 센다.
 * 막힌 동안은 찾아보지 않고 429와 {@code Retry-After}다({@link InviteGuessGuard}). api는 막힘 판정과 장부 판정을 잇기만 한다.
 */
@RestController
@RequestMapping(path = "/api/v1/invites", produces = MediaType.APPLICATION_JSON_VALUE)
class InviteController {

    private final LedgerInviteService inviteService;
    private final InviteGuessGuard guessGuard;

    InviteController(LedgerInviteService inviteService, InviteGuessGuard guessGuard) {
        this.inviteService = inviteService;
        this.guessGuard = guessGuard;
    }

    /**
     * 초대를 본다. 토큰은 로그인 없이, 코드는 로그인해야 한다(로그인 없이 코드면 401). 상태는 본문의 {@code status}로 알리고
     * 오류 코드를 쓰지 않는다. 로그인 없는 보기는 이미 구성원과 내보내진 사람을 판정하지 않는다. 응답은
     * {@code Cache-Control: no-store}다(오류 응답은 보안 설정의 기본값, {@code no-store} 포함).
     */
    @SecurityRequirements
    @PostMapping(path = "/lookup", consumes = MediaType.APPLICATION_JSON_VALUE)
    @ApiResponse(responseCode = "200", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "401", ref = "#/components/responses/Error401")
    @ApiResponse(responseCode = "404", ref = "#/components/responses/Error404")
    @ApiResponse(responseCode = "429", ref = "#/components/responses/Error429")
    ResponseEntity<InvitePreviewResponse> lookupInvite(@AuthenticationPrincipal @Nullable UUID actorId,
                                                       @RequestBody InviteKeyRequest request) {
        InviteKey key = request.read();
        if (actorId == null && !key.isToken()) {
            throw new SignInRequiredException();
        }
        InvitePreviewResponse preview = InvitePreviewResponse.of(guessGuard.attempt(actorId, key.isToken(),
                () -> actorId == null ? inviteService.lookupAnonymous(key.token()) : inviteService.lookup(actorId, key)));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(preview);
    }

    /**
     * 초대로 장부에 들어간다. 200 {@code {ledgerId, role, alreadyMember}}다. 이미 구성원이면 역할을 바꾸지 않고
     * {@code alreadyMember}가 참이다. 쓸 수 없는 초대는 409 {@code INVITE_EXPIRED}·{@code INVITE_CANCELED}·
     * {@code INVITE_UNUSABLE}, 정원이면 409 {@code MEMBER_LIMIT_REACHED}다(찾은 초대라 실패로 세지 않는다).
     */
    @PostMapping(path = "/accept", consumes = MediaType.APPLICATION_JSON_VALUE)
    @ApiResponse(responseCode = "200", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "404", ref = "#/components/responses/Error404")
    @ApiResponse(responseCode = "409", ref = ApiDoc.CONFLICT)
    @ApiResponse(responseCode = "429", ref = "#/components/responses/Error429")
    InviteAcceptResponse acceptInvite(@AuthenticationPrincipal UUID actorId, @RequestBody InviteKeyRequest request) {
        InviteKey key = request.read();
        return InviteAcceptResponse.of(guessGuard.attempt(actorId, key.isToken(),
                () -> inviteService.accept(actorId, key)));
    }
}
