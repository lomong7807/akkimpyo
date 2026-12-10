package app.accountbook.transaction;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;

/**
 * 거래 완전 삭제(F-231), 30일 자동 삭제(#9), 탈퇴 영구 삭제의 장부 삭제(#506)와 탈퇴 정리(#109)만 쓰는 저장소. 이력 행을
 * 지우거나 고치는 앱 경로는 여기뿐이다(ADR 007 결정 2, 5).
 * 일반 경로의 {@link ChangeLogRepository}는 더하고 읽기만 한다. 라인은 거래를 지우면 FK(ON DELETE CASCADE)로 같이 지워진다.
 */
interface TransactionPurgeRepository extends Repository<ChangeLog, UUID> {

    /** 휴지통에 있고 version이 맞는 거래 하나를 지운다. 그사이 바뀌었거나 이미 지워졌으면 0이다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from transaction where id = :id and version = :version and deleted_at is not null",
            nativeQuery = true)
    int deleteTrashed(UUID id, long version);

    /**
     * 휴지통에 넣은 시각이 {@code cutoff} 이전(같은 시각 포함)인 거래를 오래된 순으로 {@code limit}건 잠근다.
     * 다른 트랜잭션이 잠근 거래(완전 삭제, 복원 중)는 건너뛰고 다음 실행이 다시 본다.
     */
    @Query(value = """
            select id, ledger_id as "ledgerId", version from transaction
             where deleted_at <= :cutoff
             order by deleted_at, id
             limit :limit
               for update skip locked
            """, nativeQuery = true)
    List<Expired> lockExpired(Instant cutoff, int limit);

    /** 삭제 기록의 다시 적용(#140)만 쓴다. 휴지통에 있든 없든 거래 하나를 잠근다. 없으면 빈 값이다. */
    @Query(value = "select id, ledger_id as \"ledgerId\", version from transaction where id = :id for update",
            nativeQuery = true)
    Optional<Expired> lock(UUID id);

    @Modifying(flushAutomatically = true)
    @Query(value = "delete from change_log where transaction_id in (:transactionIds)", nativeQuery = true)
    int deleteLogs(Collection<UUID> transactionIds);

    @Modifying(flushAutomatically = true)
    @Query(value = "delete from transaction where id in (:ids)", nativeQuery = true)
    int deleteTransactions(Collection<UUID> ids);

    /** 장부 삭제(#506)만 쓴다. 장부 한 개의 이력을 모두 지운다(휴지통에서 지운 거래의 기록 행 포함). 지운 행의 수다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from change_log where ledger_id = :ledgerId", nativeQuery = true)
    int deleteLogsOfLedger(UUID ledgerId);

    /** 장부 삭제(#506)만 쓴다. 장부 한 개의 거래를 모두 지운다. 라인은 FK cascade로 같이 지워진다. 지운 행의 수다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from transaction where ledger_id = :ledgerId", nativeQuery = true)
    int deleteTransactionsOfLedger(UUID ledgerId);

    /**
     * 탈퇴 정리(#109)만 쓴다. 그 사용자가 만든 거래의 만든 사람을 비운다. 사람을 가리키는 값만 비우므로 version과 updated_at은
     * 그대로 두고 이력을 더하지 않는다(ADR 006 결정 3, ADR 007 결정 5). 비운 행의 수다.
     */
    @Modifying(flushAutomatically = true)
    @Query(value = "update transaction set created_by = null where created_by = :userId", nativeQuery = true)
    int clearCreatedBy(UUID userId);

    /** 탈퇴 정리(#109)만 쓴다. 결제한 사람이 그 사용자인 거래의 결제한 사람을 비운다. {@link #clearCreatedBy}와 같다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "update transaction set paid_by = null where paid_by = :userId", nativeQuery = true)
    int clearPaidBy(UUID userId);

    /**
     * 탈퇴 정리(#109)만 쓴다. 그 사용자가 남긴 이력 행의 누가와 기기 값을 한 문장에서 비운다. 그 행을 누가로 찾으므로 누가를 먼저
     * 비우면 기기 값을 비울 행을 찾을 수 없다(ADR 007 결정 5). 비운 행의 수다.
     */
    @Modifying(flushAutomatically = true)
    @Query(value = "update change_log set actor_id = null, device_id = null where actor_id = :userId",
            nativeQuery = true)
    int clearLogActor(UUID userId);

    /**
     * 탈퇴 정리(#109)만 쓴다. 전후 값의 {@code createdBy}, {@code paidBy} 가운데 그 사용자인 것만 JSON {@code null}로 바꾼다.
     * 필드는 빼지 않는다(ADR 007 결정 4). 다른 필드와 다른 사람의 값, 형식 버전은 그대로다. 전후 값이 없는 행(만들기의 전 값, 완전
     * 삭제 기록)은 NULL 그대로다. 사용자 id는 JSON에 적힌 글자(소문자 UUID)로 비교한다. 바꾼 행의 수다.
     */
    @Modifying(flushAutomatically = true)
    @Query(value = """
            update change_log
               set before_value = before_value
                       || case when before_value ->> 'createdBy' = :userId
                               then jsonb_build_object('createdBy', cast(null as text)) else jsonb_build_object() end
                       || case when before_value ->> 'paidBy' = :userId
                               then jsonb_build_object('paidBy', cast(null as text)) else jsonb_build_object() end,
                   after_value = after_value
                       || case when after_value ->> 'createdBy' = :userId
                               then jsonb_build_object('createdBy', cast(null as text)) else jsonb_build_object() end
                       || case when after_value ->> 'paidBy' = :userId
                               then jsonb_build_object('paidBy', cast(null as text)) else jsonb_build_object() end
             where before_value ->> 'createdBy' = :userId or before_value ->> 'paidBy' = :userId
                or after_value ->> 'createdBy' = :userId or after_value ->> 'paidBy' = :userId
            """, nativeQuery = true)
    int clearLogValues(String userId);

    /** 지울 거래. 기록 행에는 거래 id, 장부 id, 거래 version + 1만 쓴다. */
    interface Expired {

        UUID getId();

        UUID getLedgerId();

        long getVersion();
    }
}
