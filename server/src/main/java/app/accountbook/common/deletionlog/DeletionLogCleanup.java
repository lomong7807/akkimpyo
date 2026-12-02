package app.accountbook.common.deletionlog;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.LocalDate;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 보관 기간이 지난 삭제 기록 파일을 서버 디스크에서 매일 한 번 지운다(#140, security). 기록에는 탈퇴한 사람의 사용자 id가 있어
 * 기간 뒤에 남기지 않는다. 보관 기간 N(기본 40일)은 한 줄이 남는 최장 일수다. 날짜 D의 파일의 가장 이른 줄은 서울 D일 0시에
 * 쓰였으므로 서울 날짜로 D + N − 1일에 지운다. 그때 줄의 나이는 N − 2일 남짓에서 N − 1일 남짓이다. 작업이 하루 늦어도 N일을
 * 조금 넘을 뿐이고, 기본값에서 가장 새 줄도 백업의 최장 보관 35일보다 오래 남는다. Object Storage의 사본은 devops의 수명
 * 주기가 지운다(ADR 008 결정 8).
 *
 * <p>로그에는 지운 파일 수만 남긴다. 실패해도 예외를 스케줄러로 내지 않는다. 공개 메서드가 없다.
 */
@Component
final class DeletionLogCleanup {

    /** 매일 05:30. 다른 정리 작업(04:00, 04:30, 04:45, 05:00, 05:15)과 겹치지 않게 둔다. {@code -}로 끈다(테스트). */
    static final String CRON = "0 30 5 * * *";
    static final String ZONE = "Asia/Seoul";

    private static final Logger log = LoggerFactory.getLogger(DeletionLogCleanup.class);

    private final DeletionLogSettings settings;
    private final Clock clock;

    DeletionLogCleanup(DeletionLogSettings settings, Clock clock) {
        this.settings = settings;
        this.clock = clock;
    }

    @Scheduled(cron = "${accountbook.deletion-log-cleanup.cron:" + CRON + "}", zone = ZONE)
    void run() {
        try {
            log.info("deletion log cleanup: {} files", deleteExpired());
        } catch (RuntimeException e) {
            log.error("deletion log cleanup failed", e);
        }
    }

    /** 지운 파일 수. 꺼져 있으면 0이다. 한 파일을 지우지 못해도 나머지는 지운다. */
    int deleteExpired() {
        if (!settings.enabled()) {
            return 0;
        }
        LocalDate newestDeleted = LocalDate.ofInstant(clock.instant(), DeletionLogFiles.ZONE)
                .minusDays(settings.retentionDays() - 1L);
        int deleted = 0;
        for (Path file : DeletionLogFiles.list(settings.dir())) {
            if (!DeletionLogFiles.dayOf(file).orElseThrow().isAfter(newestDeleted)) {
                try {
                    Files.delete(file);
                    deleted++;
                } catch (IOException e) {
                    log.error("deletion log cleanup: could not delete {}", file.getFileName(), e);
                }
            }
        }
        return deleted;
    }
}
