package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.api.ServerClient.Reply;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.support.Fixtures;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.user.User;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

/**
 * 장부 경로의 인터셉터가 지난 구성원에게 {@code 403 NO_LONGER_MEMBER}를 준다(#612, ADR 009 결정 3, ADR 002 5절).
 * 판정 순서: 지금 구성원이면 역할대로, 아니고 그 장부의 지난 구성원 기록이 있으면 {@code NO_LONGER_MEMBER}, 아니면 {@code 404}.
 * 응답에 장부의 값을 넣지 않고 본문을 읽기 전에 막는다. 삭제된 장부의 판정은 {@code ledger.deleted_at}과 함께 #614가 더한다.
 */
@LedgerApiTest
class LedgerPastMemberTest {

    private static final Instant NOW = Instant.parse("2026-11-27T03:00:00Z");
    private static final String PREFIX = "/api/v1/ledgers/{ledgerId}";
    private static final String VARIABLE = "\\{[^}]+}";
    private static final String LEDGER_NAME = "지난장부표식";

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;
    @Autowired LedgerProbeController probe;
    @Autowired @Qualifier("requestMappingHandlerMapping") RequestMappingHandlerMapping mappings;

    private UUID ledgerId;
    private User formerUser;
    private ServerClient former;
    private ServerClient outsider;

    @BeforeEach
    void setUp() {
        clock.stopAt(NOW);
        User ownerUser = fixtures.user(email());
        ledgerId = fixtures.personalLedgerId(ownerUser);
        jdbc.update("update ledger set name = ? where id = ?", LEDGER_NAME, ledgerId);
        formerUser = fixtures.user(email());
        fixtures.addMember(ledgerId, formerUser, LedgerRole.MEMBER);
        fixtures.endMembership(ledgerId, formerUser, "LEFT");
        former = ServerClient.signedIn(port, formerUser.getId(), NOW);
        outsider = ServerClient.signedIn(port, fixtures.user(email()).getId(), NOW);
    }

    @Test
    void 지난_구성원은_403_NO_LONGER_MEMBER이고_응답에_장부의_값이_없다() throws Exception {
        Reply reply = former.get(accounts(ledgerId));

        reply.assertProblem(403, "Forbidden", "NO_LONGER_MEMBER");
        assertThat(reply.body()).doesNotContain(LEDGER_NAME, ledgerId.toString());
        // 내보내진 사람도 같다.
        User removedUser = fixtures.user(email());
        fixtures.addMember(ledgerId, removedUser, LedgerRole.VIEWER);
        fixtures.endMembership(ledgerId, removedUser, "REMOVED");
        ServerClient.signedIn(port, removedUser.getId(), NOW).get(accounts(ledgerId))
                .assertProblem(403, "Forbidden", "NO_LONGER_MEMBER");
        // 대조: 기록이 없는 사람에게는 장부가 있다는 것도 드러내지 않는다.
        outsider.get(accounts(ledgerId)).assertProblem(404, "Not Found", "NOT_FOUND");
    }

    @Test
    void 지난_구성원의_403은_본문을_읽고_검증하기_전이다() throws Exception {
        String path = LedgerProbeController.PATH.replace("{ledgerId}", ledgerId.toString());
        int before = probe.calls.get();

        for (String body : List.of("{", "{}", "{\"value\":\"x\"}")) {
            former.postJson(path, body).assertProblem(403, "Forbidden", "NO_LONGER_MEMBER");
        }
        assertThat(probe.calls.get()).as("지난 구성원의 요청은 컨트롤러에 닿지 않는다").isEqualTo(before);
    }

    @Test
    void 장부_경로의_모든_핸들러가_지난_구성원에게_403_NO_LONGER_MEMBER다() throws Exception {
        List<Route> routes = ledgerRoutes();
        assertThat(routes).extracting(Route::toString)
                .contains("GET " + PREFIX + "/accounts", "POST " + PREFIX + "/transactions");

        for (Route route : routes) {
            String path = route.pattern().replaceFirst(VARIABLE, ledgerId.toString())
                    .replaceAll(VARIABLE, UUID.randomUUID().toString());
            Reply reply = former.send(route.method(), path, "{", "Content-Type", route.consumes(),
                    "Accept", route.produces());

            assertThat(reply.status()).as(route.toString()).isEqualTo(403);
            reply.assertProblem(403, "Forbidden", "NO_LONGER_MEMBER");
        }
    }

