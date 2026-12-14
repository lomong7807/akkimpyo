package app.accountbook.api;

import app.accountbook.ledger.LedgerAccess;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.ledger.LedgerStanding;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.http.server.PathContainer;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.util.ServletRequestPathUtils;
import org.springframework.web.util.pattern.PathPattern;
import org.springframework.web.util.pattern.PathPatternParser;

/**
 * 장부 경로({@value #PATH})의 구성원 확인과 권한 확인(ADR 002 5절, #13, ADR 009 결정 2·3, #11, #612). 컨트롤러가 인자(본문,
 * {@code @Valid})를 읽기 전에 돌아, 구성원이 아닌 사람은 요청이 틀려도 404를, 권한이 모자란 구성원은 403을 받는다.
 * 본문 검증이 먼저면 400이 나가 장부가 있다는 것이 드러난다. 형식이 틀린 장부 id도 없는 장부와 같은 404다.
 * 서비스의 구성원 확인은 그대로 둔다.
 *
 * <p>판정 순서(ADR 009 결정 3): 지금 구성원이고 장부가 살아 있으면 역할대로, 지금 구성원인데 장부가 삭제됐으면(#614)
 * {@code 403 NO_LONGER_MEMBER}(복구만 예외, {@link AllowsDeletedLedger}), 구성원이 아니고 그 장부의 지난 구성원 기록이
 * 있으면 {@code 403 NO_LONGER_MEMBER}, 아니면 404다. 삭제된 장부여도 구성원이 아닌 사람은 404라 장부가 있다는 것이 드러나지
 * 않는다. 응답에 장부의 값을 넣지 않는다. 역할, 지난 기록, 삭제 여부는 문장 하나로 읽는다.
 *
 * <p>권한은 기본 규칙으로 정한다: {@code GET}·{@code HEAD}는 구성원 전체, 그 밖의 메서드는 편집 이상({@code OWNER},
 * {@code MEMBER})이다. 새 쓰기 경로는 따로 적지 않아도 보기 전용에게 닫힌다. 기본과 다른 경로만 핸들러에 표시한다:
 * {@link OwnerOnly}는 메서드와 무관하게 소유자만이고(#610), {@link AllMembers}는 메서드와 무관하게 구성원 전체다(#615).
 * 경로마다의 단계는
 * {@code docs/dev/phase2-contract.md} 4절의 표이고 {@code LedgerPermissionTableTest}가 견준다.
 *
 * <p>빈으로 두지 않는다. 빈이면 공개 메서드가 서비스 목록({@code ServiceMethodInventoryTest})에 든다.
 */
final class LedgerMemberInterceptor implements HandlerInterceptor {

    static final String PATH = "/api/v1/ledgers/{ledgerId}/**";

    /** 컨트롤러가 변수 이름을 어떻게 적든 요청 주소에서 바로 읽는다. */
    private static final PathPattern LEDGER_PATH = PathPatternParser.defaultInstance.parse(PATH);
    /** 36자 표준 표기만 받고 대소문자는 가리지 않는다(architect 결정 2026-11-26, #102). */
    private static final Pattern UUID_TEXT = Pattern.compile(
            "\\p{XDigit}{8}-\\p{XDigit}{4}-\\p{XDigit}{4}-\\p{XDigit}{4}-\\p{XDigit}{12}");

    private final LedgerAccess ledgerAccess;

    LedgerMemberInterceptor(LedgerAccess ledgerAccess) {
        this.ledgerAccess = ledgerAccess;
    }

    /**
     * 본문은 {@link ApiErrorController}가 쓴다. 404는 없는 경로와 같은 응답이고, 권한이 모자란 구성원의 403은
     * {@code FORBIDDEN}, 지난 구성원과 삭제된 장부 구성원의 403은 {@code NO_LONGER_MEMBER}다. 삭제된 장부의 복구는 역할
     * 판정으로 가서 소유자가 아닌 구성원은 {@code FORBIDDEN}이다.
     */
    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler)
            throws IOException {
        LedgerStanding standing = ledgerId(request)
                .map(ledgerId -> ledgerAccess.standing(actorId(), ledgerId))
                .orElse(LedgerStanding.NONE);
        Optional<LedgerRole> role = standing.role();
        if (role.isEmpty()) {
            if (standing.pastMember()) {
                ApiErrorController.send(ErrorCode.NO_LONGER_MEMBER, request, response);
            } else {
                response.sendError(HttpServletResponse.SC_NOT_FOUND);
            }
            return false;
        }
        if (standing.deleted() && !(handler instanceof HandlerMethod handlerMethod
                && handlerMethod.hasMethodAnnotation(AllowsDeletedLedger.class))) {
            ApiErrorController.send(ErrorCode.NO_LONGER_MEMBER, request, response);
            return false;
        }
        if (!allows(role.get(), request.getMethod(), handler)) {
            response.sendError(HttpServletResponse.SC_FORBIDDEN);
            return false;
        }
        return true;
    }

    /** 표시가 있으면 그것을, 없으면 기본 규칙(ADR 009 결정 2). 역할이 늘면 컴파일이 여기서 멈춰 그 역할의 권한을 정하게 한다. */
    private static boolean allows(LedgerRole role, String method, Object handler) {
        if (handler instanceof HandlerMethod handlerMethod) {
            if (handlerMethod.hasMethodAnnotation(OwnerOnly.class)) {
                return role == LedgerRole.OWNER;
            }
            if (handlerMethod.hasMethodAnnotation(AllMembers.class)) {
                return true;
            }
        }
        return switch (role) {
            case OWNER, MEMBER -> true;
            case VIEWER -> "GET".equals(method) || "HEAD".equals(method);
        };
    }

    private static Optional<UUID> ledgerId(HttpServletRequest request) {
        PathContainer path = ServletRequestPathUtils.getParsedRequestPath(request).pathWithinApplication();
        PathPattern.PathMatchInfo match = LEDGER_PATH.matchAndExtract(path);
        String ledgerId = match == null ? null : match.getUriVariables().get("ledgerId");
        return ledgerId != null && UUID_TEXT.matcher(ledgerId).matches()
                ? Optional.of(UUID.fromString(ledgerId)) : Optional.empty();
    }

    /** 장부 경로는 토큰이 있어야 열린다({@link SecurityConfig}). 다른 것이 오면 설정이 깨진 것이다. */
    private static UUID actorId() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.getPrincipal() instanceof UUID actorId) {
            return actorId;
        }
        throw new IllegalStateException("장부 경로에 로그인하지 않은 요청이 왔다");
    }
}
