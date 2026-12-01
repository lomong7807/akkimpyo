package app.accountbook.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.ZoneId;
import java.time.ZonedDateTime;
import org.junit.jupiter.api.Test;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.support.CronExpression;

/**
 * 비밀번호 재설정 토큰 정리가 매일 04:45(Asia/Seoul)에 한 번 돈다(#503). 휴지통 자동 삭제(04:00), refresh token 정리(04:30)와
 * 겹치지 않는다. DB 없이 설정만 본다.
 */
class PasswordResetTokenCleanupScheduleTest {

    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

    @Test
    void 매일_서울_시각_4시_45분에_돌고_설정으로_바꾸거나_끌_수_있다() throws NoSuchMethodException {
        Scheduled scheduled = PasswordResetTokenCleanup.class.getDeclaredMethod("run").getAnnotation(Scheduled.class);

        assertThat(scheduled.zone()).isEqualTo("Asia/Seoul");
        assertThat(scheduled.cron()).isEqualTo("${accountbook.password-reset-token-cleanup.cron:0 45 4 * * *}");
    }

    @Test
    void 다음_실행은_서울의_다음_4시_45분이고_하루에_한_번이다() {
        CronExpression cron = CronExpression.parse(PasswordResetTokenCleanup.CRON);

        assertThat(cron.next(ZonedDateTime.of(2026, 11, 30, 4, 44, 59, 0, SEOUL)))
                .isEqualTo(ZonedDateTime.of(2026, 11, 30, 4, 45, 0, 0, SEOUL));
        assertThat(cron.next(ZonedDateTime.of(2026, 12, 31, 4, 45, 0, 0, SEOUL)))
                .isEqualTo(ZonedDateTime.of(2027, 1, 1, 4, 45, 0, 0, SEOUL));
    }
}
