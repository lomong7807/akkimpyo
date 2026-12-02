package app.accountbook.common.deletionlog;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.support.CapturedLogs;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.scheduling.annotation.Scheduled;

/**
 * 보관 기간이 지난 삭제 기록 파일 정리(#140, security). 날짜 경계는 서울 자정이다. 스프링 컨텍스트 없이 임시 디렉터리와 멈춘
 * 시계로 작업을 직접 만든다(테스트 설정은 예약 실행을 끈다).
 */
class DeletionLogCleanupTest {

    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    static final Path ADR = Path.of("../docs/adr/008-backup-and-restore.md");

    @TempDir Path dir;
    final StoppedClock clock = new StoppedClock();

    @BeforeEach
    void setUp() {
        clock.stopAt(Instant.parse("2026-12-01T20:30:00Z"));
    }

    /** 보관 40일: 서울 2026-12-02가 되는 순간 2026-10-24의 파일을 지우고 2026-10-25의 파일은 둔다. */
    @ParameterizedTest
    @CsvSource({"2026-12-01T14:59:59.999999Z, false", "2026-12-01T15:00:00Z, true"})
    void 날짜_D의_파일은_서울_날짜로_D_더하기_39일에_지운다(Instant now, boolean deleted) throws IOException {
        clock.stopAt(now);
        Path older = file(LocalDate.of(2026, 9, 30));
        Path boundary = file(LocalDate.of(2026, 10, 24));
        Path kept = file(LocalDate.of(2026, 10, 25));
        Path today = file(LocalDate.ofInstant(now, SEOUL));

        int count = cleanup().deleteExpired();

        assertThat(count).isEqualTo(deleted ? 2 : 1);
        assertThat(older).doesNotExist();
        assertThat(Files.exists(boundary)).isEqualTo(!deleted);
        assertThat(kept).exists();
        assertThat(today).exists();
    }

    /**
     * ADR 008 결정 8: 한 줄이 남는 최장 기간은 40일이다. 또 기록은 그것이 필요한 백업(최장 35일)보다 먼저 지워지지 않는다.
     * 매일 05:30에 돌 때 파일의 가장 이른 줄(D일 0시)과 가장 늦은 줄(D+1일 0시 직전)이 지워지는 나이를 본다. 월말, 윤년을 넣는다.
     */
    @ParameterizedTest
    @ValueSource(strings = {"2026-12-31", "2027-02-28", "2028-02-29", "2027-03-31"})
    void 줄이_남는_기간은_40일보다_짧고_백업의_최장_35일보다_길다(LocalDate day) throws IOException {
        Path file = file(day);
        ZonedDateTime run = day.atTime(5, 30).atZone(SEOUL);
        for (int i = 0; i < 60 && Files.exists(file); i++) {
            run = run.plusDays(1);
            clock.stopAt(run.toInstant());
            cleanup().deleteExpired();
        }

        assertThat(file).doesNotExist();
        assertThat(Duration.between(day.atStartOfDay(SEOUL), run)).isLessThan(Duration.ofDays(40));
        assertThat(Duration.between(day.plusDays(1).atStartOfDay(SEOUL), run)).isGreaterThan(Duration.ofDays(35));
    }

    @Test
    void 이름이_기록_파일이_아닌_것은_건드리지_않는다() throws IOException {
        Path note = Files.writeString(dir.resolve("notes.txt"), "x");
        Path partial = Files.writeString(dir.resolve("deletion-log-2020-01-01.log.tmp"), "x");
        Path badDate = Files.writeString(dir.resolve("deletion-log-2020-02-30.log"), "x");
        Path folder = Files.createDirectory(dir.resolve("deletion-log-2020-01-02.log"));

        assertThat(cleanup().deleteExpired()).isZero();

        assertThat(note).exists();
        assertThat(partial).exists();
        assertThat(badDate).exists();
        assertThat(folder).exists();
    }

