package app.accountbook.support;

import app.accountbook.user.TestPasswordHasherConfig;
import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.transaction.annotation.Transactional;

/**
 * 서비스 통합 테스트용 메타 어노테이션.
 * 실제 PostgreSQL 17(Testcontainers, 테스트 전체가 컨테이너 1개 공유)에 스프링 컨텍스트를 띄우고,
 * 각 테스트를 트랜잭션으로 감싸 끝나면 롤백한다. 테스트 준비용 {@link Fixtures}도 등록한다.
 * 비밀번호 해시는 가벼운 Argon2id 매개변수({@link TestPasswordHasherConfig})로 바꿔 쓴다.
 */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Documented
@SpringBootTest(properties = {"WEB_ORIGIN=" + HttpServerTest.ORIGIN, HttpServerTest.SIGNUP_ALLOWLIST,
        HttpServerTest.NO_SCHEDULED_JOBS, HttpServerTest.NO_REFRESH_TOKEN_CLEANUP,
        HttpServerTest.NO_PASSWORD_RESET_TOKEN_CLEANUP, HttpServerTest.NO_WITHDRAWAL_PURGE,
        HttpServerTest.NO_SECURITY_AUDIT_CLEANUP, HttpServerTest.NO_ORIGIN_REJECTION_FLUSH,
        HttpServerTest.CONSENT_TERMS_VERSION, HttpServerTest.CONSENT_PRIVACY_VERSION})
@Import({PostgresContainerConfig.class, TestPasswordHasherConfig.class, TestAccessTokens.KeyConfig.class,
        Fixtures.class})
@Transactional
public @interface IntegrationTest {
}
