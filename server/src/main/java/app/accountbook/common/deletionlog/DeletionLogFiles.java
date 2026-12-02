package app.accountbook.common.deletionlog;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.stream.Stream;

/**
 * 기록 파일의 이름. 서울 날짜마다 한 파일({@code deletion-log-2026-12-02.log})이고, 그날 쓴 줄을 끝에 더하기만 한다. 날짜로
 * 나누는 것은 보관 기간이 지난 줄을 파일째 지우기 위해서다(줄을 고쳐 쓰지 않는다).
 */
final class DeletionLogFiles {

    static final ZoneId ZONE = ZoneId.of("Asia/Seoul");
    private static final String PREFIX = "deletion-log-";
    private static final String SUFFIX = ".log";

    private DeletionLogFiles() {
    }

    static Path of(Path dir, LocalDate day) {
        return dir.resolve(PREFIX + day + SUFFIX);
    }

    /** 기록 파일의 이름이 아니면 빈 값. */
    static Optional<LocalDate> dayOf(Path file) {
        String name = file.getFileName().toString();
        if (!name.startsWith(PREFIX) || !name.endsWith(SUFFIX)) {
            return Optional.empty();
        }
        try {
            LocalDate day = LocalDate.parse(name.substring(PREFIX.length(), name.length() - SUFFIX.length()));
            return (PREFIX + day + SUFFIX).equals(name) ? Optional.of(day) : Optional.empty();
        } catch (DateTimeParseException e) {
            return Optional.empty();
        }
    }

    /** 디렉터리 바로 아래의 기록 파일, 날짜 순. 다른 이름의 파일과 하위 디렉터리는 건너뛴다. */
    static List<Path> list(Path dir) {
        try (Stream<Path> files = Files.list(dir)) {
            return files.filter(Files::isRegularFile)
                    .filter(file -> dayOf(file).isPresent())
                    .sorted(Comparator.comparing(file -> dayOf(file).orElseThrow()))
                    .toList();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
