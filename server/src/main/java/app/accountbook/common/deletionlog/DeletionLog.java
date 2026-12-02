package app.accountbook.common.deletionlog;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * 삭제 기록(ADR 008 결정 8, #140). 정리 작업과 탈퇴 신청·취소가 일어나면 종류, 대상 id, 시각을 서버 디스크의 추가 전용 파일에
 * 서명한 한 줄로 쓴다. 내용 값과 그 일을 한 사람의 id는 쓰지 않는다. 파일은 서울 날짜마다 하나다({@link DeletionLogFiles}).
 *
 * <p>DB 커밋 뒤에 쓴다(dba). 그래서 한쪽만 성공한 경우는 이렇다.
 * <ul>
 *   <li>DB가 되돌려지면 쓰지 않는다. 실패한 삭제의 기록이 남아 다시 적용할 때 멀쩡한 데이터를 지우는 일이 없다.
 *   <li>커밋한 뒤 파일 쓰기가 실패하면(디스크가 가득 참, 권한) 요청은 성공으로 끝난다. 이미 지운 것을 되돌릴 수 없기 때문이다.
 *       대신 ERROR 로그에 종류, 대상 id, 시각을 남긴다. 그 기록은 다시 적용되지 않으므로 복원 뒤 owner가 이 로그를 보고 직접
 *       다시 지운다.
 *   <li>커밋과 쓰기 사이에 서버가 죽으면 그 기록이 빠진다(받아들인 위험, dba 메모).
 * </ul>
 *
 * <p>꺼져 있으면({@link DeletionLogSettings}) 아무것도 하지 않는다.
 */
@Component
public class DeletionLog {

    private static final Logger log = LoggerFactory.getLogger(DeletionLog.class);
    private static final Set<StandardOpenOption> APPEND = Set.of(StandardOpenOption.CREATE, StandardOpenOption.WRITE,
            StandardOpenOption.APPEND);

    private final DeletionLogSettings settings;
    private final Clock clock;
    /** 한 서버 안에서 줄이 섞이지 않게 쓰기를 한 줄씩 한다. */
    private final Object writeLock = new Object();
    /** 다시 적용하는 동안({@link DeletionLogReplay}) 참이다. 다시 적용한 일을 새 줄로 또 쓰지 않는다. */
    volatile boolean paused;

    DeletionLog(DeletionLogSettings settings, Clock clock) {
        this.settings = settings;
        this.clock = clock;
    }

    /**
     * 지금 트랜잭션이 커밋되면 기록 한 줄을 쓴다. 되돌려지면 쓰지 않는다. 지운(또는 신청·취소한) 같은 트랜잭션 안에서 부르고,
     * 트랜잭션 밖에서 부르면 {@link IllegalStateException}이다. 쓰기의 실패는 부른 쪽에 알리지 않는다(위 설명).
     *
     * @param at 그 일이 DB에 적힌 시각. 탈퇴 신청이면 접수 시각
     */
    public void record(DeletionKind kind, UUID targetId, Instant at) {
        DeletionRecord record = new DeletionRecord(kind, targetId, at);
        if (!settings.enabled() || paused) {
            return;
        }
        if (!TransactionSynchronizationManager.isActualTransactionActive()
                || !TransactionSynchronizationManager.isSynchronizationActive()) {
            throw new IllegalStateException("삭제 기록은 지우는 트랜잭션 안에서 부른다");
        }
        TransactionSynchronizationManager.registerSynchronization(new AfterCommit(record));
    }

    /** 오늘(서울 날짜) 파일 끝에 한 줄을 더하고 디스크에 내린다. 실패하면 ERROR 로그만 남긴다. */
    void append(DeletionRecord record) {
        try {
            byte[] bytes = (settings.line().format(record) + "\n").getBytes(StandardCharsets.UTF_8);
            synchronized (writeLock) {
                Path file = DeletionLogFiles.of(settings.dir(), LocalDate.ofInstant(clock.instant(),
                        DeletionLogFiles.ZONE));
                try (FileChannel channel = FileChannel.open(file, APPEND,
                        DeletionLogSettings.ownerOnly("rw-------"))) {
                    ByteBuffer buffer = ByteBuffer.wrap(bytes);
                    while (buffer.hasRemaining()) {
                        channel.write(buffer);
                    }
                    channel.force(false);
                }
            }
        } catch (IOException | RuntimeException e) {
            log.error("삭제 기록을 쓰지 못했다: {} {} {}. DB에서는 이미 반영됐다. 복원하면 이 대상은 다시 적용되지 않으니 "
                    + "owner가 직접 처리한다", record.kind(), record.targetId(), record.at(), e);
        }
    }

    /** 커밋 뒤에만 쓴다. 되돌려진 트랜잭션에서는 불리지 않는다. */
    final class AfterCommit implements TransactionSynchronization {

        private final DeletionRecord record;

        AfterCommit(DeletionRecord record) {
            this.record = record;
        }

        DeletionRecord record() {
            return record;
        }

        @Override
        public void afterCommit() {
            append(record);
        }
    }
}
