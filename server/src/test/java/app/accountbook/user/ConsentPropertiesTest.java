package app.accountbook.user;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.SystemEnvironmentPropertySource;

/** 지금 이용약관과 개인정보 처리방침의 버전 설정(#504, P-112). 기본값이 없고, 없거나 잘못된 값이면 서버가 뜨지 않는다. DB 없이 돈다. */
class ConsentPropertiesTest {

    private static final String TERMS = "accountbook.consent.terms-version";
    private static final String PRIVACY = "accountbook.consent.privacy-version";

    private final ApplicationContextRunner runner =
            new ApplicationContextRunner().withUserConfiguration(ConsentConfig.class);

    @Test
    void versionsAreReadFromProperties() {
        runner.withPropertyValues(TERMS + "=2026-12-01", PRIVACY + "=2026-12-02")
                .run(context -> assertThat(context.getBean(ConsentProperties.class))
                        .isEqualTo(new ConsentProperties("2026-12-01", "2026-12-02")));
    }

    /** 첫 줄이 운영 app.env에 넣을 이름이다(devops에 전달). 대시를 뺀 스프링의 기본 꼴도 읽힌다. */
    @ParameterizedTest
    @CsvSource({"ACCOUNTBOOK_CONSENT_TERMS_VERSION, ACCOUNTBOOK_CONSENT_PRIVACY_VERSION",
            "ACCOUNTBOOK_CONSENT_TERMSVERSION, ACCOUNTBOOK_CONSENT_PRIVACYVERSION"})
    void versionsAreReadFromEnvironmentVariables(String termsVariable, String privacyVariable) {
        Map<String, Object> variables = Map.of(termsVariable, "2026-12-01", privacyVariable, "2026-12-02");
        runner.withInitializer(context -> context.getEnvironment().getPropertySources()
                        .addFirst(new SystemEnvironmentPropertySource("test-systemEnvironment", variables)))
                .run(context -> assertThat(context.getBean(ConsentProperties.class))
                        .isEqualTo(new ConsentProperties("2026-12-01", "2026-12-02")));
    }

    @Test
    void noVersionsFailStartup() {
        runner.run(context -> assertThat(context).hasFailed());
    }

    @ParameterizedTest
    @ValueSource(strings = {TERMS, PRIVACY})
    void oneMissingVersionFailsStartupAndNamesTheSetting(String missing) {
        Map<String, Object> settings = Stream.of(TERMS, PRIVACY).filter(name -> !name.equals(missing))
                .collect(Collectors.toMap(name -> name, name -> "2026-12-01"));
        withExactly(settings).run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure()).rootCause().hasMessageContaining(missing);
        });
    }

    static Stream<String> invalidVersions() {
        return Stream.of("", " ", "\t", "　", " 2026-12-01", "2026-12-01 ",
                "가".repeat(ConsentProperties.VERSION_MAX_LENGTH + 1));
    }

    /** 문구에 값은 넣지 않고 설정 이름만 넣는다. */
    @ParameterizedTest
    @MethodSource("invalidVersions")
    void invalidVersionFailsStartup(String version) {
        withExactly(Map.of(TERMS, "2026-12-01", PRIVACY, version)).run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure()).rootCause().hasMessageContaining(PRIVACY);
        });
        withExactly(Map.of(TERMS, version, PRIVACY, "2026-12-01")).run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure()).rootCause().hasMessageContaining(TERMS);
        });
    }

    /** 상한은 DB의 char_length처럼 글자(코드 포인트)로 센다. */
    @Test
    void longestVersionIsAllowed() {
        String longest = "😀".repeat(ConsentProperties.VERSION_MAX_LENGTH);
        withExactly(Map.of(TERMS, longest, PRIVACY, "a"))
                .run(context -> assertThat(context.getBean(ConsentProperties.class).termsVersion()).isEqualTo(longest));
    }

    /** 앞뒤 공백을 다듬지 않고 그대로 넣는다. */
    private ApplicationContextRunner withExactly(Map<String, Object> settings) {
        return runner.withInitializer(context -> context.getEnvironment().getPropertySources()
                .addFirst(new MapPropertySource("test-settings", settings)));
    }
}
