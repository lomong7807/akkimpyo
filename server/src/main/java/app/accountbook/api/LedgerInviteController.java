package app.accountbook.api;

import app.accountbook.common.InvalidRequestException;
import app.accountbook.ledger.LedgerInviteService;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 초대 만들기·목록·취소(계약 3절, #616, ADR 009 결정 7). 셋 다 소유자만이라 소유자가 아닌 구성원은 본문이 틀려도 403이다
 * (장부 경로의 인터셉터). 토큰과 코드는 응답 본문에만 있고 경로·쿼리로 받지 않는다.
 */
@RestController
@RequestMapping(path = "/api/v1/ledgers/{ledgerId}/invites", produces = MediaType.APPLICATION_JSON_VALUE)
class LedgerInviteController {

    private final LedgerInviteService inviteService;

    LedgerInviteController(LedgerInviteService inviteService) {
        this.inviteService = inviteService;
    }

    /**
     * 쓸 수 있는 초대(끝나지 않음, 만료 전)만 만료가 가까운 순으로 준다. 토큰과 코드가 있어 {@code Cache-Control: no-store}다.
     * 정원이 찼어도 목록은 같다.
     */
    @GetMapping
    @OwnerOnly
    ResponseEntity<InviteResponse.Items> listInvites(@AuthenticationPrincipal UUID actorId,
                                                     @PathVariable UUID ledgerId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(new InviteResponse.Items(inviteService.list(actorId, ledgerId).stream()
                        .map(InviteResponse::of).toList()));
    }

    /**
     * 초대 하나를 만든다. 201이고 본문은 목록의 항목과 같다. 권한은 {@code MEMBER}·{@code VIEWER}, 만료는 1·7·30일이다.
     * 구성원이 20명이면 409 {@code MEMBER_LIMIT_REACHED}다(값 검증 다음). 응답의 {@code Cache-Control}은 보안 설정의 기본값
     * ({@code no-store} 포함)이다.
     */
    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    @OwnerOnly
    @ResponseStatus(HttpStatus.CREATED)
    @ApiResponse(responseCode = "409", ref = ApiDoc.CONFLICT)
    InviteResponse createInvite(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId,
                                @RequestBody InviteRequest request) {
        InviteRequest.Read read = request.read();
        try {
            return InviteResponse.of(inviteService.create(actorId, ledgerId, read.role(), read.expiresInDays()));
        } catch (InvalidRequestException e) {
            throw read.explain(e);
        }
    }

    /**
     * 초대를 취소한다. 204다. 이 장부의 초대가 아니면(다른 장부의 초대여도) 404, 이미 쓸 수 없으면(취소됨, 끝남, 만료)
     * 409 {@code INVALID_STATE}다.
     */
    @PostMapping("/{inviteId}/cancel")
    @OwnerOnly
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "409", ref = ApiDoc.CONFLICT)
    void cancelInvite(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId,
                      @PathVariable UUID inviteId) {
        inviteService.cancel(actorId, ledgerId, inviteId);
    }
}
