package app.accountbook.api;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.ledger.LedgerService;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** 장부 만들기·목록·이름 바꾸기(계약 2절, 3절, #610). */
@RestController
@RequestMapping(path = "/api/v1/ledgers", produces = MediaType.APPLICATION_JSON_VALUE)
class LedgerController {

    private static final String DELETED = "deleted";

    private final LedgerService ledgerService;

    LedgerController(LedgerService ledgerService) {
        this.ledgerService = ledgerService;
    }

    /**
     * 내가 구성원인 살아 있는 장부(F-009). 먼저 속한 장부가 앞이고 {@code GET /api/v1/me}의 {@code ledgers}와 같은 순서다.
     * {@code deleted=true}면 내가 소유한 삭제된 장부만이고 최근에 삭제한 것이 앞이며 {@code deletedAt}과 {@code purgeAt}이
     * 있다(#614). 소유하지 않은 삭제된 장부는 어느 쪽에도 없다.
     * {@code deleted}는 {@code true}와 {@code false}만 받는다(ADR 002 2절, 다른 형으로 바꿔 받지 않는다).
     */
    @GetMapping
    LedgerResponse.Items listLedgers(@AuthenticationPrincipal UUID actorId,
                                     @Parameter(schema = @Schema(implementation = Boolean.class, defaultValue = "false"))
                                     @RequestParam(name = DELETED, required = false) String deleted) {
        return new LedgerResponse.Items(ledgerService.list(actorId, deleted(deleted)).stream()
                .map(LedgerResponse::of).toList());
    }

    /**
     * 201이고 본문은 목록의 항목과 같다. 나는 소유자이고 기본 카테고리와 미분류가 들어 있다(가입과 같다). 이름은 앞뒤 공백을 뗀
     * 1~30자이고 내 다른 장부와 겹쳐도 된다. 같은 요청을 두 번 보내면 장부가 둘 생긴다.
     * 내가 소유자인 장부가 20개면 409 {@code LEDGER_LIMIT_REACHED}이고 아무것도 만들지 않는다(#664). 삭제했지만 영구 삭제
     * 전인 장부도 세고, 다른 사람의 장부에 구성원으로 들어간 것은 세지 않는다. 이름이 틀리면 개수와 무관하게 400이다.
     * 응답할 수 없는 {@code Accept}와 JSON이 아닌 본문은 만들기 전에 거절된다(ADR 002 5절).
     */
    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    @ApiResponse(responseCode = "409", ref = ApiDoc.CONFLICT)
    LedgerResponse createLedger(@AuthenticationPrincipal UUID actorId, @RequestBody LedgerRequest request) {
        return LedgerResponse.of(ledgerService.createWithinLimit(actorId, request.name()));
    }

    /**
     * 이름 바꾸기. 소유자만이고 200이며 본문은 목록의 항목과 같다. 같은 이름이어도 200이다. 규칙은 만들기와 같다.
     * 구성원이 아니면 본문이 틀려도 404, 소유자가 아닌 구성원은 본문이 틀려도 403이다(장부 경로의 인터셉터).
     */
    @PutMapping(path = "/{ledgerId}", consumes = MediaType.APPLICATION_JSON_VALUE)
    @OwnerOnly
    LedgerResponse renameLedger(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId,
                                @RequestBody LedgerRequest request) {
        return LedgerResponse.of(ledgerService.rename(actorId, ledgerId, request.name()));
    }

    /**
     * 장부 삭제(휴지통으로 보내기, #614). 소유자만이고 본문이 없다. 204다. 살아 있는 마지막 장부면 409 {@code LAST_LEDGER}다.
     * 삭제한 장부는 30일 뒤 영구 삭제되고 그 전에 복구할 수 있다. 열린 초대는 모두 끝나고 복구해도 돌아오지 않는다. 다른 살아
     * 있는 장부가 없는 구성원에게는 {@code 내 가계부}가 생긴다. 삭제 뒤 이 장부 경로는 복구 말고 403 {@code NO_LONGER_MEMBER}다.
     */
    @DeleteMapping("/{ledgerId}")
    @OwnerOnly
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "409", ref = ApiDoc.CONFLICT)
    void deleteLedger(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId) {
        ledgerService.delete(actorId, ledgerId);
    }

    /**
     * 삭제된 장부 복구(#614). 소유자만이고 본문이 없다. 200이며 본문은 목록의 항목과 같다. 장부 경로 가운데 삭제된 장부에서도
     * 되는 하나라 소유자가 아닌 구성원은 403 {@code FORBIDDEN}이다. 삭제되지 않은 장부면 409 {@code INVALID_STATE}다. 구성원은
     * 삭제 전 그대로 돌아오고, 삭제 때 끝난 초대는 끝난 채다.
     */
    @PostMapping("/{ledgerId}/restore")
    @OwnerOnly
    @AllowsDeletedLedger
    @ResponseStatus(HttpStatus.OK)
    @ApiResponse(responseCode = "409", ref = ApiDoc.CONFLICT)
    LedgerResponse restoreLedger(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId) {
        return LedgerResponse.of(ledgerService.restore(actorId, ledgerId));
    }

    /**
     * 나가기(F-812). 보기 전용을 포함한 구성원 전체이고 본문이 없다. 204다. 소유자면 409 {@code OWNER_MUST_TRANSFER},
     * 살아 있는 마지막 장부면 409 {@code LAST_LEDGER}다. 나간 뒤 이 장부 경로는 403 {@code NO_LONGER_MEMBER}다.
     */
    @PostMapping("/{ledgerId}/leave")
    @AllMembers
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "409", ref = ApiDoc.CONFLICT)
    void leaveLedger(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId) {
        ledgerService.leave(actorId, ledgerId);
    }

    /**
     * 소유권 넘기기(F-811). 소유자만이고 204다. 받는 사람은 본문의 {@code userId}라, 이 장부의 구성원이 아니면(다른 장부의
     * 사용자여도) 404가 아니라 400 {@code userId} {@code NOT_FOUND}다. 받는 사람이 편집 가능({@code MEMBER})이 아니거나 탈퇴
     * 유예 중이면(#685) 409 {@code INVALID_STATE}다. 그 밖에 받는 사람이 소유한 장부가 20개면 409
     * {@code LEDGER_LIMIT_REACHED}다(#753). 소유자가 아닌 구성원은 본문이 틀려도 403이다(장부 경로의 인터셉터).
     */
    @PostMapping(path = "/{ledgerId}/transfer-ownership", consumes = MediaType.APPLICATION_JSON_VALUE)
    @OwnerOnly
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "409", ref = ApiDoc.CONFLICT)
    void transferOwnership(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId,
                           @RequestBody OwnershipTransferRequest request) {
        OwnershipTransferRequest.Read read = request.read();
        try {
            ledgerService.transferOwnership(actorId, ledgerId, read.userId());
        } catch (InvalidRequestException e) {
            throw read.explain(e);
        }
    }

    private static boolean deleted(String deleted) {
        if (deleted == null || deleted.equals("false")) {
            return false;
        }
        if (deleted.equals("true")) {
            return true;
        }
        throw new InvalidRequestException(DELETED, FieldErrorCode.INVALID_FORMAT, "deleted는 true나 false입니다.");
    }
}
