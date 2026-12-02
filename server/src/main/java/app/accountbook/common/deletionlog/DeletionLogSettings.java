package app.accountbook.common.deletionlog;

import java.io.IOException;
import java.nio.file.FileSystems;
import java.nio.file.Files;
import java.nio.file.InvalidPathException;
import java.nio.file.Path;
import java.nio.file.attribute.FileAttribute;
import java.nio.file.attribute.PosixFilePermission;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.Base64;
import java.util.Locale;
import java.util.Set;
import javax.crypto.spec.SecretKeySpec;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/**
 * 삭제 기록의 설정(#140). 환경 변수로만 받는다. {@value #ENABLED}가 {@code true}가 아니면 꺼져 있고 기록하지 않으며 기동할 때
 * WARN을 남긴다. 켜면 {@value #KEY}(Base64, 풀면 32바이트 이상)와 {@value #DIR}(절대 경로, 쓸 수 있는 디렉터리)가 없을 때
 * 서버가 뜨지 않는다. 오류의 문구에는 변수 이름만 넣고 값은 넣지 않는다.
 *
 * <p>{@value #RETENTION_DAYS}는 기록 한 줄이 서버 디스크에 남는 최장 일수이고 기본은 40일이다. ADR 008 결정 8의 삭제 기록
 * 수명 주기 40일(백업 최장 35일 + 지연 여유 5일, owner 확인 2026-12-01)과 같게 둔다. 지우는 날은 {@link DeletionLogCleanup}에
 * 있다. 오늘 쓰는 파일을 지우지 않도록 2일 이상이어야 한다.
 */
@Component
final class DeletionLogSettings {

    static final String ENABLED = "DELETION_LOG_ENABLED";
    static final String KEY = "DELETION_LOG_SIGNING_KEY";
    static final String DIR = "DELETION_LOG_DIR";
    static final String RETENTION_DAYS = "DELETION_LOG_RETENTION_DAYS";
    static final int DEFAULT_RETENTION_DAYS = 40;
    static final int MIN_RETENTION_DAYS = 2;
    /** HMAC-SHA256 키의 하한(RFC 2104 권고: 해시 출력 길이 이상). */
    private static final int MIN_KEY_BYTES = 32;

    private static final Logger log = LoggerFactory.getLogger(DeletionLogSettings.class);

    private final boolean enabled;
    private final Path dir;
    private final int retentionDays;
    private final DeletionLogLine line;

    DeletionLogSettings(Environment environment) {
        this.enabled = enabled(environment.getProperty(ENABLED));
        this.retentionDays = retentionDays(environment.getProperty(RETENTION_DAYS));
        if (!enabled) {
            this.dir = null;
            this.line = null;
            log.warn("삭제 기록이 꺼져 있다({}). 복원 뒤 다시 적용할 기록이 남지 않는다. 2단계 전에 켠다(ADR 008 결정 8)",
                    ENABLED);
            return;
        }
        this.line = new DeletionLogLine(new SecretKeySpec(key(environment.getProperty(KEY)), "HmacSHA256"));
        this.dir = dir(environment.getProperty(DIR));
    }

    boolean enabled() {
        return enabled;
    }

    /** 켜져 있을 때만 있다. */
    Path dir() {
        return dir;
    }

    int retentionDays() {
        return retentionDays;
    }

    /** 켜져 있을 때만 있다. */
    DeletionLogLine line() {
        return line;
    }

    /** 비었으면 꺼져 있다. compose는 없는 변수를 빈 글자로 넘긴다. */
    private static boolean enabled(String value) {
        if (value == null || value.isBlank()) {
            return false;
        }
        return switch (value.strip().toLowerCase(Locale.ROOT)) {
            case "true" -> true;
            case "false" -> false;
            default -> throw new IllegalStateException("환경 변수 " + ENABLED + "는 true나 false여야 한다");
        };
    }

    private static int retentionDays(String value) {
        if (value == null || value.isBlank()) {
            return DEFAULT_RETENTION_DAYS;
        }
        try {
            int days = Integer.parseInt(value.strip());
            if (days >= MIN_RETENTION_DAYS) {
                return days;
            }
        } catch (NumberFormatException e) {
            // 아래에서 알린다.
        }
        throw new IllegalStateException("환경 변수 " + RETENTION_DAYS + "는 " + MIN_RETENTION_DAYS + " 이상의 정수(일)여야 한다");
    }

    /** 해독 예외의 문구에는 값이 들어 있어 넘기지 않는다. */
    private static byte[] key(String encoded) {
        byte[] decoded = null;
        if (encoded != null) {
            try {
                decoded = Base64.getDecoder().decode(encoded.strip());
            } catch (IllegalArgumentException e) {
                decoded = null;
            }
        }
        if (decoded == null || decoded.length < MIN_KEY_BYTES) {
            throw new IllegalStateException("삭제 기록을 켜면(" + ENABLED + "=true) 환경 변수 " + KEY
                    + "에 256비트(32바이트) 이상의 난수를 Base64로 넣어야 한다. 예: openssl rand -base64 32");
        }
        return decoded;
    }

    /** 없으면 만든다(POSIX면 주인만 읽고 쓰는 700). */
    private static Path dir(String value) {
        String problem = "삭제 기록을 켜면(" + ENABLED + "=true) 환경 변수 " + DIR + "에 쓸 수 있는 디렉터리의 절대 경로를 넣어야 한다";
        if (value == null || value.isBlank()) {
            throw new IllegalStateException(problem);
        }
        Path path;
        try {
            path = Path.of(value.strip());
        } catch (InvalidPathException e) {
            throw new IllegalStateException(problem);
        }
        if (!path.isAbsolute()) {
            throw new IllegalStateException(problem);
        }
        try {
            if (!Files.exists(path)) {
                Files.createDirectories(path, ownerOnly("rwx------"));
            }
        } catch (IOException e) {
            throw new IllegalStateException(problem, e);
        }
        if (!Files.isDirectory(path) || !Files.isWritable(path)) {
            throw new IllegalStateException(problem);
        }
        return path;
    }

    /** POSIX 파일 시스템이 아니면 속성 없이 만든다. */
    static FileAttribute<?>[] ownerOnly(String permissions) {
        if (!FileSystems.getDefault().supportedFileAttributeViews().contains("posix")) {
            return new FileAttribute<?>[0];
        }
        Set<PosixFilePermission> set = PosixFilePermissions.fromString(permissions);
        return new FileAttribute<?>[] {PosixFilePermissions.asFileAttribute(set)};
    }
}
