package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.account.AccountType;
import app.accountbook.api.ServerClient.Reply;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.support.Fixtures;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.user.User;
import java.time.Instant;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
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
 * 장부 경로의 권한 표(docs/dev/phase2-contract.md 4절, ADR 009 결정 2)와 장부 경로의 모든 핸들러를 견준다(#11).
 * 핸들러는 손으로 나열하지 않고 스프링의 매핑에서 모은다. 표에 없는 경로가 생기거나 표의 경로가 사라지면 실패한다.
 * 경로마다 보기 전용과 편집 가능은 표의 단계대로 열리거나 403이고, 소유자는 어느 경로에서도 403을 받지 않는다.
 *
 * <p>단계는 기본 규칙(GET·HEAD는 구성원 전체, 그 밖은 편집 이상)과 핸들러의 표시로 정한다. {@link OwnerOnly}는 소유자만이고
 * (#610), {@link AllMembers}는 GET이 아닌데 구성원 전체다(나가기, #615). 표의 소유자만인 줄과 GET이 아닌 구성원 전체인 줄이
 * 각각 표시가 있는 핸들러와 같은지도 본다. 삭제된 장부에서도 되는 경로({@link AllowsDeletedLedger}, 복구 #614)도 표의
 * {@link #ALLOWS_DELETED}와 같은지 본다.
 */
@LedgerApiTest
class LedgerPermissionTableTest {

    private static final Instant NOW = Instant.parse("2026-11-27T03:00:00Z");
    private static final String PREFIX = "/api/v1/ledgers/{ledgerId}";
    private static final String VARIABLE = "\\{[^}]+}";
    private static final String ALL_MEMBERS = "구성원 전체";
    private static final String EDITORS = "편집 이상";
    private static final String OWNER_ONLY = "소유자만";
    /** 계약 3절의 "장부 자신"({@value #PREFIX} 그대로). */
    private static final String SELF = "(장부 자신)";

    /** 계약 4.1절과 4.2절의 표 그대로다. 키는 "메서드 경로"이고 경로는 {@value #PREFIX} 아래다. 줄을 바꾸면 계약의 표도 바꾼다. */
    static final Map<String, String> TABLE = table(
            "PUT " + SELF, OWNER_ONLY,
            "DELETE " + SELF, OWNER_ONLY,
            "POST /restore", OWNER_ONLY,
            "GET /members", ALL_MEMBERS,
            "PUT /members/{userId}/role", OWNER_ONLY,
            "DELETE /members/{userId}", OWNER_ONLY,
            "POST /leave", ALL_MEMBERS,
            "POST /transfer-ownership", OWNER_ONLY,
            "GET /invites", OWNER_ONLY,
            "POST /invites", OWNER_ONLY,
            "POST /invites/{inviteId}/cancel", OWNER_ONLY,
            "GET /accounts", ALL_MEMBERS,
            "POST /accounts", EDITORS,
            "PUT /accounts/{accountId}", EDITORS,
            "DELETE /accounts/{accountId}", EDITORS,
            "PUT /accounts/{accountId}/visibility", EDITORS,
            "GET /categories", ALL_MEMBERS,
            "POST /categories", EDITORS,
            "PUT /categories/{categoryId}", EDITORS,
            "DELETE /categories/{categoryId}", EDITORS,
            "GET /categories/{categoryId}/deletion-impact", ALL_MEMBERS,
            "GET /category-suggestions", ALL_MEMBERS,
            "GET /events", ALL_MEMBERS,
            "POST /events", EDITORS,
            "GET /events/{eventId}", ALL_MEMBERS,
            "PUT /events/{eventId}", EDITORS,
            "DELETE /events/{eventId}", EDITORS,
            "GET /events/{eventId}/transactions", ALL_MEMBERS,
            "GET /events/{eventId}/candidates", ALL_MEMBERS,
            "GET /exports", ALL_MEMBERS,
            "GET /stats/categories", ALL_MEMBERS,
            "GET /stats/daily", ALL_MEMBERS,
            "GET /stats/monthly", ALL_MEMBERS,
            "GET /stats/yearly", ALL_MEMBERS,
            "GET /transactions", ALL_MEMBERS,
            "POST /transactions", EDITORS,
            "GET /transactions/duplicates", ALL_MEMBERS,
            "GET /transactions/search", ALL_MEMBERS,
            "GET /transactions/trash", ALL_MEMBERS,
            "GET /transactions/{transactionId}", ALL_MEMBERS,
            "PUT /transactions/{transactionId}", EDITORS,
            "DELETE /transactions/{transactionId}", EDITORS,
            "POST /transactions/{transactionId}/cancel", EDITORS,
            "PUT /transactions/{transactionId}/event", EDITORS,
            "GET /transactions/{transactionId}/history", ALL_MEMBERS,
            "POST /transactions/{transactionId}/purge", EDITORS,
            "POST /transactions/{transactionId}/restore", EDITORS,
            "POST /transactions/{transactionId}/uncancel", EDITORS);

    /** 계약 4.1절에서 "삭제된 장부에서도 통과한다"인 경로. 줄을 바꾸면 계약의 표도 바꾼다. */
    static final Set<String> ALLOWS_DELETED = Set.of("POST /restore");

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;
    @Autowired LedgerProbeController probe;
    @Autowired @Qualifier("requestMappingHandlerMapping") RequestMappingHandlerMapping mappings;

    private User ownerUser;
    private User memberUser;
    private User viewerUser;
    private UUID ledgerId;
    private ServerClient owner;
    private ServerClient member;
    private ServerClient viewer;

    @BeforeEach
    void setUp() {
        clock.stopAt(NOW);
        ownerUser = fixtures.user(email());
        ledgerId = fixtures.personalLedgerId(ownerUser);
        owner = ServerClient.signedIn(port, ownerUser.getId(), NOW);
        memberUser = joined(LedgerRole.MEMBER);
        viewerUser = joined(LedgerRole.VIEWER);
        member = ServerClient.signedIn(port, memberUser.getId(), NOW);
        viewer = ServerClient.signedIn(port, viewerUser.getId(), NOW);
    }

    @Test
    void 장부_경로의_핸들러는_모두_권한_표에_있고_표의_경로는_모두_핸들러가_있다() {
        assertThat(ledgerRoutes().stream().map(Route::key).toList())
                .as("장부 경로의 핸들러(테스트용 탐침 빼고). 경로를 더하면 계약 4절과 이 표에 권한 단계를 적는다")
                .containsExactlyInAnyOrderElementsOf(TABLE.keySet());
    }

    @Test
    void 소유자만_표시가_있는_핸들러는_표에서_소유자만인_경로와_같다() {
        assertThat(ledgerRoutes().stream().filter(Route::ownerOnly).map(Route::key).toList())
                .as("@OwnerOnly가 있는 핸들러. 표시를 더하거나 빼면 계약 4절과 이 표의 단계를 같이 바꾼다")
                .containsExactlyInAnyOrderElementsOf(TABLE.entrySet().stream()
                        .filter(row -> row.getValue().equals(OWNER_ONLY)).map(Map.Entry::getKey).toList());
    }

    @Test
    void 구성원_전체_표시가_있는_핸들러는_표에서_GET이_아닌_구성원_전체_경로와_같다() {
        assertThat(ledgerRoutes().stream().filter(Route::allMembers).map(Route::key).toList())
                .as("@AllMembers가 있는 핸들러. 표시를 더하거나 빼면 계약 4절과 이 표의 단계를 같이 바꾼다")
                .containsExactlyInAnyOrderElementsOf(TABLE.entrySet().stream()
                        .filter(row -> row.getValue().equals(ALL_MEMBERS)
                                && !row.getKey().startsWith("GET ") && !row.getKey().startsWith("HEAD "))
                        .map(Map.Entry::getKey).toList());
    }

    @Test
    void 삭제된_장부에서도_통과_표시가_있는_핸들러는_표의_그_경로와_같다() {
        assertThat(ledgerRoutes().stream().filter(Route::allowsDeleted).map(Route::key).toList())
                .as("@AllowsDeletedLedger가 있는 핸들러. 표시를 더하거나 빼면 계약 4절을 같이 바꾼다")
                .containsExactlyInAnyOrderElementsOf(ALLOWS_DELETED);
    }

    @Test
    void 보기_전용은_구성원_전체_경로만_열리고_편집_이상과_소유자만_경로는_403이다() throws Exception {
        for (Route route : ledgerRoutes()) {
            assertAllowed(send(viewer, route), route, TABLE.get(route.key()).equals(ALL_MEMBERS));
            stayIn(viewerUser, LedgerRole.VIEWER);
        }
    }

    @Test
    void 편집_가능은_소유자만_경로만_403이다() throws Exception {
        for (Route route : ledgerRoutes()) {
            assertAllowed(send(member, route), route, !TABLE.get(route.key()).equals(OWNER_ONLY));
            stayIn(memberUser, LedgerRole.MEMBER);
        }
    }

    @Test
    void 소유자는_어느_경로에서도_403을_받지_않는다() throws Exception {
        for (Route route : ledgerRoutes()) {
            assertThat(send(owner, route).status()).as("소유자: " + route.key()).isNotEqualTo(403);
        }
    }

    @Test
    void 보기_전용은_조회가_되고_맞는_요청으로도_쓰지_못한다() throws Exception {
        UUID bank = fixtures.account(ownerUser, ledgerId, "은행", AccountType.BANK, 10_000,
                LocalDate.of(2026, 11, 1)).getId();
        String accounts = PREFIX.replace("{ledgerId}", ledgerId.toString()) + "/accounts";

        Reply listed = viewer.get(accounts);
        assertThat(listed.status()).isEqualTo(200);
        assertThat(listed.body()).contains(bank.toString(), "은행");
        assertThat(viewer.send("HEAD", accounts, null).status()).as("HEAD는 GET과 같다").isEqualTo(200);

        String valid = "{\"name\":\"현금\",\"type\":\"CASH\",\"openingBalance\":0,\"openingDate\":\"2026-11-01\"}";
        viewer.postJson(accounts, valid).assertProblem(403, "Forbidden", "FORBIDDEN");
        viewer.send("PUT", accounts + "/" + bank, valid, "Content-Type", "application/json")
                .assertProblem(403, "Forbidden", "FORBIDDEN");
        viewer.send("DELETE", accounts + "/" + bank, null).assertProblem(403, "Forbidden", "FORBIDDEN");
        assertThat(jdbc.queryForList("select name from account where ledger_id = ?", String.class, ledgerId))
                .as("아무것도 바뀌지 않았다").containsExactly("은행");

        // 대조: 같은 요청을 편집 가능이 보내면 만들어진다.
        assertThat(member.postJson(accounts, valid).status()).isEqualTo(201);
    }

    @Test
    void 보기_전용의_403은_본문을_읽고_검증하기_전이고_구성원이_아니면_여전히_404다() throws Exception {
        String path = LedgerProbeController.PATH.replace("{ledgerId}", ledgerId.toString());
        int before = probe.calls.get();

        for (String body : List.of("{", "{}", "{\"value\":\"x\"}")) {
            viewer.postJson(path, body).assertProblem(403, "Forbidden", "FORBIDDEN");
        }
        assertThat(probe.calls.get()).as("보기 전용의 쓰기는 컨트롤러에 닿지 않는다").isEqualTo(before);
        member.postJson(path, "{").assertProblem(400, "Bad Request", "MALFORMED_REQUEST");

        // 보기 전용으로 들어간 사람도 다른 장부에는 구성원이 아니다. 없는 장부와 같은 404다.
        String elsewhere = LedgerProbeController.PATH.replace("{ledgerId}",
                fixtures.personalLedgerId(fixtures.user(email())).toString());
        String missing = LedgerProbeController.PATH.replace("{ledgerId}", UUID.randomUUID().toString());
        viewer.postJson(elsewhere, "{").assertProblem(404, "Not Found", "NOT_FOUND");
        viewer.postJson(missing, "{").assertProblem(404, "Not Found", "NOT_FOUND");
    }

    private static void assertAllowed(Reply reply, Route route, boolean allowed) {
        if (allowed) {
            assertThat(reply.status()).as(route.key()).isNotEqualTo(403);
        } else {
            assertThat(reply.status()).as(route.key()).isEqualTo(403);
            reply.assertProblem(403, "Forbidden", "FORBIDDEN");
        }
    }

    private User joined(LedgerRole role) {
        User user = fixtures.user(email());
        fixtures.addMember(ledgerId, user, role);
        return user;
    }

    /** 나가기는 본문이 없어 권한을 지나면 정말 나간다(#615). 나갔으면 같은 권한으로 다시 넣어 다음 경로를 같은 처지로 본다. */
    private void stayIn(User user, LedgerRole role) {
        if (jdbc.queryForObject("select count(*) from ledger_member where ledger_id = ? and user_id = ?", Long.class,
                ledgerId, user.getId()) == 0) {
            fixtures.addMember(ledgerId, user, role);
        }
    }

    /**
     * 하위 id는 없는 값이다. 본문은 읽을 수 없는 JSON이라 권한을 지나도 아무것도 바꾸지 않는다. 본문이 없는 나가기만 예외라
     * 부른 쪽이 {@link #stayIn}으로 되돌린다.
     */
    private Reply send(ServerClient client, Route route) throws Exception {
        String path = route.pattern().replaceFirst(VARIABLE, ledgerId.toString())
                .replaceAll(VARIABLE, UUID.randomUUID().toString());
        return client.send(route.method(), path, "{", "Content-Type", route.consumes(), "Accept", route.produces());
    }

    /** 장부 경로(장부 자신 포함)의 핸들러. 테스트용 탐침({@link LedgerProbeController})은 뺀다. */
    private List<Route> ledgerRoutes() {
        return mappings.getHandlerMethods().entrySet().stream()
                .flatMap(handler -> {
                    RequestMappingInfo info = handler.getKey();
                    boolean ownerOnly = handler.getValue().hasMethodAnnotation(OwnerOnly.class);
                    boolean allMembers = handler.getValue().hasMethodAnnotation(AllMembers.class);
                    boolean allowsDeleted = handler.getValue().hasMethodAnnotation(AllowsDeletedLedger.class);
                    return info.getPathPatternsCondition().getPatternValues().stream()
                            .filter(pattern -> (pattern.equals(PREFIX) || pattern.startsWith(PREFIX + "/"))
                                    && !pattern.equals(LedgerProbeController.PATH))
                            .flatMap(pattern -> methods(info).map(method -> new Route(method, pattern,
                                    first(info.getConsumesCondition().getConsumableMediaTypes(), "application/json"),
                                    first(info.getProducesCondition().getProducibleMediaTypes(), "*/*"),
                                    ownerOnly, allMembers, allowsDeleted)));
                })
                .toList();
    }

    /** 메서드를 적지 않은 매핑은 모든 메서드를 받는다. 표에 없는 키가 되어 첫 테스트가 잡는다. */
    private static Stream<String> methods(RequestMappingInfo info) {
        Set<RequestMethod> methods = info.getMethodsCondition().getMethods();
        return methods.isEmpty() ? Stream.of("ANY") : methods.stream().map(RequestMethod::name);
    }

    private static String first(Set<MediaType> types, String otherwise) {
        return types.stream().findFirst().map(MediaType::toString).orElse(otherwise);
    }

    /** 키와 단계가 번갈아 나온다. 같은 키가 두 번 나오면 실패한다. */
    private static Map<String, String> table(String... rows) {
        Map<String, String> table = new LinkedHashMap<>();
        for (int i = 0; i < rows.length; i += 2) {
            if (table.put(rows[i], rows[i + 1]) != null) {
                throw new IllegalStateException("권한 표에 겹친 줄: " + rows[i]);
            }
        }
        return table;
    }

    private static String email() {
        return UUID.randomUUID().toString().substring(0, 18) + "@example.com";
    }

    private record Route(String method, String pattern, String consumes, String produces, boolean ownerOnly,
                         boolean allMembers, boolean allowsDeleted) {

        String key() {
            String below = pattern.substring(PREFIX.length());
            return method + " " + (below.isEmpty() ? SELF : below);
        }
    }
}
