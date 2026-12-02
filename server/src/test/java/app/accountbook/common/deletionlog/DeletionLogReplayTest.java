package app.accountbook.common.deletionlog;

import static app.accountbook.common.deletionlog.DeletionKind.*;
import static java.nio.charset.StandardCharsets.UTF_8;
import static java.nio.file.StandardOpenOption.APPEND;
import static java.nio.file.StandardOpenOption.CREATE;
import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.AccountBookApplication;
import app.accountbook.account.AccountType;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.support.TestAccessTokens;
import app.accountbook.user.User;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.io.StringReader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.web.server.context.WebServerApplicationContext;
import org.springframework.context.ApplicationContext;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.config.TaskManagementConfigUtils;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 삭제 기록을 다시 적용하는 명령(#140). 기록은 테스트마다의 디렉터리에 테스트 키로 쓴다. 다시 적용하는 날은 서울 12-02다.
 * 명령의 컨텍스트는 공용 컨텍스트의 DB 접속 값으로 실제로 띄우고 바로 닫는다(테스트 컨텍스트 캐시에 남지 않는다).
 */
@IntegrationTest
class DeletionLogReplayTest {

    private static final Instant SINCE = Instant.parse("2026-11-01T00:00:00Z");
    private static final LocalDate DAY = LocalDate.of(2026, 11, 1);
    private static final Instant NOW = Instant.parse("2026-12-02T01:00:00Z");
    private static final String SCHEDULER = TaskManagementConfigUtils.SCHEDULED_ANNOTATION_PROCESSOR_BEAN_NAME;

    @TempDir Path dir;
    @Autowired List<DeletionReplay> replays;
    @Autowired DeletionLog deletionLog;
    @Autowired TransactionTemplate transactionTemplate;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;

    private ByteArrayOutputStream output = new ByteArrayOutputStream();
    private int accounts;

    @Test
    void 백업_뒤의_줄을_보이고_yes를_받아야_적용하며_두_번_적용해도_같고_새_기록을_쓰지_않는다() throws Exception {
        User user = fixtures.user("list@example.com");
        User withdrawn = fixtures.user("gone@example.com");
        UUID ledgerId = fixtures.personalLedgerId(withdrawn);
        UUID purged = trashed(user);
        UUID auto = trashed(user);
        UUID beforeBackup = trashed(user);
        write(new DeletionRecord(TRANSACTION_PURGE, beforeBackup, SINCE.minusNanos(1000)),
                new DeletionRecord(TRANSACTION_PURGE, purged, at(1)),
                new DeletionRecord(TRANSACTION_AUTO_PURGE, auto, at(2)),
                new DeletionRecord(WITHDRAWAL_REQUEST, withdrawn.getId(), at(3)),
                new DeletionRecord(WITHDRAWAL_PURGE, withdrawn.getId(), NOW.minusSeconds(60)));

        assertThat(replay("no")).isEqualTo(1);
        assertThat(exists("transaction", purged)).isTrue();
        assertThat(output()).contains("TRANSACTION_PURGE 1건", "TRANSACTION_AUTO_PURGE 1건", "WITHDRAWAL_PURGE 1건",
                purged.toString(), withdrawn.getId().toString(), "적용하지 않았다").doesNotContain(beforeBackup.toString());

        assertThat(replay("yes")).isZero();
        assertThat(TestDeletionLog.pending()).as("다시 적용한 일을 새 줄로 쓰지 않는다").isEmpty();
        assertThat(TransactionSynchronizationManager.getSynchronizations()).as("커밋 뒤 감사 기록(#599)을 한 번 건다")
                .filteredOn(it -> it.getClass().getName().startsWith("app.accountbook.auth.WithdrawalDeletion")).hasSize(1);
        output.reset();
        assertThat(replay("yes")).isZero();
        assertThat(output()).contains("적용함 0", DeletionReplay.Outcome.MISSING.label);

        assertThat(exists("transaction", beforeBackup)).as("백업 시각 전의 줄은 적용하지 않는다").isTrue();
        assertThat(jdbc.queryForMap("select action, actor_id, created_at from change_log where transaction_id = ?", purged))
                .as("이력은 완전 삭제 기록 한 행이고 '누가'는 비어 있다(ADR 007)").containsEntry("action", "PURGE")
                .containsEntry("actor_id", null).containsEntry("created_at", Timestamp.from(at(1)));
        assertThat(jdbc.queryForList("select action from change_log where transaction_id = ?", String.class, auto))
                .containsExactly("AUTO_PURGE");
        assertThat(exists("users", withdrawn.getId())).isFalse();
        assertThat(exists("ledger", ledgerId)).isFalse();
    }

    @Test
    void 시각_순서로_적용해_같은_사람의_마지막_기록이_이기고_다시_넣은_옛_줄은_이기지_못한다() throws Exception {
        User cancelled = fixtures.user("cancelled@example.com");
        User again = fixtures.user("again@example.com");
        DeletionRecord oldCancel = new DeletionRecord(WITHDRAWAL_CANCEL, again.getId(), at(2));
        write(new DeletionRecord(WITHDRAWAL_CANCEL, cancelled.getId(), at(2)),
                new DeletionRecord(WITHDRAWAL_REQUEST, cancelled.getId(), at(1)),
                new DeletionRecord(WITHDRAWAL_REQUEST, again.getId(), at(1)), oldCancel,
                new DeletionRecord(WITHDRAWAL_REQUEST, again.getId(), at(3)), oldCancel);
        append(DAY.plusDays(2), TestDeletionLog.line().format(oldCancel));

        assertThat(replay("yes")).isZero();

        assertThat(requestedAt(cancelled)).isNull();
        assertThat(requestedAt(again)).isEqualTo(Timestamp.from(at(3)));
        assertThat(output()).contains("WITHDRAWAL_CANCEL 2건", cancelled.getId().toString(),
                "deletion-log-2026-11-01.log 6번째 줄: 앞에 나온 줄과 같음",
                "deletion-log-2026-11-03.log 1번째 줄: 파일 날짜와 줄의 시각이 맞지 않음");
    }

    @ParameterizedTest
    @CsvSource({"2026-11-01T14:59:59.999999Z, 2026-12-01, true", "2026-11-01T15:00:00Z, 2026-12-02, false"})
    void 유예_30일은_기록의_신청_시각부터_서울_날짜로_센다(Instant requested, LocalDate lastDay, boolean purged) throws Exception {
        User pending = fixtures.user("pending@example.com");
        User withdrawn = fixtures.user("withdrawn@example.com");
        write(new DeletionRecord(WITHDRAWAL_REQUEST, pending.getId(), requested),
                new DeletionRecord(WITHDRAWAL_REQUEST, withdrawn.getId(), requested),
                new DeletionRecord(WITHDRAWAL_PURGE, withdrawn.getId(), NOW.minusSeconds(60)));

        assertThat(replay("yes")).isZero();

        assertThat(requestedAt(pending)).isEqualTo(Timestamp.from(requested));
        assertThat(jdbc.queryForObject("select withdrawal_last_day from users where id = ?", LocalDate.class,
                pending.getId())).isEqualTo(lastDay);
        assertThat(exists("users", withdrawn.getId())).as("다시 적용하는 날 %s에 유예가 끝났는가", NOW)
                .isEqualTo(!purged);
    }

    @Test
    void 서명이_맞지_않는_줄과_없는_대상과_종류가_다른_대상과_장부_삭제는_건너뛰고_알린다() throws Exception {
        User user = fixtures.user("skip@example.com");
        UUID ledgerId = fixtures.personalLedgerId(user);
        UUID tx = trashed(user);
        DeletionLogLine otherKey = new DeletionLogLine(new SecretKeySpec(TestAccessTokens.randomKey(32), "HmacSHA256"));
        append(DAY, otherKey.format(new DeletionRecord(TRANSACTION_PURGE, tx, at(1))));
        write(new DeletionRecord(TRANSACTION_PURGE, UUID.randomUUID(), at(2)),
                new DeletionRecord(TRANSACTION_PURGE, user.getId(), at(3)),
                new DeletionRecord(WITHDRAWAL_PURGE, tx, at(4)),
                new DeletionRecord(LEDGER_PURGE, ledgerId, at(5)));

        assertThat(replay("yes")).isZero();

        assertThat(List.of(exists("transaction", tx), exists("users", user.getId()), exists("ledger", ledgerId)))
                .containsOnly(true);
        assertThat(output()).contains("1번째 줄: 서명이 맞지 않음", "적용함 0",
                DeletionReplay.Outcome.MISSING.label, DeletionReplay.Outcome.MISMATCH.label, "#609");
    }

    @Test
    void 명령은_웹_없이_뜨고_접근_제한과_정리_작업을_올리지_않는다(@Autowired Environment env, @Autowired ApplicationContext server) throws Exception {
        Stream<String> copied = Stream.of("DB_URL", "DB_USERNAME", "DB_PASSWORD", "WEB_ORIGIN", "ACCESS_TOKEN_SIGNING_KEY",
                DeletionLogSettings.ENABLED, DeletionLogSettings.KEY, "accountbook.consent.terms-version",
                "accountbook.consent.privacy-version").map(name -> "--" + name + "=" + env.getRequiredProperty(name));
        String[] args = Stream.concat(copied, Stream.of("--" + DeletionLogSettings.DIR + "=" + dir,
                "--spring.datasource.hikari.maximum-pool-size=2")).toArray(String[]::new);
        try (ConfigurableApplicationContext context = AccountBookApplication.replayApplication().run(args)) {
            assertThat(context).isNotInstanceOf(WebServerApplicationContext.class);
            assertThat(context.containsBean(SCHEDULER)).isFalse();
            assertThat(context.getBeansOfType(SecurityFilterChain.class)).isEmpty();
            DeletionLogReplay command = context.getBean(DeletionLogReplay.class);
            PrintStream out = new PrintStream(output, true, UTF_8);
            assertThat(command.run(List.of(), null, out)).as("백업 시각이 없으면 시작하지 않는다").isEqualTo(2);
            assertThat(command.run(List.of("--since=" + SINCE), null, out)).as("적용할 줄이 없으면 묻지 않는다").isZero();
        }
        assertThat(output()).contains("쓰는 법", "삭제 기록 0줄");
        assertThat(server.containsBean(SCHEDULER)).as("웹 서버로 뜨면 정리 작업을 예약한다").isTrue();
    }

    private int replay(String answer) throws Exception {
        return new DeletionLogReplay(TestDeletionLog.enabledSettings(dir), replays, deletionLog, transactionTemplate,
                Clock.fixed(NOW, DeletionLogFiles.ZONE)).run(List.of("--since=" + SINCE),
                new BufferedReader(new StringReader(answer)), new PrintStream(output, true, UTF_8));
    }

    private String output() {
        return output.toString(UTF_8);
    }

    private static Instant at(int hours) {
        return SINCE.plusSeconds(3600L * hours);
    }

    /** 서버처럼 시각의 서울 날짜 파일에 쓴다. at(h)는 서울 날짜로 DAY다. */
    private void write(DeletionRecord... records) throws Exception {
        for (DeletionRecord record : records) {
            append(LocalDate.ofInstant(record.at(), DeletionLogFiles.ZONE), TestDeletionLog.line().format(record));
        }
    }

    private void append(LocalDate day, String line) throws Exception {
        Files.writeString(DeletionLogFiles.of(dir, day), line + "\n", CREATE, APPEND);
    }

    private UUID trashed(User user) {
        UUID ledgerId = fixtures.personalLedgerId(user);
        UUID accountId = fixtures.account(user, ledgerId, "현금" + ++accounts, AccountType.CASH, 0, DAY).getId();
        return fixtures.delete(user, fixtures.expense(user, ledgerId, accountId, null, DAY, 1000)).id();
    }

    private boolean exists(String table, UUID id) {
        return jdbc.queryForObject("select exists (select 1 from " + table + " where id = ?)", Boolean.class, id);
    }

    private Timestamp requestedAt(User user) {
        return jdbc.queryForObject("select withdrawal_requested_at from users where id = ?", Timestamp.class,
                user.getId());
    }
}