    /** 다시 참여해도 지난 기록은 남지만 지금 구성원인지를 먼저 본다. 역할의 기본 규칙도 그대로다. */
    @Test
    void 다시_참여한_사람은_지난_기록이_있어도_지금_역할대로_판정한다() throws Exception {
        fixtures.addMember(ledgerId, formerUser, LedgerRole.VIEWER);

        assertThat(former.get(accounts(ledgerId)).status()).isEqualTo(200);
        String valid = "{\"name\":\"현금\",\"type\":\"CASH\",\"openingBalance\":0,\"openingDate\":\"2026-11-01\"}";
        former.postJson(accounts(ledgerId), valid).assertProblem(403, "Forbidden", "FORBIDDEN");
    }

    /**
     * 지난 기록은 그 장부에서만 쓴다(사용자 둘, 서로 다른 장부). 다른 장부의 기록으로 이 장부가 드러나지 않고, 남의 기록이
     * 내 판정에 섞이지 않는다.
     */
    @Test
    void 지난_기록은_그_장부와_그_사람에게만_쓴다() throws Exception {
        User otherOwner = fixtures.user(email());
        UUID otherLedger = fixtures.personalLedgerId(otherOwner);
        User otherFormer = fixtures.user(email());
        fixtures.addMember(otherLedger, otherFormer, LedgerRole.MEMBER);
        fixtures.endMembership(otherLedger, otherFormer, "REMOVED");
        ServerClient otherFormerClient = ServerClient.signedIn(port, otherFormer.getId(), NOW);

        former.get(accounts(otherLedger)).assertProblem(404, "Not Found", "NOT_FOUND");
        otherFormerClient.get(accounts(ledgerId)).assertProblem(404, "Not Found", "NOT_FOUND");
        otherFormerClient.get(accounts(otherLedger)).assertProblem(403, "Forbidden", "NO_LONGER_MEMBER");
        former.get(accounts(ledgerId)).assertProblem(403, "Forbidden", "NO_LONGER_MEMBER");
        // 없는 장부와 형식이 틀린 장부 id는 그대로 404다.
        former.get(accounts(UUID.randomUUID())).assertProblem(404, "Not Found", "NOT_FOUND");
        former.get("/api/v1/ledgers/not-a-uuid/accounts").assertProblem(404, "Not Found", "NOT_FOUND");
        // 대조: 소유자는 그대로 열린다.
        assertThat(ServerClient.signedIn(port, otherOwner.getId(), NOW).get(accounts(otherLedger)).status())
                .isEqualTo(200);
    }

    /** 장부 경로의 핸들러. 테스트용 탐침도 넣는다(본문을 읽는 경로). */
    private List<Route> ledgerRoutes() {
        return mappings.getHandlerMethods().keySet().stream()
                .flatMap(info -> info.getPathPatternsCondition().getPatternValues().stream()
                        .filter(pattern -> pattern.startsWith(PREFIX + "/"))
                        .flatMap(pattern -> methods(info).map(method -> new Route(method, pattern,
                                first(info.getConsumesCondition().getConsumableMediaTypes(), "application/json"),
                                first(info.getProducesCondition().getProducibleMediaTypes(), "*/*")))))
                .toList();
    }

    private static Stream<String> methods(RequestMappingInfo info) {
        Set<RequestMethod> methods = info.getMethodsCondition().getMethods();
        return methods.isEmpty() ? Stream.of("GET", "POST") : methods.stream().map(RequestMethod::name);
    }

    private static String first(Set<MediaType> types, String otherwise) {
        return types.stream().findFirst().map(MediaType::toString).orElse(otherwise);
    }

    private static String accounts(UUID ledger) {
        return "/api/v1/ledgers/" + ledger + "/accounts";
    }

    private static String email() {
        return UUID.randomUUID().toString().substring(0, 18) + "@example.com";
    }

    private record Route(String method, String pattern, String consumes, String produces) {

        @Override
        public String toString() {
            return method + " " + pattern;
        }
    }
}
