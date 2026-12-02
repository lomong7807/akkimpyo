package app.accountbook.user;

import app.accountbook.ledger.LedgerInviteRepository;
import app.accountbook.ledger.LedgerMemberRepository;
import app.accountbook.ledger.LedgerPurge;
import app.accountbook.ledger.WithdrawnMemberTraces;
import app.accountbook.ledger.WithdrawnMembers;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * 탈퇴 유예가 끝난 계정의 영구 삭제(#506, F-020, P-110)에서 user가 맡는 부분. 예약 작업(auth의 WithdrawalPurge)이 계정마다
 * 트랜잭션 하나를 열고 {@link #lockDue}, {@link #deleteLedgers}, {@link #leaveSharedLedgers}(#109), refresh·재설정 토큰 행
 * 삭제, {@link #delete}(동의 기록, 지난 구성원 기록, 만든 초대와 사용자 행) 순으로 부른다.
 * 트랜잭션을 열지 않고 부른 쪽의 트랜잭션에 참여한다.
 */
@Component
public class WithdrawnUsers {

    private static final Logger log = LoggerFactory.getLogger(WithdrawnUsers.class);

    private final UserRepository userRepository;
    private final LedgerPurge ledgerPurge;
    private final UserConsents consents;
    private final WithdrawnMembers withdrawnMembers;
    private final LedgerMemberRepository memberRepository;
    private final LedgerInviteRepository inviteRepository;

    WithdrawnUsers(UserRepository userRepository, LedgerPurge ledgerPurge, UserConsents consents,
                   WithdrawnMembers withdrawnMembers, LedgerMemberRepository memberRepository,
                   LedgerInviteRepository inviteRepository) {
        this.userRepository = userRepository;
        this.ledgerPurge = ledgerPurge;
        this.consents = consents;
        this.withdrawnMembers = withdrawnMembers;
        this.memberRepository = memberRepository;
        this.inviteRepository = inviteRepository;
    }

    public boolean exists(UUID userId) {
        return userRepository.existsById(userId);
    }

    /** 삭제 기록의 다시 적용(#140): 탈퇴 접수와 같은 문장으로 유예를 기록의 접수 시각부터 센다(dba). 이미 유예 중이면 거짓이다. */
    public boolean replayRequest(UUID userId, Instant requestedAt) {
        return userRepository.requestWithdrawal(userId, requestedAt, UserService.lastDayOf(requestedAt)) == 1;
    }

    /** 삭제 기록의 다시 적용(#140): 로그인의 탈퇴 취소와 같은 문장이다. 유예 중이 아니면 거짓이다. */
    public boolean replayCancel(UUID userId) {
        return userRepository.cancelWithdrawal(userId) == 1;
    }

    /** 마지막 취소 가능일이 {@code today}(서울 날짜)보다 앞인 사용자. 마지막 날 당일은 아직 대상이 아니다. 오래된 순이다. */
    public List<UUID> due(LocalDate today) {
        return userRepository.findWithdrawalsDue(today);
    }

    /**
     * 사용자 행을 FOR UPDATE로 잠그고 아직 유예 중인지와 마지막 취소 가능일이 {@code today}보다 앞인지를 다시 본다. 마지막 취소
     * 가능일이 지났어도 영구 삭제 전 로그인(#505)은 탈퇴를 취소하므로, 그사이 취소가 커밋됐거나 마지막 취소 가능일이 오늘 이후로
     * 바뀌었거나 사용자가 없으면 빈 값이다.
     * 잠근 뒤에는 로그인·취소·비밀번호 바꾸기와 그 사용자를 가리키는 새 행이 이 트랜잭션이 끝날 때까지 기다린다. 이어서 속한 장부
     * 행을 id 순으로 잠그고, 다른 구성원이 있는 장부의 소유자이면(탈퇴 요청 뒤 소유권을 받은 경우, F-018) 지우지 않고 사용자
     * id만 WARN으로 남긴 뒤 빈 값을 준다. 구성원으로만 속한 공유 장부는 {@link #leaveSharedLedgers}가 나간다(#109).
     */
    public Optional<DueWithdrawal> lockDue(UUID userId, LocalDate today) {
        if (userRepository.lockDueWithdrawal(userId, today).isEmpty()) {
            return Optional.empty();
        }
        List<UUID> ledgerIds = userRepository.lockLedgersOf(userId);
        List<WithdrawalLedger> ledgers = userRepository.findLedgersForWithdrawal(userId);
        if (ledgers.stream().anyMatch(WithdrawalLedger::blocks)) {
            log.warn("탈퇴 영구 삭제 건너뜀: 사용자 {}, 다른 구성원이 있는 장부의 소유자임", userId);
            return Optional.empty();
        }
        Set<UUID> solo = ledgers.stream().filter(WithdrawalLedger::solo).map(WithdrawalLedger::id)
                .collect(Collectors.toSet());
        return Optional.of(new DueWithdrawal(userId,
                ledgerIds.stream().filter(solo::contains).toList(),
                ledgerIds.stream().filter(id -> !solo.contains(id)).toList()));
    }

    /** 잠그고 확인한 혼자 쓰던 장부를 그 안의 모든 행과 함께 지운다. */
    public void deleteLedgers(DueWithdrawal due) {
        due.ledgerIds().forEach(ledgerPurge::purge);
    }

    /**
     * 공유 장부에 남는 거래와 변경 이력에서 그 사용자를 가리키는 값을 비우고 남은 구성원 행을 지운다(#109, F-020 (2), ADR 007
     * 결정 5). 이미 나갔거나 내보내진 장부의 값도 함께 비워진다({@link WithdrawnMemberTraces#clear}). 공유 장부의 version은
     * 올리지 않고 이력을 더하지 않는다. 로그에는 사용자 id, 지금 속한 공유 장부 id, 비운 행의 수만 남긴다.
     * {@link #deleteLedgers} 뒤, {@link #delete} 전에 부른다.
     */
    public void leaveSharedLedgers(DueWithdrawal due) {
        WithdrawnMemberTraces.Cleared cleared = withdrawnMembers.remove(due.userId());
        log.info("탈퇴 정리: 사용자 {}, 공유 장부 {}, 거래 만든 사람 {}건, 결제한 사람 {}건, 이력 누가·기기 {}건, 이력 전후 값 {}건",
                due.userId(), due.sharedLedgerIds(), cleared.createdBy(), cleared.paidBy(), cleared.logActors(),
                cleared.logValues());
    }

    /**
     * 사용자의 동의 기록(#504), 다른 장부에 남은 그 사람의 지난 구성원 기록(#612, 계약 6절 2번)과 그 사람이 만든 초대(#616,
     * 소유권을 넘긴 장부에 끝난 채 남은 것)를 지우고 사용자 행을 지운다. 처리방침상 동의 기록은 탈퇴 때 지운다. 그 사용자를
     * 가리키는 다른 행(장부 구성원, refresh 계열, 재설정 토큰)을 먼저 지운 뒤에 부른다. 지난 구성원 기록은
     * {@link #leaveSharedLedgers}가 값을 비운 뒤에 지운다(ADR 007 결정 5).
     */
    public void delete(DueWithdrawal due) {
        consents.deleteOf(due.userId());
        memberRepository.deletePastOfUser(due.userId());
        inviteRepository.deleteCreatedBy(due.userId());
        if (userRepository.deleteWithdrawn(due.userId()) != 1) {
            throw new IllegalStateException("withdrawn user not found: " + due.userId());
        }
    }
}
