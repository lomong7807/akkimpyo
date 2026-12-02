package app.accountbook.api;

import app.accountbook.account.Account;
import app.accountbook.account.AccountService;
import app.accountbook.category.Category;
import app.accountbook.category.CategoryService;
import app.accountbook.common.NotLedgerMemberException;
import app.accountbook.ledger.LedgerMembership;
import app.accountbook.ledger.LedgerService;
import app.accountbook.transaction.ExportSink;
import app.accountbook.transaction.ExportedTransaction;
import app.accountbook.transaction.TransactionExportQuery;
import app.accountbook.user.UserService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Clock;
import java.time.LocalDate;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 장부 거래 내보내기(F-701, P-228, #57 요청 계약). 성공은 파일이고 오류만 problem+json이라(ADR 002 1절) {@code produces}를
 * 적지 않는다. 구성원 확인은 {@link LedgerMemberInterceptor}가 먼저 하고 조회가 한 번 더 한다.
 *
 * <p>파일은 응답에 흘려 쓴다(#354). 조회가 거래를 하나씩 넘기면 바로 행으로 바꿔 쓰고 길이(Content-Length)는 적지 않는다.
 * 204와 파일 이름의 기간, 이름(장부, 계좌, 카테고리, 작성자)은 첫 거래 앞에 정하고 헤더를 바로 보낸다. 그 앞의 실패는 지금처럼
 * 오류 응답이고, 그 뒤의 실패는 오류 응답을 덧붙이지 않고 연결을 끊는다({@link RequestBoundaryFilter}). 받는 쪽은 끝나지 않은
 * 본문으로 실패를 안다. 이름은 조회의 트랜잭션 안에서 각 모듈이 따로 읽는다(ADR 004 결정 6). 동시에 도는 내보내기는
 * {@link ExportLimit}가 센다.
 */
@RestController
class ExportController {

    private final TransactionExportQuery exportQuery;
    private final ExportLimit limit;
    private final Clock clock;
    private final LedgerService ledgerService;
    private final AccountService accountService;
    private final CategoryService categoryService;
    private final UserService userService;

    ExportController(TransactionExportQuery exportQuery, ExportLimit limit, Clock clock, LedgerService ledgerService,
                     AccountService accountService, CategoryService categoryService, UserService userService) {
        this.exportQuery = exportQuery;
        this.limit = limit;
        this.clock = clock;
        this.ledgerService = ledgerService;
        this.accountService = accountService;
        this.categoryService = categoryService;
        this.userService = userService;
    }

    /** 200은 파일, 기간(또는 장부 전체)에 내보낼 거래가 없으면 204(본문 없음)다. 둘 다 저장하지 않게 한다. */
    @GetMapping("/api/v1/ledgers/{ledgerId}/exports")
    @Operation(description = "파일은 다 만들기 전에 보내기 시작한다(Content-Length 없이 chunked). 본문을 보내는 중에 실패하면 "
            + "오류 응답 없이 연결을 끊으므로 본문을 끝까지 받지 못한 것은 실패다. 서버 전체에서 동시에 도는 내보내기가 상한에 차 "
            + "있으면 Retry-After를 붙인 429다.")
    @ApiResponse(responseCode = "200", description = "파일. 이름은 Content-Disposition에 있다", content = {
            @Content(mediaType = "text/csv", schema = @Schema(type = "string", types = "string", format = "binary")),
            @Content(mediaType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", schema = @Schema(type = "string", types = "string", format = "binary"))})
    @ApiResponse(responseCode = "204", description = "내보낼 거래가 없다", content = @Content)
    @ApiResponse(responseCode = "429", ref = "#/components/responses/Error429")
    void exportTransactions(@AuthenticationPrincipal UUID actorId, @PathVariable UUID ledgerId,
                            @Parameter(required = true, schema = @Schema(type = "string", types = "string",
                                    allowableValues = {"csv", "xlsx"}))
                            @RequestParam(name = "format", required = false) String format,
                            @Parameter(description = "시작일. from과 to를 모두 비우면 장부 전체",
                                    schema = @Schema(implementation = LocalDate.class))
                            @RequestParam(name = "from", required = false) String from,
                            @Parameter(description = "종료일(포함). 하나만 비우면 비운 쪽이 REQUIRED",
                                    schema = @Schema(implementation = LocalDate.class))
                            @RequestParam(name = "to", required = false) String to,
                            HttpServletResponse response) throws IOException {
        ExportRequest request = ExportRequest.of(format, from, to, clock);
        try (ExportLimit.Permit ignored = limit.acquire()) {
            ResponseFile file = new ResponseFile(actorId, ledgerId, request, response);
            boolean found = request.wholeLedger()
                    ? exportQuery.exportAll(actorId, ledgerId, file)
                    : exportQuery.export(actorId, ledgerId, request.from(), request.to(), file);
            if (found) {
                file.finish();
            } else {
                response.setStatus(HttpServletResponse.SC_NO_CONTENT);
                response.setHeader(HttpHeaders.CACHE_CONTROL, CacheControl.noStore().getHeaderValue());
            }
        }
    }

    /** 조회가 넘기는 거래를 응답 본문에 바로 쓴다. 거래 번호는 이 파일 안에서 1부터다. */
    private final class ResponseFile implements ExportSink {

        private final UUID actorId;
        private final UUID ledgerId;
        private final ExportRequest request;
        private final HttpServletResponse response;
        private ExportRow.Names names;
        private ExportRequest.FileWriter writer;
        private int number;

        ResponseFile(UUID actorId, UUID ledgerId, ExportRequest request, HttpServletResponse response) {
            this.actorId = actorId;
            this.ledgerId = ledgerId;
            this.request = request;
            this.response = response;
        }

        @Override
        public void begin(LocalDate first, LocalDate last) throws IOException {
            names = new ExportRow.Names(
                    accountService.list(actorId, ledgerId).stream()
                            .collect(Collectors.toMap(Account::getId, Account::getName)),
                    categoryService.list(actorId, ledgerId).stream()
                            .collect(Collectors.toMap(Category::getId, Function.identity())),
                    userService.memberDisplayNames(actorId, ledgerId));
            String ledgerName = ledgerService.memberships(actorId).stream()
                    .filter(membership -> membership.ledgerId().equals(ledgerId))
                    .map(LedgerMembership::name)
                    .findFirst().orElseThrow(NotLedgerMemberException::new);
            // 장부 전체이면 파일 이름의 기간은 첫 거래와 마지막 거래의 날짜다(#379).
            LocalDate start = request.wholeLedger() ? first : request.from();
            LocalDate end = request.wholeLedger() ? last : request.to();
            response.setContentType(request.format().contentType.toString());
            response.setHeader(HttpHeaders.CONTENT_DISPOSITION, ExportFileName.attachment(
                    ExportFileName.of(ledgerName, start, end, request.format().extension())));
            response.setHeader(HttpHeaders.CACHE_CONTROL, CacheControl.noStore().getHeaderValue());
            // 헤더를 지금 보낸다. 이 뒤의 실패는 오류 응답이 아니라 끊긴 연결이다.
            response.flushBuffer();
            writer = request.format().open(response.getOutputStream());
        }

        @Override
        public void write(ExportedTransaction transaction) throws IOException {
            number++;
            for (ExportRow row : ExportRow.of(transaction, number, names)) {
                writer.write(row);
            }
        }

        void finish() throws IOException {
            writer.finish();
        }
    }
}
