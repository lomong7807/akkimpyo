package app.accountbook.ledger;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface LedgerRepository extends JpaRepository<Ledger, UUID> {

    /**
     * 장부 행을 FOR UPDATE로 잠그고 id를 준다(없으면 빈 값). 구성원 행을 바꾸는 쓰기(권한 바꾸기 #613)가 쓰며 서로 기다린다.
     * 탈퇴 영구 삭제의 장부 잠금(UserRepository.lockLedgersOf)과도 같은 행이다.
     */
    @Query(value = "select id from ledger where id = :id for update", nativeQuery = true)
    Optional<UUID> lock(@Param("id") UUID id);

    /** 장부 삭제(#506, {@link LedgerPurge})만 쓴다. 지운 행의 수(없으면 0)다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from ledger where id = :id", nativeQuery = true)
    int deleteLedger(UUID id);
}
