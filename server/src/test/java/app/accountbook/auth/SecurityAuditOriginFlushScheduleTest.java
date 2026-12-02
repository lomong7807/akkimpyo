package app.accountbook.auth;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.annotation.PreDestroy;
import java.time.LocalDateTime;
import org.junit.jupiter.api.Test;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.support.CronExpression;

/**
 * 출처 거부의 1분 묶음(#598)은 매분 10초에 끝난 1분들을 저장하고, 서버가 내려갈 때 끝나지 않은 1분까지 저장한다. 저장하는
 * 내용은 SecurityAuditTest가 본다. 여기서는 DB 없이 그 둘이 걸려 있는지만 본다.
 */
class SecurityAuditOriginFlushScheduleTest {

    @Test
    void 매분_10초에_돌고_설정으로_바꾸거나_끌_수_있다() throws NoSuchMethodException {
        Scheduled scheduled = SecurityAudit.class.getDeclaredMethod("flushOriginRejections")
                .getAnnotation(Scheduled.class);

        assertThat(scheduled.cron())
                .isEqualTo("${accountbook.security-audit.origin-rejection-flush.cron:10 * * * * *}");
        CronExpression cron = CronExpression.parse(SecurityAudit.ORIGIN_REJECTION_FLUSH_CRON);
        assertThat(cron.next(LocalDateTime.of(2030, 1, 1, 0, 0, 10)))
                .isEqualTo(LocalDateTime.of(2030, 1, 1, 0, 1, 10));
        assertThat(cron.next(LocalDateTime.of(2030, 1, 1, 23, 59, 30)))
                .isEqualTo(LocalDateTime.of(2030, 1, 2, 0, 0, 10));
    }

    @Test
    void 서버가_내려갈_때_남은_묶음을_모두_저장한다() throws NoSuchMethodException {
        assertThat(SecurityAudit.class.getDeclaredMethod("flushAllOriginRejections")
                .isAnnotationPresent(PreDestroy.class)).isTrue();
    }
}
