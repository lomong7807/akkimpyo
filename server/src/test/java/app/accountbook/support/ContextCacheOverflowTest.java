package app.accountbook.support;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.ImportAutoConfiguration;
import org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration;
import org.springframework.boot.jdbc.autoconfigure.JdbcTemplateAutoConfiguration;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.boot.testcontainers.service.connection.ServiceConnectionAutoConfiguration;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;

/**
 * 테스트 컨텍스트 캐시(기본 32개)가 넘쳐 오래된 컨텍스트가 닫혀도 공용 PostgreSQL 컨테이너가 멈추지 않는다(#359).
 * 속성 값 하나만 다른 컨텍스트 33개를 만들고, 각 컨텍스트에서 DB에 쿼리한다.
 * 33번째 컨텍스트가 캐시에 들어가면 가장 오래된 컨텍스트가 닫힌다. 그 뒤에도 쿼리가 되어야 한다.
 * 컨텍스트는 가볍게 둔다: DataSource와 JdbcTemplate만, 연결 풀은 1개.
 */
@SpringBootTest(classes = ContextCacheOverflowTest.JdbcOnly.class, webEnvironment = WebEnvironment.NONE,
        properties = "spring.datasource.hikari.maximum-pool-size=1")
@Import(PostgresContainerConfig.class)
class ContextCacheOverflowTest {

    /** DB 쿼리에 필요한 것만. ServiceConnectionAutoConfiguration은 컨테이너를 @ServiceConnection 빈으로 내주던 때에 필요했다. */
    @Configuration(proxyBeanMethods = false)
    @ImportAutoConfiguration({ServiceConnectionAutoConfiguration.class, DataSourceAutoConfiguration.class,
            JdbcTemplateAutoConfiguration.class})
    static class JdbcOnly {
    }

    abstract static class QueriesDb {

        @Autowired JdbcTemplate jdbc;

        @Test
        void dbAnswers() {
            assertThat(jdbc.queryForObject("select 1", Integer.class)).isEqualTo(1);
        }
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=1")
    class Context01 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=2")
    class Context02 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=3")
    class Context03 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=4")
    class Context04 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=5")
    class Context05 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=6")
    class Context06 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=7")
    class Context07 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=8")
    class Context08 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=9")
    class Context09 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=10")
    class Context10 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=11")
    class Context11 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=12")
    class Context12 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=13")
    class Context13 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=14")
    class Context14 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=15")
    class Context15 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=16")
    class Context16 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=17")
    class Context17 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=18")
    class Context18 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=19")
    class Context19 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=20")
    class Context20 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=21")
    class Context21 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=22")
    class Context22 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=23")
    class Context23 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=24")
    class Context24 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=25")
    class Context25 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=26")
    class Context26 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=27")
    class Context27 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=28")
    class Context28 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=29")
    class Context29 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=30")
    class Context30 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=31")
    class Context31 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=32")
    class Context32 extends QueriesDb {
    }

    @Nested
    @TestPropertySource(properties = "context-cache-overflow.index=33")
    class Context33 extends QueriesDb {
    }
}
