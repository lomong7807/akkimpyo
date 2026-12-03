package app.accountbook.ledger;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.account.AccountType;
import app.accountbook.common.deletionlog.DeletionKind;
import app.accountbook.common.deletionlog.DeletionRecord;
import app.accountbook.common.deletionlog.TestDeletionLog;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.user.User;
import jakarta.persistence.EntityManager;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 삭제된 장부의 30일 영구 삭제(#614, ADR 009 결정 4, F-807). 대상은 {@code deletedAt + 30일}이 된 장부이고 시각으로
 * 비교한다(장부 시간대를 쓰지 않는다). 삭제한 시각은 다른 테스트가 커밋한 삭제된 장부(실행하는 날)와 겹치지 않게 2021년
 * 근처로 둔다.
 */
@IntegrationTest
class LedgerAutoPurgeTest {

    static final LocalDate DAY = LocalDate.of(2026, 11, 18);
    static final Duration MICRO = Duration.of(1, ChronoUnit.MICROS);
    static final Instant DELETED = Instant.parse("2021-01-10T03:00:00Z");

    @Autowired LedgerAutoPurge autoPurge;
    @Autowired LedgerService ledgerService;
    @Autowired LedgerInviteService inviteService;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;
    @Autowired EntityManager entityManager;

    User owner;
    User member;
    UUID personal;
    UUID trip;

    @BeforeEach
    void setUp() {
        owner = fixtures.user("owner@example.com");
        member = fixtures.user("member@example.com");
        personal = fixtures.personalLedgerId(owner);
        trip = ledgerService.create(owner.getId(), "여행").id();
        fixtures.addMember(trip, member, LedgerRole.MEMBER);
    }

    /**
     * 서울 시각으로 월말과 연말에 삭제해도 달력의 "한 달"이 아니라 30일 뒤다. 정확히 30일이 되는 시각부터 대상이고 그 1마이크로초
     * 전(DB 정밀도)은 아니다. 응답의 {@code purgeAt}이 이 시각이다.
     */
    @ParameterizedTest(name = "{0}")
    @CsvSource(delimiter = '|', textBlock = """
            서울 1월 10일 12:00                       | 2021-01-10T03:00:00Z        | 2021-02-09T03:00:00Z
            서울 1월 31일 23:59:59.999999, 2월을 넘는다 | 2021-01-31T14:59:59.999999Z | 2021-03-02T14:59:59.999999Z
            서울 1월 1일 00:00, 해가 바뀐 첫 순간        | 2020-12-31T15:00:00Z        | 2021-01-30T15:00:00Z
            """)
    void 삭제하고_30일_1마이크로초_전은_남고_정확히_30일이면_지운다(String label, Instant deletedAt, Instant due) {
        assertThat(deletedAt.plus(LedgerAutoPurge.RETENTION)).isEqualTo(due);
        deletedAt(trip, deletedAt);

        assertThat(autoPurge.purgeExpired(due.minus(MICRO)).purged()).as("30일 1마이크로초 전").isZero();
        assertThat(exists(trip)).isTrue();

        LedgerAutoPurge.Result result = autoPurge.purgeExpired(due);
        assertThat(result.purged()).as("정확히 30일").isEqualTo(1);
        assertThat(result.failed()).isEmpty();
        assertThat(exists(trip)).isFalse();
        assertThat(exists(personal)).as("살아 있는 장부는 그대로").isTrue();
    }

    @Test
    void 내용과_구성원과_초대를_모두_지우고_삭제_기록_한_줄만_남기며_두_번_돌아도_하나다() {
        UUID cash = fixtures.account(owner, trip, "현금", AccountType.CASH, 0, DAY).getId();
        fixtures.expense(owner, trip, cash, null, DAY, 5_000);
        inviteService.create(owner.getId(), trip, LedgerRole.VIEWER, 7);
        fixtures.endMembership(trip, fixtures.user("left@example.com"), "LEFT");
        deletedAt(trip, DELETED);
        Instant now = DELETED.plus(LedgerAutoPurge.RETENTION).plus(Duration.ofHours(1));

        assertThat(autoPurge.purgeExpired(now).purged()).isEqualTo(1);
        assertThat(autoPurge.purgeExpired(now).purged()).as("두 번째는 대상이 없다").isZero();

        for (String table : new String[] {"transaction", "account", "category", "ledger_invite", "ledger_member",
                "ledger_past_member"}) {
            assertThat(jdbc.queryForObject("select count(*) from " + table + " where ledger_id = ?", Long.class, trip))
                    .as(table).isZero();
        }
        assertThat(exists(trip)).isFalse();
        assertThat(jdbc.queryForObject("select count(*) from ledger_member where user_id = ?", Long.class,
                member.getId())).as("구성원은 자기 장부가 남는다").isEqualTo(1);
        assertThat(TestDeletionLog.pending()).as("커밋되면 쓸 삭제 기록(ADR 008 결정 8, #140). 이름도 내용도 없다")
                .filteredOn(record -> record.targetId().equals(trip))
                .containsExactly(new DeletionRecord(DeletionKind.LEDGER_PURGE, trip, now));
    }

    @Test
    void 복구한_장부와_살아_있는_장부는_지우지_않는다() {
        deletedAt(trip, DELETED);
        ledgerService.restore(owner.getId(), trip);

        LedgerAutoPurge.Result result = autoPurge.purgeExpired(DELETED.plus(LedgerAutoPurge.RETENTION).plusSeconds(60));

        assertThat(exists(trip)).isTrue();
        assertThat(exists(personal)).isTrue();
        assertThat(TestDeletionLog.pending()).filteredOn(record -> record.targetId().equals(trip)).isEmpty();
        assertThat(result.failed()).isEmpty();
    }

    /** 삭제 시각을 DB에 바로 쓴다. 영속성 컨텍스트에 남은 장부가 옛 값을 주지 않게 비운다. */
    private void deletedAt(UUID ledgerId, Instant at) {
        entityManager.flush();
        jdbc.update("update ledger set deleted_at = ? where id = ?", Timestamp.from(at), ledgerId);
        entityManager.clear();
    }

    private boolean exists(UUID ledgerId) {
        return jdbc.queryForObject("select count(*) from ledger where id = ?", Long.class, ledgerId) == 1;
    }
}
