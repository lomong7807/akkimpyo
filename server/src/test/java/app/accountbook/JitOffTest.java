package app.accountbook;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.support.IntegrationTest;
import com.zaxxer.hikari.HikariDataSource;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/**
 * 앱의 DB 연결은 JIT를 끈다(#728). 앱 문장은 모두 인덱스로 범위를 좁혀 읽는 짧은 문장인데, 비용 추정이 큰 문장은
 * JIT 컴파일에만 100~190ms를 쓴다. application.yml의 pgjdbc {@code options}가 연결마다 건다. DB 서버 설정이 아니다.
 */
@IntegrationTest
class JitOffTest {

    @Autowired HikariDataSource dataSource;

    @Test
    void connectionOfTheAppPoolHasJitOff() throws SQLException {
        try (Connection pooled = dataSource.getConnection()) {
            assertThat(show(pooled, "jit")).isEqualTo("off");
        }
        // 대조: 같은 DB에 풀 없이 붙으면 PostgreSQL 기본값이다. 위의 값은 DB 설정이 아니라 앱 연결이 건 것이다.
        try (Connection plain = DriverManager.getConnection(
                dataSource.getJdbcUrl(), dataSource.getUsername(), dataSource.getPassword())) {
            assertThat(show(plain, "jit")).isEqualTo("on");
        }
    }

    @Test
    void jitStaysOffAfterPoolRollbackAndReuse() throws SQLException {
        try (Connection connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            connection.rollback();
            assertThat(show(connection, "jit")).isEqualTo("off");
        }
    }

    private static String show(Connection connection, String name) throws SQLException {
        try (Statement statement = connection.createStatement();
             ResultSet rows = statement.executeQuery("show " + name)) {
            rows.next();
            return rows.getString(1);
        }
    }
}
