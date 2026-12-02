package app.accountbook.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.support.CronExpression;

/**
 * 보안 감사 기록 정리가 매일 05:15(Asia/Seoul)에 한 번 돌고(#567), 보관 기간이 개인정보 처리방침에 적을 접근 로그 보관
 * 기간과 같다. 다른 정리 작업(04:00, 04:30, 04:45, 05:00)과 겹치지 않는다. DB 없이 설정과 기획 문서만 본다.
 */
class SecurityAuditCleanupScheduleTest {

    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    /** 처리방침에 적을 값을 모은 기획 문서. 테스트는 server/에서 돈다. */
    static final Path FEATURE_SPEC = Path.of("../docs/planning/03-feature-spec.md");

    @Test
    void 매일_서울_시각_5시_15분에_돌고_설정으로_바꾸거나_끌_수_있다() throws NoSuchMethodException {
        Scheduled scheduled = SecurityAuditCleanup.class.getDeclaredMethod("run").getAnnotation(Scheduled.class);

        assertThat(scheduled.zone()).isEqualTo("Asia/Seoul");
        assertThat(scheduled.cron()).isEqualTo("${accountbook.security-audit-cleanup.cron:0 15 5 * * *}");
    }

    @Test
    void 다음_실행은_서울의_다음_5시_15분이고_하루에_한_번이다() {
        CronExpression cron = CronExpression.parse(SecurityAuditCleanup.CRON);

        assertThat(cron.next(ZonedDateTime.of(2026, 11, 30, 5, 14, 59, 0, SEOUL)))
                .isEqualTo(ZonedDateTime.of(2026, 11, 30, 5, 15, 0, 0, SEOUL));
        assertThat(cron.next(ZonedDateTime.of(2026, 12, 31, 5, 15, 0, 0, SEOUL)))
                .isEqualTo(ZonedDateTime.of(2027, 1, 1, 5, 15, 0, 0, SEOUL));
    }

    /** 기록에는 IP가 있어 처리방침의 "접근 로그(IP 포함) 보관" 기간을 따른다. 문서의 값이 바뀌면 이 테스트가 알린다. */
    @Test
    void 보관_기간은_기획_문서의_접근_로그_보관_기간과_같은_14일이다() throws IOException {
        Matcher matcher = Pattern.compile("접근 로그\\(IP 포함\\) 보관 (\\d+)일").matcher(Files.readString(FEATURE_SPEC));

        assertThat(matcher.find())
                .as("%s에서 '접근 로그(IP 포함) 보관 N일'을 찾지 못했다. 문구가 바뀌었으면 이 테스트의 패턴을 고친다", FEATURE_SPEC)
                .isTrue();
        assertThat(SecurityAuditCleanup.RETENTION)
                .as("SecurityAuditCleanup.RETENTION과 %s의 접근 로그 보관 기간이 다르다", FEATURE_SPEC)
                .isEqualTo(Duration.ofDays(Long.parseLong(matcher.group(1))))
                .isEqualTo(Duration.ofDays(14));
    }
}
