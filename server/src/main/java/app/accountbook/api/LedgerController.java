package app.accountbook.api;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.ledger.LedgerService;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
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
     * 내가 구성원인 장부(F-009). 먼저 속한 장부가 앞이고 {@code GET /api/v1/me}의 {@code ledgers}와 같은 순서다.
     * {@code deleted=true}면 내가 소유한 삭제된 장부만인데, 장부 삭제(#614) 전에는 빈 목록이다.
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
     * 응답할 수 없는 {@code Accept}와 JSON이 아닌 본문은 만들기 전에 거절된다(ADR 002 5절).
     */
    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    LedgerResponse createLedger(@AuthenticationPrincipal UUID actorId, @RequestBody LedgerRequest request) {
        return LedgerResponse.of(ledgerService.create(actorId, request.name()));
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
