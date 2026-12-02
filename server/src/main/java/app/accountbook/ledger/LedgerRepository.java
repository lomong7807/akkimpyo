package app.accountbook.ledger;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface LedgerRepository extends JpaRepository<Ledger, UUID> {

    /**
     * 구성원을 바꾸는 동작(권한 바꾸기 #613, ADR 009 결정 6)이 장부 행을 {@code FOR UPDATE}로 커밋까지 잠그고 id를 준다
     * (없으면 빈 값). 같은 잠금끼리, 이벤트 쓰기의 {@link #lockById}, 탈퇴 영구 삭제의 장부 잠금(UserRepository.lockLedgersOf)과
     * 서로 기다린다. 거래·계좌 저장의 외래 키 확인({@code FOR KEY SHARE})도 이 트랜잭션이 끝날 때까지 기다린다.
     */
    @Query(value = "select id from ledger where id = :id for update", nativeQuery = true)
    Optional<UUID> lockForMemberChange(@Param("id") UUID id);

    /**
     * 초대 참여(#617)가 장부 행을 {@link #lockForMemberChange}와 같은 FOR UPDATE로 잠근다. 장부 경로 밖에서 장부를 고르므로
     * 삭제된 장부는 고르지 않는다({@code deleted_at IS NULL}, #614와 맞춤). 장부가 없거나 삭제됐으면 비어 있다.
     */
    @Query(value = "select id from ledger where id = :id and deleted_at is null for update", nativeQuery = true)
    Optional<UUID> lockLiveForMemberChange(@Param("id") UUID id);

    /** 초대 보기(#617)가 장부 이름을 읽는다. 장부 경로 밖이라 삭제된 장부는 고르지 않는다(#614와 맞춤). */
    @Query("select l.name from Ledger l where l.id = :id and l.deletedAt is null")
    Optional<String> findLiveName(@Param("id") UUID id);

    /**
     * 삭제한 시각이 {@code cutoff} 이전(같은 시각 포함)인 장부의 id(#614, {@link LedgerAutoPurge}). 오래된 것부터이고
     * 부분 인덱스 {@code ix_ledger_deleted_at}을 쓴다. 잠그지 않으므로 지우기 전에 잠그고 다시 본다.
     */
    @Query("select l.id from Ledger l where l.deletedAt <= :cutoff order by l.deletedAt, l.id")
    List<UUID> findPurgeDue(Instant cutoff);

    /** 장부를 삭제한 시각. 살아 있거나 장부가 없으면 null이다({@link LedgerAutoPurge}가 잠근 뒤 다시 본다). */
    @Query("select l.deletedAt from Ledger l where l.id = :id")
    @Nullable Instant findDeletedAt(UUID id);

    /** 장부 삭제(#506, {@link LedgerPurge})만 쓴다. 지운 행의 수(없으면 0)다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from ledger where id = :id", nativeQuery = true)
    int deleteLedger(UUID id);

    /**
     * 장부 행을 커밋까지 잠그고 읽는다(이벤트 쓰기, ADR 010 결정 1). 같은 장부에 이 잠금을 거는 다른 트랜잭션은 기다린다.
     * {@code FOR NO KEY UPDATE}라서 거래·계좌 저장의 FK 확인({@code FOR KEY SHARE})은 막지 않고, 장부 행을 지우거나
     * {@code FOR UPDATE}로 잠그는 쪽과는 서로 기다린다. 장부가 없으면 비어 있다.
     */
    @Query(value = "select * from ledger where id = :id for no key update", nativeQuery = true)
    Optional<Ledger> lockById(UUID id);
}
