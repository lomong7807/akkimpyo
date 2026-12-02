package app.accountbook.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.time.Duration;
import java.time.ZonedDateTime;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.support.CronExpression;

/**
 * 초대 추측 실패 정리가 매일 05:45(Asia/Seoul)에 한 번 돌고(#617), 다른 정리 작업(04:00~05:30)과 겹치지 않는다. 행에 IP가 있어
 * 보관 상한이 처리방침에 적을 접근 로그 보관 기간과 같다. DB 없이 설정과 기획 문서만 본다.
 */
class InviteGuessCleanupScheduleTest {

    @Test
    void 매일_서울_시각_5시_45분에_돌고_설정으로_바꾸거나_끌_수_있다() throws NoSuchMethodException {
        Scheduled scheduled = InviteGuessCleanup.class.getDeclaredMethod("run").getAnnotation(Scheduled.class);

        assertThat(scheduled.zone()).isEqualTo("Asia/Seoul");
        assertThat(scheduled.cron()).isEqualTo("${accountbook.invite-guess-cleanup.cron:0 45 5 * * *}");
    }

    @Test
    void 다음_실행은_서울의_다음_5시_45분이고_하루에_한_번이다() {
        CronExpression cron = CronExpression.parse(InviteGuessCleanup.CRON);

        assertThat(cron.next(ZonedDateTime.of(2026, 12, 2, 5, 44, 59, 0, SecurityAuditCleanupScheduleTest.SEOUL)))
                .isEqualTo(ZonedDateTime.of(2026, 12, 2, 5, 45, 0, 0, SecurityAuditCleanupScheduleTest.SEOUL));
        assertThat(cron.next(ZonedDateTime.of(2026, 12, 31, 5, 45, 0, 0, SecurityAuditCleanupScheduleTest.SEOUL)))
                .isEqualTo(ZonedDateTime.of(2027, 1, 1, 5, 45, 0, 0, SecurityAuditCleanupScheduleTest.SEOUL));
    }

    @Test
    void 보관_상한은_기획_문서의_접근_로그_보관_기간과_같은_14일이고_막힘이_끝나고_하루_남긴다() throws IOException {
        Matcher matcher = Pattern.compile("접근 로그\\(IP 포함\\) 보관 (\\d+)일")
                .matcher(Files.readString(SecurityAuditCleanupScheduleTest.FEATURE_SPEC));

        assertThat(matcher.find()).isTrue();
        assertThat(InviteGuessCleanup.CAP).isEqualTo(Duration.ofDays(Long.parseLong(matcher.group(1))))
                .isEqualTo(Duration.ofDays(14));
        assertThat(InviteGuessCleanup.QUIET).isEqualTo(Duration.ofDays(1));
    }
}
