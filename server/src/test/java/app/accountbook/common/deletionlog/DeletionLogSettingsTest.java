package app.accountbook.common.deletionlog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import app.accountbook.support.CapturedLogs;
import app.accountbook.support.TestAccessTokens;
import ch.qos.logback.classic.Level;
import java.io.IOException;
import java.nio.file.FileSystems;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.Base64;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.env.MockEnvironment;

/**
 * 삭제 기록의 설정(#140). 기본은 꺼져 있고 WARN만 남긴다. 켜면 서명 키와 디렉터리가 없을 때 뜨지 않는다. 오류의 문구에는 변수
 * 이름만 있고 값은 없다. 스프링 컨텍스트 없이 설정 객체를 직접 만든다.
 */
class DeletionLogSettingsTest {

    @TempDir Path temp;

    @Test
    void 기본은_꺼져_있고_기동할_때_WARN을_남긴다() {
        try (CapturedLogs logs = CapturedLogs.start()) {
            DeletionLogSettings settings = new DeletionLogSettings(new MockEnvironment());

            assertThat(settings.enabled()).isFalse();
            assertThat(settings.retentionDays()).isEqualTo(40);
            assertThat(logs.events()).anySatisfy(event -> {
                assertThat(event.getLevel()).isEqualTo(Level.WARN);
                assertThat(event.getFormattedMessage()).contains("삭제 기록이 꺼져 있다", "DELETION_LOG_ENABLED");
            });
        }
    }

    /** compose는 없는 변수를 빈 글자로 넘긴다. 꺼져 있으면 키와 디렉터리를 보지 않는다. */
    @ParameterizedTest
    @ValueSource(strings = {"", " ", "false", "FALSE"})
    void 비었거나_false면_꺼져_있고_키와_디렉터리가_없어도_뜬다(String value) {
        DeletionLogSettings settings = new DeletionLogSettings(new MockEnvironment()
                .withProperty("DELETION_LOG_ENABLED", value));

        assertThat(settings.enabled()).isFalse();
        assertThat(settings.line()).isNull();
    }

    @ParameterizedTest
    @ValueSource(strings = {"yes", "1", "on"})
    void true나_false가_아니면_뜨지_않는다(String value) {
        assertThatThrownBy(() -> new DeletionLogSettings(new MockEnvironment()
                .withProperty("DELETION_LOG_ENABLED", value)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("DELETION_LOG_ENABLED");
    }

    @Test
    void 켜고_키와_디렉터리를_주면_켜진다() {
        DeletionLogSettings settings = enabled().withKey().withProperty("DELETION_LOG_DIR", temp.toString()).build();

        assertThat(settings.enabled()).isTrue();
        assertThat(settings.dir()).isEqualTo(temp);
        assertThat(settings.line()).isNotNull();
    }

    /** 짧은 키, Base64가 아닌 키, 빈 키. 문구에 넣은 값이 나오지 않는다. */
    @ParameterizedTest
    @ValueSource(strings = {"", "c2hvcnQta2V5", "not base64 secret value!!"})
    void 켜고_서명_키가_없거나_32바이트보다_짧으면_뜨지_않고_값을_알리지_않는다(String key) {
        Builder builder = enabled().withProperty("DELETION_LOG_DIR", temp.toString());
        if (!key.isEmpty()) {
            builder.withProperty("DELETION_LOG_SIGNING_KEY", key);
        }

        assertThatThrownBy(builder::build)
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("DELETION_LOG_SIGNING_KEY")
                .satisfies(e -> assertThat(e.getMessage()).doesNotContain("c2hvcnQta2V5", "secret"))
                .hasNoCause();
    }

    @Test
    void 켜고_31바이트_키면_뜨지_않는다() {
        Builder builder = enabled().withProperty("DELETION_LOG_DIR", temp.toString())
                .withProperty("DELETION_LOG_SIGNING_KEY", Base64.getEncoder().encodeToString(new byte[31]));

        assertThatThrownBy(builder::build).hasMessageContaining("DELETION_LOG_SIGNING_KEY");
    }

    @ParameterizedTest
    @ValueSource(strings = {"", " ", "relative/deletion-log"})
    void 켜고_디렉터리가_없거나_절대_경로가_아니면_뜨지_않는다(String dir) {
        Builder builder = enabled().withKey();
        if (!dir.isEmpty()) {
            builder.withProperty("DELETION_LOG_DIR", dir);
        }

        assertThatThrownBy(builder::build)
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("DELETION_LOG_DIR");
    }

    @Test
    void 켜고_디렉터리_자리에_파일이_있으면_뜨지_않는다() throws IOException {
        Path file = Files.createFile(temp.resolve("not-a-dir"));

        assertThatThrownBy(() -> enabled().withKey().withProperty("DELETION_LOG_DIR", file.toString()).build())
                .hasMessageContaining("DELETION_LOG_DIR");
    }

    /** 기록에는 탈퇴한 사람의 사용자 id가 있다. 서버의 다른 사용자가 읽지 못하게 주인만 쓴다. */
    @Test
    void 없는_디렉터리는_주인만_쓰는_권한으로_만든다() throws IOException {
        assumeTrue(FileSystems.getDefault().supportedFileAttributeViews().contains("posix"));
        Path dir = temp.resolve("a/deletion-log");

        enabled().withKey().withProperty("DELETION_LOG_DIR", dir.toString()).build();

        assertThat(PosixFilePermissions.toString(Files.getPosixFilePermissions(dir))).isEqualTo("rwx------");
    }

    @Test
    void 보관_일수는_설정으로_바꾼다() {
        assertThat(new DeletionLogSettings(new MockEnvironment().withProperty("DELETION_LOG_RETENTION_DAYS", "45"))
                .retentionDays()).isEqualTo(45);
        assertThat(new DeletionLogSettings(new MockEnvironment().withProperty("DELETION_LOG_RETENTION_DAYS", "2"))
                .retentionDays()).isEqualTo(2);
        assertThat(new DeletionLogSettings(new MockEnvironment().withProperty("DELETION_LOG_RETENTION_DAYS", ""))
                .retentionDays()).isEqualTo(40);
    }

    @ParameterizedTest
    @ValueSource(strings = {"1", "0", "-1", "40d", "forty"})
    void 보관_일수가_2_이상의_정수가_아니면_뜨지_않는다(String days) {
        assertThatThrownBy(() -> new DeletionLogSettings(new MockEnvironment()
                .withProperty("DELETION_LOG_RETENTION_DAYS", days)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("DELETION_LOG_RETENTION_DAYS");
    }

    private static Builder enabled() {
        return new Builder().withProperty("DELETION_LOG_ENABLED", "true");
    }

    private static final class Builder {

        private final MockEnvironment environment = new MockEnvironment();

        Builder withProperty(String name, String value) {
            environment.setProperty(name, value);
            return this;
        }

        Builder withKey() {
            return withProperty("DELETION_LOG_SIGNING_KEY",
                    Base64.getEncoder().encodeToString(TestAccessTokens.randomKey(32)));
        }

        DeletionLogSettings build() {
            return new DeletionLogSettings(environment);
        }
    }
}
