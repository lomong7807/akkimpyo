package app.accountbook.api;

import app.accountbook.api.Problem.InvalidField;
import app.accountbook.auth.InvalidCredentialsException;
import app.accountbook.auth.InviteGuessBlockedException;
import app.accountbook.auth.RefreshRejectedException;
import app.accountbook.common.AccountHasTransactionsException;
import app.accountbook.common.DuplicateAccountNameException;
import app.accountbook.common.DuplicateCategoryNameException;
import app.accountbook.common.DuplicateEmailException;
import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.common.InvalidStateException;
import app.accountbook.common.InviteNotUsableException;
import app.accountbook.common.LastLedgerException;
import app.accountbook.common.MemberLimitReachedException;
import app.accountbook.common.NotFoundException;
import app.accountbook.common.NotLedgerMemberException;
import app.accountbook.common.NotLedgerOwnerException;
import app.accountbook.common.OwnerMustTransferException;
import app.accountbook.user.PasswordHashBusyException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import org.apache.catalina.connector.ClientAbortException;
import org.apache.coyote.BadRequestException;
import org.apache.tomcat.util.http.InvalidParameterException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.web.firewall.RequestRejectedException;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingPathVariableException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.HandlerMethodValidationException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

/**
 * 모든 예외를 ADR 002의 오류 응답 하나로 바꾼다. 프레임워크의 기본 오류 응답은 내보내지 않는다(요청 값이 들어 있다).
 * 예외를 다음 처리기로 넘기면 스프링이 거절된 값을 WARN 로그에 남기므로 여기서 끝낸다.
 *
 * <p>요청의 잘못(4xx)은 DEBUG에 code와 예외의 종류만 남긴다. 예외의 문구에는 요청 값이 들어 있을 수 있어 남기지 않는다.
 * 500은 ERROR로 한 번 남긴다.
 */
