package app.accountbook.support;

import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 표 이름마다 모든 행을 담은 DB 스냅샷 둘을 비교해 어긋난 표와 행을 글로 낸다(#481). 스냅샷 전체를 비교하는 단정은 실패해도
 * 어디가 달랐는지 알기 어렵다. 행은 {@code id} 열로 맞춘다.
 */
public final class TableRows {

    private TableRows() {
    }

    /**
     * flyway 이력과 보안 감사 기록(#567, 거절한 요청도 한 줄 남긴다)을 뺀 모든 테이블의 모든 행. 새 테이블이 생겨도 자동으로
     * 들어간다. bytea 열(token_hash)은 {@code byte[]}로 읽혀 {@code equals}가 주소를 비교하므로, 내용이 같아도 어긋난 것으로
     * 나온다. 16진수 글로 바꿔 담는다(#481).
     */
    public static Map<String, List<Map<String, Object>>> snapshot(JdbcTemplate jdbc) {
        List<String> tables = jdbc.queryForList("""
                select table_name from information_schema.tables
                 where table_schema = 'public' and table_type = 'BASE TABLE'
                   and table_name <> 'flyway_schema_history' and table_name <> 'security_audit_event'
                """, String.class);
        return tables.stream().collect(Collectors.toMap(Function.identity(),
                table -> jdbc.queryForList("select * from \"" + table + "\" order by id").stream()
                        .map(TableRows::readable).collect(Collectors.toList())));
    }

    private static Map<String, Object> readable(Map<String, Object> row) {
        Map<String, Object> readable = new LinkedHashMap<>();
        row.forEach((column, value) -> readable.put(column,
                value instanceof byte[] bytes ? "\\x" + HexFormat.of().formatHex(bytes) : value));
        return readable;
    }

    /** 어긋난 곳마다 한 줄. 표는 이름순, 행은 앞 스냅샷의 순서 뒤에 뒤 스냅샷에만 있는 행. 같으면 빈 목록. */
    public static List<String> differences(Map<String, List<Map<String, Object>>> before,
                                           Map<String, List<Map<String, Object>>> after) {
        Set<String> tables = new TreeSet<>(before.keySet());
        tables.addAll(after.keySet());
        List<String> differences = new ArrayList<>();
        for (String table : tables) {
            List<Map<String, Object>> was = before.get(table);
            List<Map<String, Object>> is = after.get(table);
            if (was == null || is == null) {
                differences.add("%s: 전 %s → 후 %s".formatted(table, describe(was), describe(is)));
                continue;
            }
            Map<Object, Map<String, Object>> wasById = byId(was);
            Map<Object, Map<String, Object>> isById = byId(is);
            Set<Object> ids = new LinkedHashSet<>(wasById.keySet());
            ids.addAll(isById.keySet());
            for (Object id : ids) {
                Map<String, Object> wasRow = wasById.get(id);
                Map<String, Object> isRow = isById.get(id);
                if (!Objects.equals(wasRow, isRow)) {
                    differences.add("%s id=%s: 전 %s → 후 %s".formatted(table, id, row(wasRow), row(isRow)));
                }
            }
        }
        return differences;
    }

    private static Map<Object, Map<String, Object>> byId(List<Map<String, Object>> rows) {
        Map<Object, Map<String, Object>> byId = new LinkedHashMap<>();
        rows.forEach(row -> byId.put(row.get("id"), row));
        return byId;
    }

    private static String describe(List<Map<String, Object>> rows) {
        return rows == null ? "없음" : "표 있음(%d행)".formatted(rows.size());
    }

    private static String row(Map<String, Object> row) {
        return row == null ? "없음" : row.toString();
    }
}
