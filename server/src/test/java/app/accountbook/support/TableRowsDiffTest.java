package app.accountbook.support;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** DB 스냅샷 비교(#481)가 어긋난 표와 행만 짚는다. DB 없이 돈다. */
class TableRowsDiffTest {

    @Test
    void 같으면_어긋난_곳이_없다() {
        Map<String, List<Map<String, Object>>> rows = Map.of("account", List.of(row(1, "a")));

        assertThat(TableRows.differences(rows, rows)).isEmpty();
    }

    @Test
    void 바뀐_행과_생긴_행과_없어진_행을_표와_id로_짚는다() {
        Map<String, List<Map<String, Object>>> before = Map.of(
                "account", List.of(row(1, "a"), row(2, "b")),
                "category", List.of(row(9, "c")));
        Map<String, List<Map<String, Object>>> after = Map.of(
                "account", List.of(row(1, "a2"), row(3, "n")),
                "category", List.of(row(9, "c")));

        assertThat(TableRows.differences(before, after)).containsExactly(
                "account id=1: 전 {id=1, name=a} → 후 {id=1, name=a2}",
                "account id=2: 전 {id=2, name=b} → 후 없음",
                "account id=3: 전 없음 → 후 {id=3, name=n}");
    }

    /** 기본 키가 여러 열이라 id 열이 없는 표(#612)는 행 전체로 맞춘다. 바뀐 행은 없어진 행과 생긴 행으로 나온다. */
    @Test
    void id_열이_없는_표는_행_전체로_맞춘다() {
        Map<String, List<Map<String, Object>>> before = Map.of("past", List.of(pair("a", "x"), pair("b", "y")));
        Map<String, List<Map<String, Object>>> after = Map.of("past", List.of(pair("a", "x"), pair("b", "z")));

        assertThat(TableRows.differences(before, before)).isEmpty();
        assertThat(TableRows.differences(before, after)).containsExactly(
                "past 행 {owner=b, reason=y}: 전 {owner=b, reason=y} → 후 없음",
                "past 행 {owner=b, reason=z}: 전 없음 → 후 {owner=b, reason=z}");
    }

    @Test
    void 생기거나_없어진_표도_짚는다() {
        Map<String, List<Map<String, Object>>> before = Map.of("account", List.of());
        Map<String, List<Map<String, Object>>> after = Map.of("account", List.of(), "audit", List.of());

        assertThat(TableRows.differences(before, after)).containsExactly("audit: 전 없음 → 후 표 있음(0행)");
    }

    private static Map<String, Object> pair(String owner, String reason) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("owner", owner);
        row.put("reason", reason);
        return row;
    }

    /** 조회 결과의 행처럼 열 순서를 지킨다. */
    private static Map<String, Object> row(int id, String name) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", id);
        row.put("name", name);
        return row;
    }
}