@RestControllerAdvice
class ApiExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

    /** 비밀번호 해시의 자리를 다시 얻어 볼 시간(초). ADR 002 5절. */
    private static final String HASH_RETRY_AFTER = "1";

    @ExceptionHandler
    ResponseEntity<Problem> invalidBody(MethodArgumentNotValidException e, HttpServletRequest request) {
        return invalid(InvalidFields.of(e.getBindingResult()), e, request);
    }

    @ExceptionHandler
    ResponseEntity<Problem> invalidArgument(HandlerMethodValidationException e, HttpServletRequest request,
                                            HttpServletResponse response) throws Exception {
        if (e.isForReturnValue()) {
            return unexpected(e, request, response);
        }
        boolean inPath = e.getParameterValidationResults().stream()
                .anyMatch(result -> result.getMethodParameter().hasParameterAnnotation(PathVariable.class));
        return inPath ? respond(ErrorCode.NOT_FOUND, e, request)
                : invalid(InvalidFields.of(e.getParameterValidationResults()), e, request);
    }

    @ExceptionHandler
    ResponseEntity<Problem> missingQuery(MissingServletRequestParameterException e, HttpServletRequest request) {
        return invalid(e.getParameterName(), FieldErrorCode.REQUIRED, e, request);
    }

    /** 경로의 값이 형식에 맞지 않으면 없는 자원과 같다(ADR 002 4절). */
    @ExceptionHandler
    ResponseEntity<Problem> wrongType(MethodArgumentTypeMismatchException e, HttpServletRequest request) {
        return e.getParameter().hasParameterAnnotation(PathVariable.class)
                ? respond(ErrorCode.NOT_FOUND, e, request)
                : invalid(e.getName(), FieldErrorCode.INVALID_FORMAT, e, request);
    }

    @ExceptionHandler
    ResponseEntity<Problem> unreadableBody(HttpMessageNotReadableException e, HttpServletRequest request) {
        return InvalidFields.of(e)
                .map(field -> invalid(List.of(field), e, request))
                .orElseGet(() -> respond(ErrorCode.MALFORMED_REQUEST, e, request));
    }

    /** 쿼리나 본문의 인코딩이 깨졌거나, 쿼리의 이름에 쓸 수 없는 글자가 있다. 예외의 문구에 그 글자가 들어 있다. */
    @ExceptionHandler({BadRequestException.class, InvalidParameterException.class, RequestRejectedException.class})
    ResponseEntity<Problem> unreadableRequest(Exception e, HttpServletRequest request) {
        return respond(ErrorCode.MALFORMED_REQUEST, e, request);
    }

    /** 공백뿐인 경로의 값은 스프링이 없는 값으로 본다. */
    @ExceptionHandler({NotFoundException.class, NotLedgerMemberException.class, MissingPathVariableException.class})
    ResponseEntity<Problem> notFound(Exception e, HttpServletRequest request) {
        return respond(ErrorCode.NOT_FOUND, e, request);
    }

    /**
     * 구성원이지만 소유자가 아니다(#610). HTTP로 오는 요청은 장부 경로의 인터셉터({@link OwnerOnly})가 본문을 읽기 전에
     * 같은 403으로 막으므로, 이것은 그 판정과 서비스의 판정 사이에 역할이 바뀐 요청에만 나간다.
     */
    @ExceptionHandler
    ResponseEntity<Problem> notOwner(NotLedgerOwnerException e, HttpServletRequest request) {
        return respond(ErrorCode.FORBIDDEN, e, request);
    }

    /** 여러 입력란이 함께 틀렸으면 모두 담는다(#13). */
    @ExceptionHandler
    ResponseEntity<Problem> invalidRequest(InvalidRequestException e, HttpServletRequest request) {
        return invalid(e.errors().stream().map(error -> InvalidField.of(error.field(), error.code())).distinct().toList(),
                e, request);
    }

    /** 입력란이 없다. 상태 오류는 구성원 확인과 입력 검증을 지난 요청에만 나간다(ADR 002 5절). */
    @ExceptionHandler
    ResponseEntity<Problem> invalidState(InvalidStateException e, HttpServletRequest request) {
        return respond(ErrorCode.INVALID_STATE, e, request);
    }

    /** 입력란이 없다. 나가기(#615)에서 구성원이고 소유자가 아닌 사람의 요청에만 나간다. 장부 삭제(#614)도 쓴다. */
    @ExceptionHandler
    ResponseEntity<Problem> lastLedger(LastLedgerException e, HttpServletRequest request) {
        return respond(ErrorCode.LAST_LEDGER, e, request);
    }

    /** 입력란이 없다. 나가기(#615)에서 구성원 확인을 지난 소유자의 요청에만 나간다. */
    @ExceptionHandler
    ResponseEntity<Problem> ownerMustTransfer(OwnerMustTransferException e, HttpServletRequest request) {
        return respond(ErrorCode.OWNER_MUST_TRANSFER, e, request);
    }

    /** 입력란이 없다. 구성원 확인과 입력 검증을 지난 요청에만 나간다(#616). */
    @ExceptionHandler
    ResponseEntity<Problem> memberLimitReached(MemberLimitReachedException e, HttpServletRequest request) {
        return respond(ErrorCode.MEMBER_LIMIT_REACHED, e, request);
    }

    /** 입력란이 없다. 초대 참여(#617)에서 찾은 초대를 쓸 수 없을 때만 나간다. 문구와 응답에 토큰과 코드가 없다. */
    @ExceptionHandler
    ResponseEntity<Problem> inviteNotUsable(InviteNotUsableException e, HttpServletRequest request) {
        ErrorCode code = switch (e.reason()) {
            case EXPIRED -> ErrorCode.INVITE_EXPIRED;
            case CANCELED -> ErrorCode.INVITE_CANCELED;
            case UNUSABLE -> ErrorCode.INVITE_UNUSABLE;
        };
        return respond(code, e, request);
    }

    /** 초대 추측이 막힌 동안(#617). 막힘이 끝날 때까지의 초를 {@code Retry-After}로 준다. 계정과 IP 가운데 무엇인지 알리지 않는다. */
    @ExceptionHandler
    ResponseEntity<Problem> inviteGuessBlocked(InviteGuessBlockedException e, HttpServletRequest request) {
        return respond(ErrorCode.TOO_MANY_REQUESTS, HttpHeaders.RETRY_AFTER, Long.toString(e.retryAfterSeconds()), e,
                request);
    }

    /** 로그인 없이 열린 경로에서 로그인이 필요한 값을 보냈다(코드로 초대 보기, #617). 다른 401과 같다. */
    @ExceptionHandler
    ResponseEntity<Problem> signInRequired(SignInRequiredException e, HttpServletRequest request) {
        return respond(ErrorCode.UNAUTHENTICATED, HttpHeaders.WWW_AUTHENTICATE, SecurityConfig.CHALLENGE, e, request);
    }

    @ExceptionHandler
    ResponseEntity<Problem> accountHasTransactions(AccountHasTransactionsException e, HttpServletRequest request) {
        return respond(ErrorCode.ACCOUNT_HAS_TRANSACTIONS, e, request);
    }

    /** 같은 장부에서 내가 만든 거래와 내용이 다를 때만 {@code current}가 있다. 그 밖은 모두 같은 응답이다. */
    @ExceptionHandler
    ResponseEntity<Problem> idConflict(TransactionIdConflict e, HttpServletRequest request) {
        return conflict(ErrorCode.ID_CONFLICT, e.current(), e, request);
    }

    /** {@code current}가 늘 있다. 구성원 확인과 입력 검증을 지난 요청에만 나간다(ADR 002 5절). */
    @ExceptionHandler
    ResponseEntity<Problem> staleVersion(TransactionStaleVersion e, HttpServletRequest request) {
        return conflict(ErrorCode.STALE_VERSION, e.current(), e, request);
    }

    @ExceptionHandler({DuplicateAccountNameException.class, DuplicateCategoryNameException.class})
    ResponseEntity<Problem> duplicateName(RuntimeException e, HttpServletRequest request) {
        return invalid("name", FieldErrorCode.DUPLICATE, e, request);
    }

    @ExceptionHandler
    ResponseEntity<Problem> duplicateEmail(DuplicateEmailException e, HttpServletRequest request) {
        return invalid("email", FieldErrorCode.DUPLICATE, e, request);
    }

    @ExceptionHandler
    ResponseEntity<Problem> invalidCredentials(InvalidCredentialsException e, HttpServletRequest request) {
        return respond(ErrorCode.INVALID_CREDENTIALS, HttpHeaders.WWW_AUTHENTICATE, SecurityConfig.CHALLENGE, e, request);
    }

    /** 갱신의 401은 다른 401과 같다. refresh 쿠키를 지우는 Set-Cookie를 붙이지 않는다(security 결정, #26). */
    @ExceptionHandler
    ResponseEntity<Problem> refreshRejected(RefreshRejectedException e, HttpServletRequest request) {
        return respond(ErrorCode.UNAUTHENTICATED, HttpHeaders.WWW_AUTHENTICATE, SecurityConfig.CHALLENGE, e, request);
    }

    @ExceptionHandler
    ResponseEntity<Problem> hashBusy(PasswordHashBusyException e, HttpServletRequest request) {
        return respond(ErrorCode.TOO_MANY_REQUESTS, HttpHeaders.RETRY_AFTER, HASH_RETRY_AFTER, e, request);
    }

    @ExceptionHandler
    ResponseEntity<Problem> exportBusy(ExportBusyException e, HttpServletRequest request) {
        return respond(ErrorCode.TOO_MANY_REQUESTS, HttpHeaders.RETRY_AFTER, ExportLimit.RETRY_AFTER, e, request);
    }

    /** 위에 없는 모든 것. 프레임워크가 요청의 잘못이라고 한 것 말고는 500이다. */
    @ExceptionHandler(Exception.class)
    ResponseEntity<Problem> unexpected(Exception e, HttpServletRequest request, HttpServletResponse response)
            throws Exception {
        if (isClientGone(e)) {
            return null;
        }
        if (response.isCommitted()) {
            // 이미 보낸 응답에 오류를 덧붙이지 않는다. 바깥 필터가 남기고 연결을 끊는다.
            throw e;
        }
        if (e instanceof ErrorResponse rejected && rejected.getStatusCode().is4xxClientError()) {
            ErrorCode code = ErrorCode.of(rejected.getStatusCode().value());
            return respond(code, rejected.getHeaders(), List.of(), e, request);
        }
        log.error("처리하지 못한 예외", e);
        return body(ErrorCode.INTERNAL_ERROR, HttpHeaders.EMPTY, List.of(), request);
    }

    /** @param current 서버의 지금 자원. {@code null}이면 본문에 없다 */
    private static ResponseEntity<Problem> conflict(ErrorCode code, Object current, Exception e,
                                                    HttpServletRequest request) {
        log.debug("{} {}", code, e.getClass().getSimpleName());
        return ResponseEntity.status(code.status())
                .contentType(MediaType.APPLICATION_PROBLEM_JSON)
                .body(Problem.of(code, RequestId.of(request), List.of(), current));
    }

    private static ResponseEntity<Problem> invalid(String field, FieldErrorCode code, Exception e,
                                                   HttpServletRequest request) {
        return invalid(List.of(InvalidField.of(field, code)), e, request);
    }

    private static ResponseEntity<Problem> invalid(List<InvalidField> fields, Exception e, HttpServletRequest request) {
        return respond(ErrorCode.VALIDATION_FAILED, HttpHeaders.EMPTY, fields, e, request);
    }

    private static ResponseEntity<Problem> respond(ErrorCode code, Exception e, HttpServletRequest request) {
        return respond(code, HttpHeaders.EMPTY, List.of(), e, request);
    }

    private static ResponseEntity<Problem> respond(ErrorCode code, String header, String value, Exception e,
                                                   HttpServletRequest request) {
        HttpHeaders headers = new HttpHeaders();
        headers.set(header, value);
        return respond(code, headers, List.of(), e, request);
    }

    private static ResponseEntity<Problem> respond(ErrorCode code, HttpHeaders headers, List<InvalidField> fields,
                                                   Exception e, HttpServletRequest request) {
        log.debug("{} {}", code, e.getClass().getSimpleName());
        return body(code, headers, fields, request);
    }

    /** Content-Type을 정해 두면 Accept와 무관하게 이 형식으로 나간다. */
    private static ResponseEntity<Problem> body(ErrorCode code, HttpHeaders headers, List<InvalidField> fields,
                                                HttpServletRequest request) {
        return ResponseEntity.status(code.status())
                .headers(headers)
                .contentType(MediaType.APPLICATION_PROBLEM_JSON)
                .body(Problem.of(code, RequestId.of(request), fields));
    }

    /** 클라이언트가 먼저 끊었는가. 다른 예외에 감싸여 올 수 있다. */
    static boolean isClientGone(Throwable e) {
        return e != null && (e instanceof ClientAbortException || isClientGone(e.getCause()));
    }
}
