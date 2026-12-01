package app.accountbook.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.ZoneId;
import java.time.ZonedDateTime;
import org.junit.jupiter.api.Test;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.support.CronExpression;

/**
 * 탈퇴 영구 삭제가 매일 05:00(Asia/Seoul)에 한 번 돈다(#506). 휴지통 자동 삭제(04:00), refresh token 정리(04:30), 비밀번호
 * 재설정 토큰 정리(04:45)와 겹치지 않는다.
 * DB 없이 설정만 본다.
 */
class WithdrawalPurgeScheduleTest {

    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

    @Test
    void 매일_서울_시각_5시에_돌고_설정으로_바꾸거나_끌_수_있다() throws NoSuchMethodException {
        Scheduled scheduled = WithdrawalPurge.class.getDeclaredMethod("run").getAnnotation(Scheduled.class);

        assertThat(scheduled.zone()).isEqualTo("Asia/Seoul");
        assertThat(scheduled.cron()).isEqualTo("${accountbook.withdrawal-purge.cron:0 0 5 * * *}");
    }

    @Test
    void 다음_실행은_서울의_다음_5시이고_하루에_한_번이다() {
        CronExpression cron = CronExpression.parse(WithdrawalPurge.CRON);

        assertThat(cron.next(ZonedDateTime.of(2026, 12, 31, 4, 59, 59, 0, SEOUL)))
                .isEqualTo(ZonedDateTime.of(2026, 12, 31, 5, 0, 0, 0, SEOUL));
        assertThat(cron.next(ZonedDateTime.of(2026, 12, 31, 5, 0, 0, 0, SEOUL)))
                .isEqualTo(ZonedDateTime.of(2027, 1, 1, 5, 0, 0, 0, SEOUL));
    }
}
