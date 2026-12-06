package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.api.ServerClient.Reply;
import app.accountbook.support.Fixtures;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.user.User;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;

/** {@code /api/v1/ledgers/{ledgerId}/events}(#611, 계약 3절·5절). 다른 장부의 이벤트 id는 {@link ForeignIdAccessTest}가 본다. */
@LedgerApiTest
class EventHttpTest {

    /** 서울은 2026-11-28 00:30이고 UTC는 아직 11-27이다. 날짜의 끝은 서울의 오늘로부터 1년 뒤인 2027-11-28이다. */
    static final Instant NOW = Instant.parse("2026-11-27T15:30:00Z");
    static final String SERVER_TIME = "[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{3}Z";

    @LocalServerPort int port;
    @Autowired StoppedClock clock;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;

    private UUID ledgerId;
    private ServerClient client;

    @BeforeEach
    void setUp() {
        clock.stopAt(NOW);
        User owner = fixtures.user(UUID.randomUUID().toString().substring(0, 18) + "@example.com");
        ledgerId = fixtures.personalLedgerId(owner);
        client = ServerClient.signedIn(port, owner.getId(), NOW);
    }

    @Test
    void 만들면_201이고_본문은_목록의_항목과_같다() throws Exception {
        Reply created = client.postJson(path(), body("\"  제주 여행 \"", "\"2026-11-10\"", "\"09:30\"",
                "\"2026-11-13\"", "\"18:00\"", "false"));

        assertThat(created.status()).as(created.body()).isEqualTo(201);
        assertThat(created.header("Content-Type")).isEqualTo("application/json");
        JsonNode event = created.json();
        assertThat(event.propertyNames()).containsExactly("id", "name", "startDate", "startTime", "endDate", "endTime",
                "excludeRecurring", "totalAmount", "createdAt", "updatedAt");
        assertThat(event.get("totalAmount").isIntegralNumber()).as("소속 거래가 없어도 null이 아니라 0").isTrue();
        assertThat(event.get("totalAmount").asLong()).isZero();
        assertThat(event.get("id").asString()).matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");
        assertThat(event.get("name").asString()).isEqualTo("제주 여행");
        assertThat(event.get("startDate").asString()).isEqualTo("2026-11-10");
        assertThat(event.get("startTime").asString()).isEqualTo("09:30");
        assertThat(event.get("endDate").asString()).isEqualTo("2026-11-13");
        assertThat(event.get("endTime").asString()).isEqualTo("18:00");
        assertThat(event.get("excludeRecurring").isBoolean()).isTrue();
        assertThat(event.get("excludeRecurring").asBoolean()).isFalse();
        assertThat(event.get("createdAt").asString()).matches(SERVER_TIME);
        assertThat(event.get("updatedAt").asString()).isEqualTo(event.get("createdAt").asString());
        assertThat(client.get(path()).json().get("items").get(0)).isEqualTo(event);
    }

    @ParameterizedTest(name = "excludeRecurring {0}")
    @CsvSource({"(빠짐)", "null"})
    void 반복_거래_제외는_빼거나_null이면_참이다(String excludeRecurring) throws Exception {
        Reply created = client.postJson(path(), body("\"여행\"", "\"2026-11-10\"", "\"09:30\"", "\"2026-11-13\"",
                "\"18:00\"", excludeRecurring));

        assertThat(created.status()).as(created.body()).isEqualTo(201);
        assertThat(created.json().get("excludeRecurring").asBoolean()).isTrue();
    }

    @Test
    void 목록은_시작이_늦은_순이고_쪽으로_나누지_않는다() throws Exception {
        assertThat(client.get(path()).json().get("items")).as("없으면 빈 목록").isEmpty();
        List<String> starts = List.of("2026-10-01", "2026-11-20", "2026-11-01");
        for (String start : starts) {
            assertThat(client.postJson(path(), body("\"" + start + "\"", "\"" + start + "\"", "\"00:00\"",
                    "\"" + start + "\"", "\"12:00\"", "true")).status()).isEqualTo(201);
        }

        Reply list = client.get(path());

        assertThat(list.status()).isEqualTo(200);
        assertThat(list.json().propertyNames()).containsExactly("items");
        assertThat(list.json().get("items").valueStream().map(item -> item.get("startDate").asString()).toList())
                .containsExactly("2026-11-20", "2026-11-01", "2026-10-01");
    }

