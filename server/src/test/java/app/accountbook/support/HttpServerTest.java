package app.accountbook.support;

import app.accountbook.common.deletionlog.TestDeletionLog;
import app.accountbook.user.TestPasswordHasherConfig;
import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.context.annotation.Import;

/**
 * 실제 Tomcat을 빈 포트에 띄우고 HTTP로 부르는 테스트용 메타 어노테이션. 필터와 Tomcat이 직접 내는 응답까지 본다.
 * 요청은 다른 스레드에서 처리되므로 {@link IntegrationTest}와 달리 롤백되지 않는다. {@link SignedInUser}로 로그인해 부른다.
 * 테스트 컨텍스트마다 연결 풀이 따로 생겨 PostgreSQL의 연결 상한에 가까워지므로 풀을 작게 둔다.
 */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Documented
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT,
        properties = {"spring.datasource.hikari.maximum-pool-size=2", "WEB_ORIGIN=" + HttpServerTest.ORIGIN,
                HttpServerTest.SIGNUP_ALLOWLIST, HttpServerTest.NO_SCHEDULED_JOBS,
                HttpServerTest.NO_REFRESH_TOKEN_CLEANUP, HttpServerTest.NO_PASSWORD_RESET_TOKEN_CLEANUP,
                HttpServerTest.NO_WITHDRAWAL_PURGE, HttpServerTest.NO_LEDGER_PURGE,
                HttpServerTest.NO_SECURITY_AUDIT_CLEANUP, HttpServerTest.NO_DELETION_LOG_CLEANUP,
                HttpServerTest.NO_ORIGIN_REJECTION_FLUSH, HttpServerTest.NO_INVITE_GUESS_CLEANUP,
                HttpServerTest.CONSENT_TERMS_VERSION, HttpServerTest.CONSENT_PRIVACY_VERSION})
@Import({PostgresContainerConfig.class, TestPasswordHasherConfig.class, TestAccessTokens.KeyConfig.class,
        TestDeletionLog.Config.class, SignedInUser.class})
public @interface HttpServerTest {

    /** 운영에서 환경 변수로 받는 우리 출처. */
    String ORIGIN = "https://app.example.com";

    /** 가입 허용 목록(P-102). 테스트용 도메인은 테스트 설정에만 있고 운영 기본값에는 없다(SignupAllowlistTest). */
    String SIGNUP_ALLOWLIST = "SIGNUP_ALLOWLIST=@example.com";

    /** 매일 도는 작업(30일 자동 삭제)을 끈다. 테스트는 작업 메서드를 직접 부른다(TrashAutoPurgeTest). */
    String NO_SCHEDULED_JOBS = "accountbook.trash-purge.cron=-";

    /** 매일 도는 refresh token 정리를 끈다. 테스트는 작업 메서드를 직접 부른다(RefreshTokenCleanupTest). */
    String NO_REFRESH_TOKEN_CLEANUP = "accountbook.refresh-token-cleanup.cron=-";

    /** 매일 도는 비밀번호 재설정 토큰 정리를 끈다. 테스트는 작업 메서드를 직접 부른다(PasswordResetTokenCleanupTest). */
    String NO_PASSWORD_RESET_TOKEN_CLEANUP = "accountbook.password-reset-token-cleanup.cron=-";

    /** 매일 도는 탈퇴 영구 삭제를 끈다. 테스트는 고정 시계로 작업을 만들어 직접 부른다(WithdrawalPurgeTest). */
    String NO_WITHDRAWAL_PURGE = "accountbook.withdrawal-purge.cron=-";

    /** 매일 도는 삭제된 장부 영구 삭제(#614)를 끈다. 테스트는 작업 메서드를 직접 부른다(LedgerAutoPurgeTest). */
    String NO_LEDGER_PURGE = "accountbook.ledger-purge.cron=-";

    /** 매일 도는 보안 감사 기록 정리(#567)를 끈다. 테스트는 작업 메서드를 직접 부른다(SecurityAuditCleanupTest). */
    String NO_SECURITY_AUDIT_CLEANUP = "accountbook.security-audit-cleanup.cron=-";

    /** 매일 도는 삭제 기록 파일 정리(#140)를 끈다. 테스트는 작업 객체를 직접 만들어 부른다(DeletionLogCleanupTest). */
    String NO_DELETION_LOG_CLEANUP = "accountbook.deletion-log-cleanup.cron=-";

    /** 매일 도는 초대 추측 실패 정리(#617)를 끈다. 테스트는 작업 메서드를 직접 부른다(InviteGuessCleanupTest). */
    String NO_INVITE_GUESS_CLEANUP = "accountbook.invite-guess-cleanup.cron=-";

    /** 매분 도는 출처 거부 묶음 저장(#598)을 끈다. 테스트는 SecurityAuditFlush로 저장시킨다(SecurityAuditTest). */
    String NO_ORIGIN_REJECTION_FLUSH = "accountbook.security-audit.origin-rejection-flush.cron=-";

    /** 테스트의 지금 이용약관 버전(#504). 운영에서는 환경 변수로 받고 기본값이 없다(ConsentPropertiesTest). */
    String TERMS_VERSION = "2026-12-01";

    /** 테스트의 지금 개인정보 처리방침 버전. 두 버전을 바꿔 보낸 요청을 가려내도록 이용약관과 다른 값을 둔다. */
    String PRIVACY_VERSION = "2026-12-02";

    String CONSENT_TERMS_VERSION = "accountbook.consent.terms-version=" + TERMS_VERSION;

    String CONSENT_PRIVACY_VERSION = "accountbook.consent.privacy-version=" + PRIVACY_VERSION;
}
