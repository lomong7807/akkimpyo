package app.accountbook.user;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface UserRepository extends JpaRepository<User, UUID> {

    boolean existsByEmail(String email);

    Optional<User> findByEmail(String email);

    /** 그 이메일의 사용자가 탈퇴 유예 중인가(#505). 그 이메일의 사용자가 없으면 빈 값이다. 칸이 엔터티에 없어 값으로 본다. */
    @Query(value = "select withdrawal_last_day is not null from users where email = :email", nativeQuery = true)
    Optional<Boolean> findWithdrawalPendingByEmail(@Param("email") String email);

    /**
     * 사용자 행을 FOR NO KEY UPDATE로 잠그고 저장값을 읽는다. 로그인(#505), 비밀번호 바꾸기(#31), 탈퇴 신청(#502)이 쓰며 서로
     * 기다린다. 엔터티가 아니라 값을 받아, 영속성 컨텍스트가 아닌 잠근 뒤의 값이다.
     */
    @Query(value = "select password_hash from users where id = :id for no key update", nativeQuery = true)
    Optional<String> lockPasswordHashForChange(@Param("id") UUID id);

    /**
     * 비밀번호 재설정 요청(#503): 맞춘 이메일의 사용자 행을 FOR NO KEY UPDATE로 잠그고 id를 읽는다. 같은 사용자의 요청끼리
     * 서로 기다린다. 이메일은 UNIQUE라 행은 많아야 하나다.
     */
    @Query(value = "select id from users where email = :email for no key update", nativeQuery = true)
    Optional<UUID> lockIdByEmail(@Param("email") String email);

    @Modifying
    @Query(value = "update users set password_hash = :hash where id = :id", nativeQuery = true)
    void updatePasswordHash(@Param("id") UUID id, @Param("hash") String hash);

    /**
     * 표시 이름 칸만 고친다. 고친 행의 수(없는 사용자면 0)다. 엔터티를 저장하면 모든 칸을 다시 쓰므로, 읽은 뒤에 바뀐 비밀번호 해시를
     * 읽었던 값으로 되돌릴 수 있다. 앞의 변경은 먼저 내보내고, 영속성 컨텍스트를 비워 이어서 읽는 값이 고친 뒤의 값이게 한다.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update User u set u.displayName = :displayName where u.id = :id")
    int updateDisplayName(@Param("id") UUID id, @Param("displayName") String displayName);

    /**
     * 장부의 지금 구성원과 그 장부의 지난 구성원 기록(나감·내보내짐, #612)에 있는 사람의 id와 표시 이름(#696). 문장 하나다.
     * 지금 구성원의 행만 {@code member}가 참이고, 다시 들어온 사람은 두 행(참, 거짓)이다. 구성원은 (ledger_id, user_id) 고유
     * 인덱스의 앞 칸으로, 지난 구성원은 기본 키의 앞 칸으로 찾는다. 이메일은 읽지 않는다. 장부가 없으면 비어 있다.
     */
    @Query(value = """
            select u.id as "id", u.display_name as "displayName", true as "member"
              from ledger_member m join users u on u.id = m.user_id
             where m.ledger_id = :ledgerId
            union all
            select u.id, u.display_name, false
              from ledger_past_member p join users u on u.id = p.user_id
             where p.ledger_id = :ledgerId
            """, nativeQuery = true)
    List<LedgerPersonName> findPersonNamesOf(@Param("ledgerId") UUID ledgerId);

    /**
     * 장부 구성원 목록(#613). {@code actorId}가 그 장부의 구성원일 때만 행이 있다(아니면 빈 목록). 이메일은 {@code actorId}가
     * 소유자일 때만 채운다. 소유자가 맨 위, 나머지는 들어온 순서이고 같은 시각이면 사용자 id 순이다(F-809). 조회 한 번이다.
     */
    @Query("""
            select new app.accountbook.user.LedgerMemberProfile(u.id, u.displayName, m.role,
                   case when me.role = app.accountbook.ledger.LedgerRole.OWNER then u.email else null end, m.createdAt)
              from LedgerMember me join LedgerMember m on m.ledgerId = me.ledgerId join User u on u.id = m.userId
             where me.ledgerId = :ledgerId and me.userId = :actorId
             order by case when m.role = app.accountbook.ledger.LedgerRole.OWNER then 0 else 1 end, m.createdAt, m.userId
            """)
    List<LedgerMemberProfile> findMemberProfiles(@Param("actorId") UUID actorId, @Param("ledgerId") UUID ledgerId);

    /**
     * 소유권 넘기기(#685, #753): 받는 사람의 사용자 행을 FOR NO KEY UPDATE로 잠그고 탈퇴 유예 중인지 읽는다. 없는 사용자면 빈
     * 값이다. 탈퇴 신청·로그인({@link #lockPasswordHashForChange}), 영구 삭제({@link #lockDueWithdrawal}의 FOR UPDATE),
     * 같은 사람에게 넘기는 다른 장부의 넘기기, 그 사람의 장부 만들기({@link #lockForLedgerCreate})와 서로 기다린다. 넘기기가
     * 받는 사람의 소유 장부 수를 잠근 뒤에 세기 위해서다. 구성원 행의 외래 키 확인(FOR KEY SHARE)은 막지 않는다.
     */
    @Query(value = "select withdrawal_last_day is not null from users where id = :id for no key update",
            nativeQuery = true)
    Optional<Boolean> lockWithdrawalPending(@Param("id") UUID id);

    /**
     * 장부 만들기(#664): 사용자 행을 FOR NO KEY UPDATE로 잠그고 id를 준다. 없는 사용자면 빈 값이다. 같은 사용자의 만들기끼리
     * 서로 기다리고, 로그인·비밀번호 바꾸기·탈퇴 신청({@link #lockPasswordHashForChange}), 소유권 넘겨받기
     * ({@link #lockWithdrawalPending}), 영구 삭제({@link #lockDueWithdrawal}의 FOR UPDATE)와도 서로 기다린다.
     * 구성원 행의 외래 키 확인(FOR KEY SHARE)은 막지 않는다.
     */
    @Query(value = "select id from users where id = :id for no key update", nativeQuery = true)
    Optional<UUID> lockForLedgerCreate(@Param("id") UUID id);

    /**
     * 나가기·내보내기(#751)와 장부 삭제(#614): 나가거나 내보내지는 사람, 또는 삭제하는 장부의 구성원의 사용자 행을 FOR KEY
     * SHARE로 잠그고 id를 준다. 없는 사용자면 빈 값이다. 지난 구성원 기록이나 F-831 장부의 구성원 행의 외래 키 확인과
     * 같은 잠금을 장부 행보다 먼저 잡는 것이다. 영구 삭제({@link #lockDueWithdrawal}의 FOR UPDATE)와만 서로 기다리고,
     * 로그인·탈퇴 신청·장부 만들기·소유권 넘겨받기(FOR NO KEY UPDATE)는 막지 않는다.
     */
    @Query(value = "select id from users where id = :id for key share", nativeQuery = true)
    Optional<UUID> lockForMemberExit(@Param("id") UUID id);

    /** 있고 탈퇴 유예 중이 아닌 사용자인가(#502). 칸이 엔터티에 없어 값으로 본다. */
    @Query(value = "select exists (select 1 from users where id = :id and withdrawal_last_day is null)",
            nativeQuery = true)
    boolean isActive(@Param("id") UUID id);

    /** 탈퇴를 접수한다(#502). 고친 행의 수다. 없는 사용자이거나 이미 유예 중이면 0이고 아무것도 바꾸지 않는다. */
    @Modifying
    @Query(value = """
            update users set withdrawal_requested_at = :requestedAt, withdrawal_last_day = :lastDay
             where id = :id and withdrawal_last_day is null
            """, nativeQuery = true)
    int requestWithdrawal(@Param("id") UUID id, @Param("requestedAt") Instant requestedAt,
                          @Param("lastDay") LocalDate lastDay);

    /**
     * 탈퇴를 취소한다(#505). 고친 행의 수다. 유예 중이 아니거나 없는 사용자면 0이고 아무것도 바꾸지 않는다. 사용자 행을 잠근
     * 트랜잭션에서 불러, 잠근 뒤의 값으로 유예 여부를 본다.
     */
    @Modifying
    @Query(value = """
            update users set withdrawal_requested_at = null, withdrawal_last_day = null
             where id = :id and withdrawal_last_day is not null
            """, nativeQuery = true)
    int cancelWithdrawal(@Param("id") UUID id);

    /**
     * 사용자가 속한 살아 있는 장부마다 그 역할과 구성원 수(그 사용자 포함). 그 장부에 들어간 순서다(내 장부 목록과 같다).
     * 삭제된 장부(#614)는 탈퇴를 막지 않으므로 빠진다(ADR 009 결정 4).
     */
    @Query("""
            select new app.accountbook.user.WithdrawalLedger(l.id, l.name, m.role, count(o))
              from LedgerMember m join Ledger l on l.id = m.ledgerId join LedgerMember o on o.ledgerId = m.ledgerId
             where m.userId = :userId and l.deletedAt is null
             group by l.id, l.name, m.role, m.createdAt
             order by m.createdAt, l.id
            """)
    List<WithdrawalLedger> findLedgersForWithdrawal(@Param("userId") UUID userId);

    /** 탈퇴 영구 삭제(#614): 사용자가 소유한 삭제된 장부의 id. 탈퇴가 확정되면 30일을 기다리지 않고 같이 지운다. */
    @Query("""
            select l.id
              from LedgerMember m join Ledger l on l.id = m.ledgerId
             where m.userId = :userId and m.role = app.accountbook.ledger.LedgerRole.OWNER and l.deletedAt is not null
            """)
    List<UUID> findOwnedDeletedLedgerIds(@Param("userId") UUID userId);

    /** 탈퇴 영구 삭제(#506)의 대상. 마지막 취소 가능일이 {@code today}보다 앞인 사용자를 오래된 순으로 읽는다. */
    @Query(value = "select id from users where withdrawal_last_day < :today order by withdrawal_last_day, id",
            nativeQuery = true)
    List<UUID> findWithdrawalsDue(@Param("today") LocalDate today);

    /**
     * 탈퇴 영구 삭제(#506): 사용자 행을 FOR UPDATE로 잠그고, 아직 유예 중이고 마지막 취소 가능일이 {@code today}보다 앞일 때만
     * id를 준다. 유예 중이 아니면 마지막 취소 가능일이 null이라(ck_users_withdrawal_pair) 비교가 참이 아니다. 다른 트랜잭션이
     * 잠근 행이면 그 커밋을 기다린 뒤 바뀐 행으로 조건을 다시 보므로, 그사이 취소(#505)됐거나 마지막 취소 가능일이 오늘 이후로
     * 바뀌었으면 빈 값이다.
     */
    @Query(value = "select id from users where id = :id and withdrawal_last_day < :today for update",
            nativeQuery = true)
    Optional<UUID> lockDueWithdrawal(@Param("id") UUID id, @Param("today") LocalDate today);

    /** 탈퇴 영구 삭제(#506): 사용자가 속한 장부 행을 id 순으로 FOR UPDATE로 잠그고 그 id를 준다. 구성원 수를 세기 전에 부른다. */
    @Query(value = """
            select l.id from ledger l join ledger_member m on m.ledger_id = l.id
             where m.user_id = :userId
             order by l.id
               for update of l
            """, nativeQuery = true)
    List<UUID> lockLedgersOf(@Param("userId") UUID userId);

    /** 탈퇴 영구 삭제(#506): 유예 중인 사용자 행을 지운다. 지운 행의 수다. */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from users where id = :id and withdrawal_last_day is not null", nativeQuery = true)
    int deleteWithdrawn(@Param("id") UUID id);

    /** {@link #findPersonNamesOf}의 한 행. {@code member}는 지금 구성원이면 참이다. */
    interface LedgerPersonName {

        UUID getId();

        String getDisplayName();

        Boolean getMember();
    }
}