    @Test
    void 고치면_200이고_자기_기간과는_겹치지_않는다() throws Exception {
        String id = client.postJson(path(), body("\"여행\"", "\"2026-11-10\"", "\"10:00\"", "\"2026-11-12\"",
                "\"10:00\"", "true")).json().get("id").asString();

        Reply updated = client.send("PUT", path() + "/" + id, body("\"가을 여행\"", "\"2026-11-10\"", "\"08:00\"",
                "\"2026-11-12\"", "\"10:00\"", "false"), "Content-Type", "application/json");

        assertThat(updated.status()).as(updated.body()).isEqualTo(200);
        assertThat(updated.json().get("id").asString()).isEqualTo(id);
        assertThat(updated.json().get("name").asString()).isEqualTo("가을 여행");
        assertThat(updated.json().get("startTime").asString()).isEqualTo("08:00");
        assertThat(updated.json().get("excludeRecurring").asBoolean()).isFalse();
        assertThat(client.get(path()).json().get("items").get(0)).isEqualTo(updated.json());
    }

    @Test
    void 지우면_204이고_다시_지우면_404다() throws Exception {
        String id = client.postJson(path(), body("\"여행\"", "\"2026-11-10\"", "\"10:00\"", "\"2026-11-12\"",
                "\"10:00\"", "true")).json().get("id").asString();

        Reply deleted = client.send("DELETE", path() + "/" + id, null);

        assertThat(deleted.status()).isEqualTo(204);
        assertThat(deleted.body()).isEmpty();
        assertThat(client.get(path()).json().get("items")).isEmpty();
        client.send("DELETE", path() + "/" + id, null).assertProblem(404, "Not Found", "NOT_FOUND");
        client.send("PUT", path() + "/" + id, "{}", "Content-Type", "application/json")
                .assertProblem(404, "Not Found", "NOT_FOUND");
    }

    @Test
    void 기간이_겹치면_시작일의_OVERLAP이고_종료와_다음_시작이_같으면_만든다() throws Exception {
        assertThat(client.postJson(path(), body("\"여행\"", "\"2026-11-30\"", "\"22:00\"", "\"2026-12-01\"",
                "\"00:00\"", "true")).status()).isEqualTo(201);

        client.postJson(path(), body("\"출장\"", "\"2026-11-30\"", "\"23:59\"", "\"2026-12-01\"", "\"09:00\"", "true"))
                .assertFieldErrors("startDate:OVERLAP");
        assertThat(client.postJson(path(), body("\"출장\"", "\"2026-12-01\"", "\"00:00\"", "\"2026-12-01\"",
                "\"09:00\"", "true")).status()).as("월 경계: 11-30 24:00에 끝나고 12-01 00:00에 시작").isEqualTo(201);
        assertThat(jdbc.queryForObject("select count(*) from event where ledger_id = ?", Long.class, ledgerId))
                .isEqualTo(2);
    }

    @Test
    void 빠진_입력란을_모두_알리고_반복_거래_제외는_빠져도_된다() throws Exception {
        client.postJson(path(), "{}").assertFieldErrors("name:REQUIRED", "startDate:REQUIRED", "startTime:REQUIRED",
                "endDate:REQUIRED", "endTime:REQUIRED");
    }

