package app.accountbook.auth;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.support.CapturedLogs;
import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

/**
 * 비밀번호 재설정 메일의 구현과 프로파일(#503). local 프로파일은 링크를 콘솔에 찍고, 그 밖(운영의 프로파일 없음 포함)은 아무것도
 * 보내지 않고 세기만 한다. 링크를 찍는 구현은 local이 아니면 빈이 되지 않는다. 실제 메일 발송은 정하지 않았다. DB 없이 본다.
 */
class PasswordResetMailerTest {

    private static final String ADDRESS = "marker-mail@example.com";
    private static final String LINK = "https://app.example.com/password-reset/new#token=" + "A".repeat(43);

    private final ApplicationContextRunner runner =
            new ApplicationContextRunner().withUserConfiguration(PasswordResetMailConfig.class);

    @Test
    void 콘솔_메일은_링크만_표준_출력에_찍고_주소와_로그는_남기지_않는다() {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ConsolePasswordResetMailer mailer = new ConsolePasswordResetMailer(new PrintStream(out, true, UTF_8));

        try (CapturedLogs logs = CapturedLogs.start()) {
            mailer.send(ADDRESS, LINK);

            assertThat(logs.events()).isEmpty();
        }
        assertThat(out.toString(UTF_8)).isEqualTo("[local] 비밀번호 재설정 링크: " + LINK + System.lineSeparator())
                .doesNotContain(ADDRESS);
    }

    @Test
    void 세는_메일은_보내지도_찍지도_로그를_남기지도_않고_센다() {
        CountingPasswordResetMailer mailer = new CountingPasswordResetMailer();
        PrintStream original = System.out;
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (CapturedLogs logs = CapturedLogs.start()) {
            System.setOut(new PrintStream(out, true, UTF_8));
            mailer.send(ADDRESS, LINK);
            mailer.send(ADDRESS, LINK);

            assertThat(logs.events()).isEmpty();
        } finally {
            System.setOut(original);
        }
        assertThat(mailer.sent()).isEqualTo(2);
        assertThat(out.size()).isZero();
    }

    @Test
    void 프로파일이_없으면_세는_메일이고_링크를_찍는_메일은_없다() {
        runner.run(context -> {
            assertThat(context).hasNotFailed().hasSingleBean(PasswordResetMailer.class)
                    .doesNotHaveBean(ConsolePasswordResetMailer.class);
            assertThat(context.getBean(PasswordResetMailer.class)).isExactlyInstanceOf(CountingPasswordResetMailer.class);
        });
    }

    @ParameterizedTest
    @ValueSource(strings = {"prod", "demo", "locals"})
    void local이_아닌_프로파일도_세는_메일이다(String profile) {
        runner.withPropertyValues("spring.profiles.active=" + profile).run(context -> {
            assertThat(context).hasNotFailed().hasSingleBean(PasswordResetMailer.class)
                    .doesNotHaveBean(ConsolePasswordResetMailer.class);
            assertThat(context.getBean(PasswordResetMailer.class)).isExactlyInstanceOf(CountingPasswordResetMailer.class);
        });
    }

    @Test
    void local_프로파일이면_링크를_콘솔에_찍는_메일이다() {
        runner.withPropertyValues("spring.profiles.active=local").run(context -> {
            assertThat(context).hasNotFailed().hasSingleBean(PasswordResetMailer.class)
                    .doesNotHaveBean(CountingPasswordResetMailer.class);
            assertThat(context.getBean(PasswordResetMailer.class)).isExactlyInstanceOf(ConsolePasswordResetMailer.class);
        });
    }
}
