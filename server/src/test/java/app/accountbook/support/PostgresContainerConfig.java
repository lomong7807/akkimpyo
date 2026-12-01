package app.accountbook.support;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.test.context.DynamicPropertyRegistrar;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * 테스트 JVM 전체가 PostgreSQL 17 컨테이너 1개를 공유한다(Testcontainers 싱글턴 컨테이너 방식).
 * 컨테이너는 이 클래스가 처음 쓰일 때 static 초기화에서 한 번 켜고, 정리는 JVM 종료 시 Testcontainers(Ryuk)가 한다.
 * 컨테이너를 빈으로 내주지 않는다. 빈이면 Spring Boot가 컨텍스트를 닫을 때 컨테이너도 멈춰,
 * 컨텍스트 캐시(32개)가 넘쳐 오래된 컨텍스트가 닫히면 그 뒤의 모든 DB 테스트가 실패한다(#359, ContextCacheOverflowTest).
 * 접속 정보는 운영처럼 환경 변수 자리(DB_URL, DB_USERNAME, DB_PASSWORD)로 넣는다.
 * Flyway에는 전과 같이(@ServiceConnection이 하던 대로) 따로 접속 정보를 준다. 그러면 Flyway가 앱의 연결 풀 밖에서
 * 연결을 열어, 풀을 1개로 둔 테스트(SignupHashOutsideTransactionTest)에서도 마이그레이션이 연결을 기다리지 않는다.
 */
@TestConfiguration(proxyBeanMethods = false)
class PostgresContainerConfig {

    private static final PostgreSQLContainer POSTGRES =
            new PostgreSQLContainer(DockerImageName.parse("postgres:17"))
                    // 진단(합치지 않는다): autovacuum이 계획 테스트의 준비와 겹치게 1초마다 돈다.
                    .withCommand("postgres", "-c", "fsync=off", "-c", "autovacuum_naptime=1");

    static {
        POSTGRES.start();
    }

    @Bean
    DynamicPropertyRegistrar postgresConnection() {
        return registry -> {
            registry.add("DB_URL", POSTGRES::getJdbcUrl);
            registry.add("DB_USERNAME", POSTGRES::getUsername);
            registry.add("DB_PASSWORD", POSTGRES::getPassword);
            registry.add("spring.flyway.url", POSTGRES::getJdbcUrl);
            registry.add("spring.flyway.user", POSTGRES::getUsername);
            registry.add("spring.flyway.password", POSTGRES::getPassword);
        };
    }
}
