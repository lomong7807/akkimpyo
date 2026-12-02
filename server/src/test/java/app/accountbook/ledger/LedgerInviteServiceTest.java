package app.accountbook.ledger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowable;

import app.accountbook.common.InvalidStateException;
import app.accountbook.support.CapturedLogs;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.user.User;
import jakarta.persistence.EntityManager;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 초대 코드의 겹침과 끝내기, 끝난 초대까지 포함한 고유(#616, ADR 009 결정 7). 코드를 정해 뽑으려고 서비스를 무작위만 바꿔 직접
 * 만든다. 요청 경로와 권한은 {@code LedgerInviteHttpTest}와 CrossLedgerAccessTest가 본다.
 */
@IntegrationTest
class LedgerInviteServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-02T03:00:00Z");

    @Autowired LedgerRepository ledgerRepository;
    @Autowired LedgerMemberRepository memberRepository;
    @Autowired LedgerInviteRepository inviteRepository;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;
    @Autowired EntityManager entityManager;
    @Autowired InviterNames inviterNames;

    private final ScriptedRandom random = new ScriptedRandom();
    private LedgerInviteService service;
    private User owner;
    private UUID ledgerId;

    @BeforeEach
    void setUp() {
        service = new LedgerInviteService(ledgerRepository, memberRepository, inviteRepository, inviterNames,
                Clock.fixed(NOW, ZoneOffset.UTC), random);
        owner = fixtures.user("owner@example.com");
        ledgerId = fixtures.personalLedgerId(owner);
    }

    @Test
    void 코드가_끝난_초대나_다른_장부의_초대와_겹치면_다시_뽑는다() {
        random.code('A');
        LedgerInvite canceled = create(owner, ledgerId);
        service.cancel(owner.getId(), ledgerId, canceled.getId());
        User other = fixtures.user("other@example.com");
        UUID otherLedger = fixtures.personalLedgerId(other);
        random.code('B');
        LedgerInvite othersInvite = create(other, otherLedger);

        random.code('A');
        random.code('B');
        random.code('9');
        LedgerInvite created = create(owner, ledgerId);

        assertThat(canceled.getCode()).isEqualTo("AAAAAAAA");
        assertThat(othersInvite.getCode()).isEqualTo("BBBBBBBB");
        assertThat(created.getCode()).isEqualTo("99999999");
        assertThat(random.remaining()).as("겹친 두 번 다음에 멈췄다").isZero();
        assertThat(created.getToken()).isNotIn(canceled.getToken(), othersInvite.getToken());
    }

    @Test
    void 다섯_번_모두_겹치면_만들지_않고_실패하며_문구와_로그에_코드가_없다() {
        random.code('Z');
        create(owner, ledgerId);
        for (int i = 0; i < LedgerInviteService.CODE_ATTEMPTS; i++) {
            random.code('Z');
        }

        Throwable thrown;
        String logs;
        try (CapturedLogs captured = CapturedLogs.start()) {
            thrown = catchThrowable(() -> create(owner, ledgerId));
            logs = captured.text();
        }

        assertThat(thrown).isExactlyInstanceOf(IllegalStateException.class);
        assertThat(stackTrace(thrown)).doesNotContain("ZZZZZZZZ");
        assertThat(logs).doesNotContain("ZZZZZZZZ");
        assertThat(inviteRepository.findUsable(ledgerId, NOW)).hasSize(1);
    }

    @Test
    void 끝내기는_끝나지_않은_초대를_모두_그_사유로_끝내고_이미_끝난_것과_다른_장부는_그대로다() {
        random.code('A');
        LedgerInvite open = create(owner, ledgerId);
        random.code('B');
        LedgerInvite expired = create(owner, ledgerId);
        random.code('C');
        LedgerInvite suspended = create(owner, ledgerId);
        random.code('D');
        LedgerInvite canceled = create(owner, ledgerId);
        service.cancel(owner.getId(), ledgerId, canceled.getId());
        User other = fixtures.user("other@example.com");
        UUID otherLedger = fixtures.personalLedgerId(other);
        random.code('E');
        LedgerInvite othersInvite = create(other, otherLedger);
        entityManager.flush();
        jdbc.update("update ledger_invite set created_at = created_at - interval '2 days',"
                + " expires_at = expires_at - interval '2 days' where id = ?", expired.getId());
        jdbc.update("update ledger_invite set suspended_at = ? where id = ?", Timestamp.from(NOW.minusSeconds(60)),
                suspended.getId());
        Instant canceledAt = NOW.minus(Duration.ofHours(1));
        jdbc.update("update ledger_invite set ended_at = ? where id = ?", Timestamp.from(canceledAt),
                canceled.getId());

        int ended = service.endOpen(ledgerId, InviteEndReason.OWNERSHIP_TRANSFERRED);

        assertThat(ended).isEqualTo(3);
        for (LedgerInvite invite : new LedgerInvite[] {open, expired, suspended}) {
            assertThat(ending(invite)).containsEntry("end_reason", "OWNERSHIP_TRANSFERRED")
                    .containsEntry("ended_at", Timestamp.from(NOW));
        }
        assertThat(ending(canceled)).containsEntry("end_reason", "CANCELED")
                .containsEntry("ended_at", Timestamp.from(canceledAt));
        assertThat(ending(othersInvite)).containsEntry("end_reason", null).containsEntry("ended_at", null);
        assertThat(service.list(owner.getId(), ledgerId)).isEmpty();
        assertThatThrownBy(() -> service.cancel(owner.getId(), ledgerId, open.getId()))
                .isExactlyInstanceOf(InvalidStateException.class);
        assertThat(service.endOpen(ledgerId, InviteEndReason.LEDGER_DELETED)).as("다시 끝내면 바뀌는 것이 없다")
                .isZero();
        assertThat(ending(open)).containsEntry("end_reason", "OWNERSHIP_TRANSFERRED");
    }

    @Test
    void 끝내기는_취소_사유를_받지_않는다() {
        random.code('A');
        LedgerInvite open = create(owner, ledgerId);

        assertThatThrownBy(() -> service.endOpen(ledgerId, InviteEndReason.CANCELED))
                .isExactlyInstanceOf(IllegalArgumentException.class);

        assertThat(service.list(owner.getId(), ledgerId)).extracting(LedgerInvite::getId).containsExactly(open.getId());
    }

    @ParameterizedTest
    @ValueSource(strings = {"token", "code"})
    void 끝난_초대와_같은_토큰이나_코드는_DB가_막고_예외와_로그에_값이_없다(String column) {
        random.code('Q');
        LedgerInvite canceled = create(owner, ledgerId);
        service.cancel(owner.getId(), ledgerId, canceled.getId());
        entityManager.flush();
        String token = column.equals("token") ? canceled.getToken() : "t".repeat(43);
        String code = column.equals("code") ? canceled.getCode() : "R".repeat(8);

        Throwable thrown;
        String logs;
        try (CapturedLogs captured = CapturedLogs.start()) {
            thrown = catchThrowable(() -> jdbc.update("insert into ledger_invite (id, ledger_id, role, token, code,"
                            + " created_by, created_at, expires_at) values (?, ?, 'MEMBER', ?, ?, ?, ?, ?)",
                    UUID.randomUUID(), ledgerId, token, code, owner.getId(), Timestamp.from(NOW),
                    Timestamp.from(NOW.plus(Duration.ofDays(1)))));
            logs = captured.text();
        }

        assertThat(thrown).isInstanceOf(DataIntegrityViolationException.class);
        assertThat(stackTrace(thrown)).contains("uq_ledger_invite_" + column)
                .doesNotContain(canceled.getToken(), canceled.getCode());
        assertThat(logs).doesNotContain(canceled.getToken(), canceled.getCode());
    }

    private LedgerInvite create(User actor, UUID ledger) {
        return service.create(actor.getId(), ledger, LedgerRole.MEMBER, 7);
    }

    private Map<String, Object> ending(LedgerInvite invite) {
        return jdbc.queryForMap("select ended_at, end_reason from ledger_invite where id = ?", invite.getId());
    }

    private static String stackTrace(Throwable thrown) {
        StringWriter text = new StringWriter();
        thrown.printStackTrace(new PrintWriter(text));
        return text.toString();
    }

    /** 코드 글자는 정한 순서대로, 토큰 바이트는 매번 다르게 준다. */
    private static final class ScriptedRandom implements java.util.random.RandomGenerator {

        private final Deque<Integer> codeIndexes = new ArrayDeque<>();
        private long next = 1;

        /** 다음에 뽑을 코드 하나를 이 글자 8개로 정한다. */
        void code(char letter) {
            int index = LedgerInviteService.CODE_ALPHABET.indexOf(letter);
            for (int i = 0; i < LedgerInviteService.CODE_LENGTH; i++) {
                codeIndexes.add(index);
            }
        }

        int remaining() {
            return codeIndexes.size();
        }

        @Override
        public int nextInt(int bound) {
            assertThat(bound).isEqualTo(LedgerInviteService.CODE_ALPHABET.length());
            return codeIndexes.removeFirst();
        }

        @Override
        public long nextLong() {
            return next++ * 0x9E3779B97F4A7C15L;
        }
    }
}
