package app.accountbook.auth;

import app.accountbook.common.deletionlog.DeletionKind;
import app.accountbook.common.deletionlog.DeletionLog;
import app.accountbook.user.DueWithdrawal;
import app.accountbook.user.UserService;
import app.accountbook.user.WithdrawnUsers;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 탈퇴 유예(30일)가 끝난 계정을 매일 한 번 영구 삭제한다(#506, F-020, P-110). 대상은 마지막 취소 가능일이 오늘(Asia/Seoul
 * 날짜)보다 앞인 계정이다. 마지막 날 당일은 아직 취소할 수 있어 두고 다음 날 0시 뒤 첫 실행에서 지운다.
 *
 * <p>계정마다 트랜잭션 하나다. 사용자 행을 잠그고 아직 유예가 지난 상태인지 다시 본 뒤(그사이 취소가 이겼으면 건너뛴다), 혼자
 * 쓰던 장부를 그 안의 모든 행과 함께 지우고, refresh 토큰과 계열, 비밀번호 재설정 토큰, 약관 동의 기록, 다른 장부에 남은
 * 지난 구성원 기록(#612), 마지막으로 사용자 행을 지운다. FK cascade에 기대지 않는다. 재설정 요청은 사용자 행을 FOR NO KEY UPDATE로 잠그므로 지우는 사이에 새 토큰이 생기지 않는다.
 * 다른 구성원이 있는 장부에 속한 계정은 공유 장부 처리(#109) 전까지 건너뛴다. 한 계정이 실패하면 그 계정만 되돌리고 다음
 * 계정을 처리하며, 다음 날 다시 본다. 지운 계정은 커밋 뒤 삭제 기록에 사용자 id와 시각만 쓴다(#140).
 *
 * <p>지운 계정마다 보안 감사 기록({@link SecurityAudit})에 한 줄을 남긴다(#599, P-118). 이메일은 사용자 행을 지우기 전에 같은
 * 트랜잭션에서 읽고, 기록은 그 트랜잭션이 커밋된 뒤에 따로 넣는다. 그래서 되돌아간 계정은 남지 않는다. 커밋과 기록 사이에
 * 서버가 멈추면 그 줄은 잃는다.
 *
 * <p>로그에는 처리 건수, 건너뛴 건수, 실패한 사용자 id만 남긴다. 이메일, 이름, 토큰 값은 남기지 않는다. 실패해도 예외를
 * 스케줄러로 내지 않는다.
 *
 * <p>공개 메서드가 없다. 스케줄러만 부른다(ServiceMethodInventoryTest).
 */
@Component
final class WithdrawalPurge {

    /**
     * 매일 05:00. 휴지통 자동 삭제(04:00), refresh token 정리(04:30), 비밀번호 재설정 토큰 정리(04:45)와 겹치지 않게 둔다.
     * 설정 {@code accountbook.withdrawal-purge.cron}으로 바꾸고 {@code -}로 끈다(테스트).
     */
    static final String CRON = "0 0 5 * * *";
    static final String ZONE = "Asia/Seoul";

    private static final Logger log = LoggerFactory.getLogger(WithdrawalPurge.class);

    private final WithdrawnUsers withdrawnUsers;
    private final UserService userService;
    private final SecurityAudit audit;
    private final JdbcClient jdbc;
    private final TransactionTemplate transactionTemplate;
    private final Clock clock;
    private final DeletionLog deletionLog;

    WithdrawalPurge(WithdrawnUsers withdrawnUsers, UserService userService, SecurityAudit audit, JdbcClient jdbc,
                    TransactionTemplate transactionTemplate, Clock clock, DeletionLog deletionLog) {
        this.withdrawnUsers = withdrawnUsers;
        this.userService = userService;
        this.audit = audit;
        this.jdbc = jdbc;
        this.transactionTemplate = transactionTemplate;
        this.clock = clock;
        this.deletionLog = deletionLog;
    }

    @Scheduled(cron = "${accountbook.withdrawal-purge.cron:" + CRON + "}", zone = ZONE)
    void run() {
        try {
            Result result = purgeDue();
            log.info("withdrawal purge: {} purged, {} skipped, failed users {}", result.purged(), result.skipped(),
                    result.failed());
        } catch (RuntimeException e) {
            log.error("withdrawal purge failed", e);
        }
    }

    /** 오늘(서울 날짜) 대상인 계정을 하나씩 각자의 트랜잭션에서 지운다. */
    Result purgeDue() {
        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneId.of(ZONE));
        int purged = 0;
        int skipped = 0;
        List<UUID> failed = new ArrayList<>();
        for (UUID userId : withdrawnUsers.due(today)) {
            try {
                Optional<String> purgedEmail = Objects.requireNonNull(
                        transactionTemplate.execute(status -> purge(userId, today)));
                if (purgedEmail.isPresent()) {
                    purged++;
                    audit.withdrawalPurged(purgedEmail.get());
                } else {
                    skipped++;
                }
            } catch (RuntimeException e) {
                failed.add(userId);
                log.error("withdrawal purge failed: user {}", userId, e);
            }
        }
        return new Result(purged, skipped, List.copyOf(failed));
    }

    /**
     * 지웠으면 지운 계정의 이메일(감사 기록에 쓴다), 그사이 취소됐거나 공유 장부에 속해 건너뛰었으면 빈 값이다. 이메일은 잠근
     * 사용자 행에서 지우기 전에 읽는다.
     */
    Optional<String> purge(UUID userId, LocalDate today) {
        Optional<DueWithdrawal> locked = withdrawnUsers.lockDue(userId, today);
        if (locked.isEmpty()) {
            return Optional.empty();
        }
        DueWithdrawal due = locked.get();
        String email = userService.profile(due.userId()).email();
        withdrawnUsers.deleteLedgers(due);
        jdbc.sql("""
                        delete from refresh_token
                         where family_id in (select id from refresh_token_family where user_id = :userId)
                        """)
                .param("userId", due.userId()).update();
        jdbc.sql("delete from refresh_token_family where user_id = :userId").param("userId", due.userId()).update();
        jdbc.sql("delete from password_reset_token where user_id = :userId").param("userId", due.userId()).update();
        // 초대 추측의 계정별 실패 횟수(#617). users를 참조하므로 사용자 행보다 먼저 지운다.
        jdbc.sql("delete from invite_guess_account where user_id = :userId").param("userId", due.userId()).update();
        withdrawnUsers.delete(due);
        deletionLog.record(DeletionKind.WITHDRAWAL_PURGE, due.userId(),
                clock.instant().truncatedTo(ChronoUnit.MICROS));
        return Optional.of(email);
    }

    /** 지운 계정 수, 건너뛴 계정 수, 실패한 사용자 id. */
    record Result(int purged, int skipped, List<UUID> failed) {
    }
}