    /** 값을 다른 형으로 바꿔 받지 않는다(ADR 002 2절). */
    @ParameterizedTest(name = "{0}")
    @CsvSource(delimiterString = "|", textBlock = """
            이름이 숫자            | 1                | "2026-11-10"         | "10:00"    | "2026-11-12" | "10:00" | true   | name:INVALID_FORMAT
            없는 날짜             | "여행"            | "2026-02-30"         | "10:00"    | "2026-11-12" | "10:00" | true   | startDate:INVALID_FORMAT
            시각이 붙은 날짜        | "여행"            | "2026-11-10T10:00"   | "10:00"    | "2026-11-12" | "10:00" | true   | startDate:INVALID_FORMAT
            초가 있는 시각         | "여행"            | "2026-11-10"         | "10:00:00" | "2026-11-12" | "10:00" | true   | startTime:INVALID_FORMAT
            24시               | "여행"            | "2026-11-10"         | "10:00"    | "2026-11-12" | "24:00" | true   | endTime:INVALID_FORMAT
            한 자리 시          | "여행"            | "2026-11-10"         | "9:00"     | "2026-11-12" | "10:00" | true   | startTime:INVALID_FORMAT
            날짜가 숫자           | "여행"            | "2026-11-10"         | "10:00"    | 20261112     | "10:00" | true   | endDate:INVALID_FORMAT
            제외가 글자           | "여행"            | "2026-11-10"         | "10:00"    | "2026-11-12" | "10:00" | "true" | excludeRecurring:INVALID_FORMAT
            이름이 31자          | "가가가가가가가가가가가가가가가가가가가가가가가가가가가가가가가" | "2026-11-10" | "10:00" | "2026-11-12" | "10:00" | true | name:TOO_LONG
            종료가 시작과 같음       | "여행"            | "2026-11-10"         | "10:00"    | "2026-11-10" | "10:00" | true   | endDate:NOT_ALLOWED
            종료가 시작보다 앞       | "여행"            | "2026-11-10"         | "00:00"    | "2026-11-09" | "23:59" | true   | endDate:NOT_ALLOWED
            """)
    void 틀린_입력란은_400이다(String label, String name, String startDate, String startTime, String endDate,
                         String endTime, String excludeRecurring, String expected) throws Exception {
        client.postJson(path(), body(name, startDate, startTime, endDate, endTime, excludeRecurring))
                .assertFieldErrors(expected);
    }

    /** 시작일과 종료일은 거래 날짜와 같은 범위다: 2000-01-01부터 서울의 오늘(2026-11-28)로부터 1년 뒤(2027-11-28)까지. */
    @ParameterizedTest(name = "{0} ~ {1}")
    @CsvSource({
            "2000-01-01, 2000-01-02, ",
            "2027-11-27, 2027-11-28, ",
            "1999-12-31, 2000-01-02, startDate:OUT_OF_RANGE",
            "2027-11-27, 2027-11-29, endDate:OUT_OF_RANGE",
            "2027-11-29, 2027-11-30, startDate:OUT_OF_RANGE endDate:OUT_OF_RANGE"})
    void 날짜는_2000년부터_서울의_오늘로부터_1년_뒤까지다(String startDate, String endDate, String expected)
            throws Exception {
        Reply reply = client.postJson(path(), body("\"여행\"", "\"" + startDate + "\"", "\"10:00\"",
                "\"" + endDate + "\"", "\"10:00\"", "true"));

        if (expected == null) {
            assertThat(reply.status()).as(reply.body()).isEqualTo(201);
        } else {
            reply.assertFieldErrors(expected.split(" "));
        }
    }

    @Test
    void 고치기도_같은_검증이다() throws Exception {
        String id = client.postJson(path(), body("\"여행\"", "\"2026-11-10\"", "\"10:00\"", "\"2026-11-12\"",
                "\"10:00\"", "true")).json().get("id").asString();
        client.postJson(path(), body("\"출장\"", "\"2026-11-12\"", "\"10:00\"", "\"2026-11-14\"", "\"10:00\"", "true"));

        client.send("PUT", path() + "/" + id, "{\"name\":7}", "Content-Type", "application/json")
                .assertFieldErrors("name:INVALID_FORMAT", "startDate:REQUIRED", "startTime:REQUIRED",
                        "endDate:REQUIRED", "endTime:REQUIRED");
        client.send("PUT", path() + "/" + id, body("\"여행\"", "\"2026-11-10\"", "\"10:00\"", "\"2026-11-12\"",
                "\"10:01\"", "true"), "Content-Type", "application/json").assertFieldErrors("startDate:OVERLAP");
    }

    private String path() {
        return "/api/v1/ledgers/" + ledgerId + "/events";
    }

    /** 값은 JSON 그대로 적는다. {@code (빠짐)}이면 그 입력란을 뺀다. */
    private static String body(String name, String startDate, String startTime, String endDate, String endTime,
                               String excludeRecurring) {
        List<String> fields = new ArrayList<>();
        String[][] pairs = {{"name", name}, {"startDate", startDate}, {"startTime", startTime}, {"endDate", endDate},
                {"endTime", endTime}, {"excludeRecurring", excludeRecurring}};
        for (String[] pair : pairs) {
            if (!"(빠짐)".equals(pair[1])) {
                fields.add("\"" + pair[0] + "\":" + pair[1]);
            }
        }
        return "{" + String.join(",", fields) + "}";
    }
}
