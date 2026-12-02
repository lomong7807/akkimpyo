package app.accountbook.common.deletionlog;

import app.accountbook.support.TestAccessTokens;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.context.DynamicPropertyRegistrar;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * 테스트의 삭제 기록(#140). {@link app.accountbook.support.IntegrationTest} 컨텍스트에서 삭제 기록을 켜고, 이 JVM에서만 쓰는
 * 임시 디렉터리와 테스트용 가짜 키(테스트 JVM마다 새로 만든 난수)를 준다. 레포에 키를 두지 않는다.
 */
public final class TestDeletionLog {

    private static final byte[] KEY = TestAccessTokens.randomKey(32);
    private static final Path DIR = tempDir("deletion-log-test");

    private TestDeletionLog() {
    }

    /** 운영에서 환경 변수로 받는 설정을 테스트 컨텍스트에 넣는다. */
    @TestConfiguration(proxyBeanMethods = false)
    public static class Config {

        @Bean
        DynamicPropertyRegistrar testDeletionLogProperties() {
            return registry -> {
                registry.add(DeletionLogSettings.ENABLED, () -> "true");
                registry.add(DeletionLogSettings.KEY, TestDeletionLog::encodedKey);
                registry.add(DeletionLogSettings.DIR, DIR::toString);
            };
        }
    }

    public static String encodedKey() {
        return Base64.getEncoder().encodeToString(KEY);
    }

    /** 켠 설정. 디렉터리와 키를 정해 직접 만든다. */
    static DeletionLogSettings enabledSettings(Path dir) {
        return new DeletionLogSettings(new MockEnvironment()
                .withProperty(DeletionLogSettings.ENABLED, "true")
                .withProperty(DeletionLogSettings.KEY, encodedKey())
                .withProperty(DeletionLogSettings.DIR, dir.toString()));
    }

    static DeletionLogLine line() {
        return new DeletionLogLine(new SecretKeySpec(KEY, "HmacSHA256"));
    }

    /** 테스트 키로 만든 서명. 서명은 맞지만 모양이 틀린 줄을 만들 때 쓴다. */
    static String signWithTestKey(String body) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(KEY, "HmacSHA256"));
            return Base64.getUrlEncoder().withoutPadding()
                    .encodeToString(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    /** 지금 트랜잭션이 커밋되면 쓸 기록, 부른 순서대로. 트랜잭션 안에서 부른다. */
    public static List<DeletionRecord> pending() {
        return TransactionSynchronizationManager.getSynchronizations().stream()
                .filter(DeletionLog.AfterCommit.class::isInstance)
                .map(synchronization -> ((DeletionLog.AfterCommit) synchronization).record())
                .toList();
    }

    /** 공용 컨텍스트가 쓴 줄 가운데 대상이 {@code targetId}인 것, 쓴 순서대로. 서명이 맞아야 한다. */
    public static List<DeletionRecord> writtenFor(UUID targetId) {
        return written(DIR).stream().filter(record -> record.targetId().equals(targetId)).toList();
    }

    /** 디렉터리의 모든 기록 파일의 줄을 날짜 순, 쓴 순서대로 읽는다. 서명이 맞지 않는 줄이 있으면 실패한다. */
    static List<DeletionRecord> written(Path dir) {
        List<DeletionRecord> records = new ArrayList<>();
        for (String text : lines(dir)) {
            DeletionLogLine.Parsed parsed = line().parse(text);
            if (!parsed.isValid()) {
                throw new AssertionError("서명이 맞지 않는 줄: " + parsed.problem());
            }
            records.add(parsed.record());
        }
        return records;
    }

    static List<String> lines(Path dir) {
        if (!Files.isDirectory(dir)) {
            return List.of();
        }
        List<String> lines = new ArrayList<>();
        try {
            for (Path file : DeletionLogFiles.list(dir)) {
                lines.addAll(Files.readAllLines(file, StandardCharsets.UTF_8));
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return lines;
    }

    private static Path tempDir(String prefix) {
        try {
            return Files.createTempDirectory(prefix);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
