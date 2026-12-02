package app.accountbook.ledger;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

/** 장부 초대(#616). 토큰과 코드는 바인드 값으로만 넘긴다. */
public interface LedgerInviteRepository extends JpaRepository<LedgerInvite, UUID> {

    /** 경로의 장부 안에서만 찾는다(ADR 009 결정 2). 다른 장부의 초대는 없는 것과 같다. */
    Optional<LedgerInvite> findByIdAndLedgerId(UUID id, UUID ledgerId);

    /** 만들 때 코드가 겹치는지 본다. 끝난 초대의 코드도 겹침이다(고유는 전체 행). */
    boolean existsByCode(String code);

    /**
     * 그 장부의 쓸 수 있는 초대(끝나지 않음, 멈추지 않음, {@code now}가 만료 시각보다 앞). 만료가 가까운 순이고 같으면 id 순이다.
     * {@code ix_ledger_invite_ledger}로 그 장부의 행만 읽는다.
     */
    @Query("""
            select i from LedgerInvite i
             where i.ledgerId = :ledgerId and i.endedAt is null and i.suspendedAt is null and i.expiresAt > :now
             order by i.expiresAt, i.id
            """)
    List<LedgerInvite> findUsable(UUID ledgerId, Instant now);

    /**
     * 그 장부의 끝나지 않은 초대를 모두 {@code reason}으로 끝내고 끝낸 행의 수를 준다(소유권 이전 S6, 장부 삭제 S5). 만료됐거나
     * 멈춘 초대도 끝낸다(멈춤이 풀려도 다시 쓰이지 않게). 이미 끝난 초대의 이유는 그대로다.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = """
            update ledger_invite set ended_at = :now, end_reason = :reason
             where ledger_id = :ledgerId and ended_at is null
            """, nativeQuery = true)
    int endOpen(UUID ledgerId, String reason, Instant now);

    /** 장부 삭제(#506, {@link LedgerPurge})만 쓴다. 그 장부의 초대를 끝난 것까지 지우고 지운 행의 수를 준다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from ledger_invite where ledger_id = :ledgerId", nativeQuery = true)
    int deleteAllOfLedger(UUID ledgerId);

    /** 탈퇴 확정(#506의 흐름, user의 WithdrawnUsers)만 쓴다. 그 사람이 만든 초대를 지우고 지운 행의 수를 준다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from ledger_invite where created_by = :userId", nativeQuery = true)
    int deleteCreatedBy(UUID userId);
}
