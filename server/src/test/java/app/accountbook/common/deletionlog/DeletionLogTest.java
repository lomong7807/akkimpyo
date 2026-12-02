package app.accountbook.common.deletionlog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import app.accountbook.support.CapturedLogs;
import app.accountbook.support.IntegrationTest;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import ch.qos.logback.classic.Level;
import java.io.IOException;
import java.nio.file.FileSystems;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 삭제 기록은 DB 커밋 뒤에 쓴다(#140, dba). 실제로 커밋해야 하므로 테스트 트랜잭션 없이 돈다. 기록할 DB 행은 필요 없어
 * 남는 행이 없다. 기록기는 임시 디렉터리와 멈춘 시계로 직접 만들고, 공용 컨텍스트의 빈은 마지막 테스트에서 본다.
 */
@IntegrationTest
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class DeletionLogTest {

    static final Instant AT = Instant.parse("2026-12-02T01:02:03.456789Z");

    @Autowired TransactionTemplate transactionTemplate;
    @Autowired DeletionLog sharedLog;

    @TempDir Path dir;
    final StoppedClock clock = new StoppedClock();
    DeletionLog deletionLog;

    @BeforeEach
    void setUp() {
        clock.stopAt(AT);
        deletionLog = new DeletionLog(TestDeletionLog.enabledSettings(dir), clock);
    }

    @Test
    void 커밋하면_서명한_한_줄을_오늘_파일_끝에_쓴다() {
        UUID first = UUID.randomUUID();
        UUID second = UUID.randomUUID();

        transactionTemplate.executeWithoutResult(status -> {
            deletionLog.record(DeletionKind.TRANSACTION_PURGE, first, AT);
            deletionLog.record(DeletionKind.WITHDRAWAL_CANCEL, second, AT.plusSeconds(1));
        });
        transactionTemplate.executeWithoutResult(status ->
                deletionLog.record(DeletionKind.WITHDRAWAL_REQUEST, first, AT.plusSeconds(2)));

        assertThat(DeletionLogFiles.list(dir)).containsExactly(dir.resolve("deletion-log-2026-12-02.log"));
        assertThat(TestDeletionLog.written(dir)).containsExactly(
                new DeletionRecord(DeletionKind.TRANSACTION_PURGE, first, AT),
                new DeletionRecord(DeletionKind.WITHDRAWAL_CANCEL, second, AT.plusSeconds(1)),
                new DeletionRecord(DeletionKind.WITHDRAWAL_REQUEST, first, AT.plusSeconds(2)));
    }

    /** 커밋 전에 쓰면 실패한 삭제의 기록이 남아 다시 적용할 때 멀쩡한 데이터를 지운다(dba). */
    @Test
    void 커밋되지_않으면_쓰지_않는다() {
        transactionTemplate.executeWithoutResult(status -> {
            deletionLog.record(DeletionKind.TRANSACTION_PURGE, UUID.randomUUID(), AT);
            status.setRollbackOnly();
        });
        assertThatThrownBy(() -> transactionTemplate.executeWithoutResult(status -> {
            deletionLog.record(DeletionKind.WITHDRAWAL_PURGE, UUID.randomUUID(), AT);
            throw new IllegalStateException("지우다 실패");
        })).hasMessage("지우다 실패");

        assertThat(TestDeletionLog.lines(dir)).isEmpty();
    }

    /** 커밋 뒤를 알 수 없으니 트랜잭션 밖에서 부르는 것은 코드의 잘못이다. */
    @Test
    void 트랜잭션_밖에서_부르면_예외이고_쓰지_않는다() {
        assertThatThrownBy(() -> deletionLog.record(DeletionKind.TRANSACTION_PURGE, UUID.randomUUID(), AT))
                .isInstanceOf(IllegalStateException.class);

        assertThat(TestDeletionLog.lines(dir)).isEmpty();
    }

    /**
     * 커밋한 뒤 파일 쓰기가 실패하면 이미 지운 것을 되돌릴 수 없으므로 요청은 성공으로 끝나고, ERROR 로그에 종류, 대상 id,
     * 시각을 남긴다. owner는 복원 뒤 이 로그를 보고 직접 처리한다.
     */
    @Test
    void 커밋_뒤_쓰기가_실패해도_커밋은_남고_ERROR_로그에_종류와_대상을_남긴다() throws IOException {
        UUID target = UUID.randomUUID();
        Path logs = dir.resolve("logs");
        DeletionLog failing = new DeletionLog(TestDeletionLog.enabledSettings(logs), clock);
        Files.delete(logs);
        Files.createFile(logs);
        List<Integer> completions = new ArrayList<>();

        try (CapturedLogs captured = CapturedLogs.start()) {
            transactionTemplate.executeWithoutResult(status -> {
                failing.record(DeletionKind.WITHDRAWAL_PURGE, target, AT);
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override
                    public void afterCompletion(int completion) {
                        completions.add(completion);
                    }
                });
            });

            assertThat(completions).containsExactly(TransactionSynchronization.STATUS_COMMITTED);
            assertThat(captured.events()).anySatisfy(event -> {
                assertThat(event.getLevel()).isEqualTo(Level.ERROR);
                assertThat(event.getFormattedMessage())
                        .contains("삭제 기록을 쓰지 못했다", "WITHDRAWAL_PURGE", target.toString(), AT.toString());
            });
        }
    }

    /** 날짜 경계: 서울 자정(UTC 15:00)에 새 파일이 된다. 파일의 날짜는 쓴 때의 서울 날짜다. */
    @ParameterizedTest
    @CsvSource({"2026-12-31T14:59:59.999999Z, 2026-12-31", "2026-12-31T15:00:00Z, 2027-01-01",
            "2027-02-28T15:00:00Z, 2027-03-01"})
    void 파일은_쓴_때의_서울_날짜마다_하나다(Instant now, LocalDate day) {
        clock.stopAt(now);

        transactionTemplate.executeWithoutResult(status ->
                deletionLog.record(DeletionKind.TRANSACTION_AUTO_PURGE, UUID.randomUUID(), now));

        assertThat(DeletionLogFiles.list(dir)).containsExactly(DeletionLogFiles.of(dir, day));
    }

    /** 기록에는 탈퇴한 사람의 사용자 id가 있다. 서버의 다른 사용자가 읽지 못하게 한다. */
    @Test
    void 파일은_주인만_읽고_쓴다() throws IOException {
        assumeTrue(FileSystems.getDefault().supportedFileAttributeViews().contains("posix"));

        transactionTemplate.executeWithoutResult(status ->
                deletionLog.record(DeletionKind.TRANSACTION_PURGE, UUID.randomUUID(), AT));

        Path file = DeletionLogFiles.list(dir).getFirst();
        assertThat(PosixFilePermissions.toString(Files.getPosixFilePermissions(file))).isEqualTo("rw-------");
    }

    @Test
    void 꺼져_있으면_커밋해도_쓰지_않고_트랜잭션_밖에서도_예외가_없다() {
        DeletionLog disabled = new DeletionLog(new DeletionLogSettings(new MockEnvironment()), clock);

        transactionTemplate.executeWithoutResult(status ->
                disabled.record(DeletionKind.TRANSACTION_PURGE, UUID.randomUUID(), AT));
        disabled.record(DeletionKind.TRANSACTION_PURGE, UUID.randomUUID(), AT);

        assertThat(TestDeletionLog.lines(dir)).isEmpty();
    }

    /** 테스트 컨텍스트는 운영에서 켠 상태와 같다. 다른 테스트가 보는 정리 작업의 기록도 이 빈이 쓴다. */
    @Test
    void 공용_컨텍스트의_기록기는_켜져_있고_커밋_뒤에_쓴다() {
        UUID target = UUID.randomUUID();

        transactionTemplate.executeWithoutResult(status ->
                sharedLog.record(DeletionKind.TRANSACTION_PURGE, target, AT));

        assertThat(TestDeletionLog.writtenFor(target))
                .containsExactly(new DeletionRecord(DeletionKind.TRANSACTION_PURGE, target, AT));
    }
}