    @Test
    void 보관_일수를_바꾸면_그_일수로_지운다() throws IOException {
        Path yesterday = file(LocalDate.of(2026, 12, 1));
        Path today = file(LocalDate.of(2026, 12, 2));
        DeletionLogSettings settings = new DeletionLogSettings(new MockEnvironment()
                .withProperty(DeletionLogSettings.ENABLED, "true")
                .withProperty(DeletionLogSettings.KEY, TestDeletionLog.encodedKey())
                .withProperty(DeletionLogSettings.DIR, dir.toString())
                .withProperty(DeletionLogSettings.RETENTION_DAYS, "2"));

        assertThat(new DeletionLogCleanup(settings, clock).deleteExpired()).isEqualTo(1);

        assertThat(yesterday).doesNotExist();
        assertThat(today).as("오늘 쓰는 파일").exists();
    }

    @Test
    void 꺼져_있으면_아무것도_지우지_않는다() throws IOException {
        Path old = file(LocalDate.of(2020, 1, 1));

        assertThat(new DeletionLogCleanup(new DeletionLogSettings(new MockEnvironment()), clock).deleteExpired())
                .isZero();
        assertThat(old).exists();
    }

    /** 실패는 예약 실행으로 내지 않고 ERROR로 남긴다. 성공하면 지운 수만 남긴다. */
    @Test
    void 실패하면_예외를_내지_않고_ERROR를_남긴다() throws IOException {
        Path logs = dir.resolve("logs");
        DeletionLogCleanup cleanup = new DeletionLogCleanup(TestDeletionLog.enabledSettings(logs), clock);
        Files.writeString(DeletionLogFiles.of(logs, LocalDate.of(2020, 1, 1)), "line\n");

        try (CapturedLogs captured = CapturedLogs.start()) {
            cleanup.run();
            Files.delete(logs);
            cleanup.run();

            assertThat(captured.events())
                    .filteredOn(event -> event.getLoggerName().equals(DeletionLogCleanup.class.getName()))
                    .extracting(event -> event.getLevel() + " " + event.getFormattedMessage())
                    .containsExactly("INFO deletion log cleanup: 1 files", "ERROR deletion log cleanup failed");
        }
    }

    @Test
    void 매일_서울_05시_30분에_돌고_설정으로_끌_수_있다() throws NoSuchMethodException {
        Scheduled scheduled = DeletionLogCleanup.class.getDeclaredMethod("run").getAnnotation(Scheduled.class);

        assertThat(scheduled.cron()).isEqualTo("${accountbook.deletion-log-cleanup.cron:0 30 5 * * *}");
        assertThat(scheduled.zone()).isEqualTo("Asia/Seoul");
    }

    /** 기본 보관 일수는 ADR 008 결정 8의 삭제 기록 수명 주기 일수와 같다. ADR이 바뀌면 이 값도 같이 바꾼다. */
    @Test
    void 기본_보관_일수는_ADR_008의_삭제_기록_수명_주기_일수와_같다() throws IOException {
        Matcher matcher = Pattern.compile("삭제 기록의 수명 주기 일수는 (\\d+)일")
                .matcher(Files.readString(ADR, StandardCharsets.UTF_8));

        assertThat(matcher.find()).isTrue();
        assertThat(Integer.parseInt(matcher.group(1))).isEqualTo(DeletionLogSettings.DEFAULT_RETENTION_DAYS);
        assertThat(new DeletionLogSettings(new MockEnvironment()).retentionDays())
                .isEqualTo(DeletionLogSettings.DEFAULT_RETENTION_DAYS);
    }

    private DeletionLogCleanup cleanup() {
        return new DeletionLogCleanup(TestDeletionLog.enabledSettings(dir), clock);
    }

    private Path file(LocalDate day) throws IOException {
        return Files.writeString(DeletionLogFiles.of(dir, day), "line\n");
    }
}
