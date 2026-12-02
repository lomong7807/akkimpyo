package app.accountbook.api;

import app.accountbook.common.InvalidRequestException;
import app.accountbook.ledger.LedgerService;
import app.accountbook.user.UserService;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 장부 구성원 목록, 권한 바꾸기(계약 3절, #613)와 내보내기(#615). 목록과 권한 바꾸기는 사용자 값(이름, 이메일)과 구성원 행을
 * 함께 읽어서 user 모듈의 {@link UserService}를 부르고, 내보내기는 사용자 값이 필요 없어 {@link LedgerService}를 부른다.
 */
@RestController
@RequestMapping(path = "/api/v1/ledgers/{ledgerId}/members", produces = MediaType.APPLICATION_JSON_VALUE)
class LedgerMemberController {

    private final UserService userService;
    private final LedgerService ledgerService;

    LedgerMemberController(UserService userService, LedgerService ledgerService) {
        this.userService = userService;
        this.ledgerService = ledgerService;
    }

    /**
     * 구성원 전체가 본다(F-809). 소유자가 맨 위, 나머지는 들어온 순서다. {@code email}은 요청한 사람이 소유자일 때만 있고
     * 아니면 {@code null}이다.
     */
    @GetMapping
    MemberResponse.Items listMembers(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId) {
        return new MemberResponse.Items(userService.members(actorId, ledgerId).stream()
                .map(MemberResponse::of).toList());
    }

    /**
     * 권한 바꾸기(F-810). 소유자만이고 {@code MEMBER}(편집 가능)나 {@code VIEWER}(보기 전용)로 바꾼다. 200이고 본문은 목록의
     * 항목과 같다. 같은 권한이어도 200이다. 대상이 소유자(나 자신)이면 409 {@code INVALID_STATE}다. 대상은 이 장부의 구성원
     * 안에서만 찾아, 다른 장부의 사용자나 없는 사용자는 본문이 틀려도 404다. 소유자가 아닌 구성원은 본문이 틀려도 403이다
     * (장부 경로의 인터셉터).
     */
    @PutMapping(path = "/{userId}/role", consumes = MediaType.APPLICATION_JSON_VALUE)
    @OwnerOnly
    @ResponseStatus(HttpStatus.OK)
    @ApiResponse(responseCode = "409", ref = ApiDoc.CONFLICT)
    MemberResponse changeMemberRole(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId,
                                    @PathVariable UUID userId, @RequestBody MemberRoleRequest request) {
        MemberRoleRequest.Read read = request.read();
        try {
            return MemberResponse.of(userService.changeMemberRole(actorId, ledgerId, userId, read.role()));
        } catch (InvalidRequestException e) {
            throw read.explain(e);
        }
    }

    /**
     * 내보내기(F-812). 소유자만이고 204다. 대상이 나 자신이면 409 {@code INVALID_STATE}다. 대상은 이 장부의 구성원 안에서만
     * 찾아, 다른 장부의 사용자나 이미 나간 사람은 404다. 내보낸 사람에게 남은 장부가 없으면 서버가 새 개인 장부를 만든다
     * (F-831). 열린 초대는 끝내지 않는다.
     */
    @DeleteMapping("/{userId}")
    @OwnerOnly
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "409", ref = ApiDoc.CONFLICT)
    void removeMember(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId, @PathVariable UUID userId) {
        ledgerService.remove(actorId, ledgerId, userId);
    }
}
