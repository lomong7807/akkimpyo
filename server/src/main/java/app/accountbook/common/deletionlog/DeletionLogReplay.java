package app.accountbook.common.deletionlog;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.PrintStream;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 삭제 기록을 다시 적용하는 관리 명령(#140, ADR 008 결정 8). 복원 뒤 서버와 같은 설정으로 웹 없이 띄운다. 백업 시각 뒤의 줄마다
 * 서명을 확인하고 서명이 맞지 않는 줄(고친 줄, 키가 바뀐 줄), 파일 날짜와 시각이 맞지 않는 줄(옮긴 줄), 같은 줄(복제)은 건너뛰고
 * 알린다. 남은 줄의 종류별 수와 대상을 보이고 {@code yes}를 받은 뒤 시각 순으로 한 줄씩 각자의 트랜잭션에서 적용한다. 그래서 같은
 * 사람의 신청·취소는 마지막 것이 이기고 다시 넣은 옛 줄은 그 시각 자리에서만 적용된다. 그동안 삭제 기록을 쓰지 않는다.
 */
@Component
public class DeletionLogReplay {

    public static final String COMMAND = "replay-deletion-log";
    private static final String SINCE = "--since=";
    private static final Logger log = LoggerFactory.getLogger(DeletionLogReplay.class);

    private final DeletionLogSettings settings;
    private final List<DeletionReplay> replays;
    private final DeletionLog deletionLog;
    private final TransactionTemplate transactionTemplate;
    private final Clock clock;

    DeletionLogReplay(DeletionLogSettings settings, List<DeletionReplay> replays, DeletionLog deletionLog,
                      TransactionTemplate transactionTemplate, Clock clock) {
        this.settings = settings;
        this.replays = replays;
        this.deletionLog = deletionLog;
        this.transactionTemplate = transactionTemplate;
        this.clock = clock;
    }

    /** {@code args}에 백업 시작 시각(시간대 포함)을 받는다. 0 적용함(또는 적용할 줄 없음), 1 적용하지 않음, 2 시작하지 못함. */
    public int run(List<String> args, BufferedReader in, PrintStream out) {
        Instant since = since(args);
        if (since == null || !settings.enabled()) {
            out.println("쓰는 법: " + COMMAND + " " + SINCE + "<백업 시작 시각, 예: 2026-12-01T03:00:00+09:00>. 서버와 같은 "
                    + DeletionLogSettings.ENABLED + ", " + DeletionLogSettings.KEY + ", " + DeletionLogSettings.DIR + "를 준다");
            return 2;
        }
        List<String> problems = new ArrayList<>();
        List<DeletionRecord> records = read(since, problems);
        out.println("백업 시각 " + since + " 뒤의 삭제 기록 " + records.size() + "줄");
        for (DeletionKind kind : DeletionKind.values()) {
            out.println("  " + kind + " " + records.stream().filter(record -> record.kind() == kind).count() + "건");
        }
        records.forEach(record -> out.println("  " + describe(record)));
        if (!problems.isEmpty()) {
            out.println("건너뛰는 줄 " + problems.size() + "개. 서명이 맞지 않는 줄은 고쳤거나 다른 키로 서명한 줄이다");
            problems.forEach(problem -> out.println("  " + problem));
        }
        if (records.isEmpty()) {
            return 0;
        }
        out.println("적용하려면 yes를 입력한다.");
        if (!in.lines().findFirst().map(String::strip).orElse("").equals("yes")) {
            out.println("적용하지 않았다.");
            return 1;
        }
        LocalDate today = LocalDate.ofInstant(clock.instant(), DeletionLogFiles.ZONE);
        int applied = 0;
        deletionLog.paused = true;
        try {
            for (DeletionRecord record : records) {
                DeletionReplay.Outcome outcome = apply(record, today);
                applied += outcome == DeletionReplay.Outcome.APPLIED ? 1 : 0;
                out.println("  " + describe(record) + ": " + outcome.label);
            }
        } finally {
            deletionLog.paused = false;
        }
        out.println("적용함 " + applied + ", 건너뜀 " + (records.size() - applied));
        return 0;
    }

    private static Instant since(List<String> args) {
        try {
            return args.stream().filter(arg -> arg.startsWith(SINCE)).findFirst()
                    .map(arg -> OffsetDateTime.parse(arg.substring(SINCE.length())).toInstant()).orElse(null);
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    /** 백업 시각 뒤의 맞는 줄, 시각 순(같으면 파일 순). 건너뛴 줄은 자리와 이유를 {@code problems}에 더한다. */
    private List<DeletionRecord> read(Instant since, List<String> problems) {
        Set<DeletionRecord> seen = new HashSet<>();
        List<DeletionRecord> records = new ArrayList<>();
        for (Path file : DeletionLogFiles.list(settings.dir())) {
            LocalDate day = DeletionLogFiles.dayOf(file).orElseThrow();
            if (day.isBefore(LocalDate.ofInstant(since, DeletionLogFiles.ZONE))) {
                continue;
            }
            List<String> lines;
            try {
                lines = Files.readAllLines(file);
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
            for (int i = 0; i < lines.size(); i++) {
                String where = file.getFileName() + " " + (i + 1) + "번째 줄: ";
                DeletionLogLine.Parsed parsed = settings.line().parse(lines.get(i));
                DeletionRecord record = parsed.record();
                if (!parsed.isValid()) {
                    problems.add(where + parsed.problem());
                } else if (LocalDate.ofInstant(record.at(), DeletionLogFiles.ZONE).isAfter(day)
                        || LocalDate.ofInstant(record.at(), DeletionLogFiles.ZONE).isBefore(day.minusDays(1))) {
                    problems.add(where + "파일 날짜와 줄의 시각이 맞지 않음");
                } else if (!record.at().isBefore(since) && !seen.add(record)) {
                    problems.add(where + "앞에 나온 줄과 같음");
                } else if (!record.at().isBefore(since)) {
                    records.add(record);
                }
            }
        }
        records.sort(Comparator.comparing(DeletionRecord::at));
        return records;
    }

    private DeletionReplay.Outcome apply(DeletionRecord record, LocalDate today) {
        DeletionReplay replay = replays.stream().filter(it -> it.kinds().contains(record.kind())).findFirst().orElse(null);
        if (replay == null) {
            return DeletionReplay.Outcome.UNSUPPORTED;
        }
        try {
            DeletionReplay.Outcome outcome = transactionTemplate.execute(status ->
                    replay.holds(record.targetId()) ? replay.apply(record, today) : null);
            if (outcome != null) {
                return outcome;
            }
            boolean other = replays.stream().filter(it -> it != replay).anyMatch(it ->
                    Boolean.TRUE.equals(transactionTemplate.execute(status -> it.holds(record.targetId()))));
            return other ? DeletionReplay.Outcome.MISMATCH : DeletionReplay.Outcome.MISSING;
        } catch (RuntimeException e) {
            log.error("삭제 기록 다시 적용 실패: {}", describe(record), e);
            return DeletionReplay.Outcome.FAILED;
        }
    }

    private static String describe(DeletionRecord record) {
        return record.at() + " " + record.kind() + " " + record.targetId();
    }
}
