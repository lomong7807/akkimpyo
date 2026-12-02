package app.accountbook.user;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

/**
 * 보안 감사 기록의 이메일 해시(#567). 가입과 같은 방식(P-101: 앞뒤 공백, 소문자)으로 맞춘 이메일의 SHA-256 16진수다. 맞춘
 * 이메일은 출력 가능한 ASCII뿐이라 NFKC로 맞춰도 같다. 이메일 모양이 아닌 입력(이메일 칸에 잘못 넣은 비밀번호일 수 있다)과
 * 가입이 받지 않는 글자(전각, 켈빈 기호)는 해시하지 않는다. DB 없이 본다.
 */
class EmailHashTest {

    /** {@code printf '%s' 'marker-hash@example.com' | shasum -a 256}. */
    private static final String HASH = "a0a536425b40b726765da2d3ace21d7f80172b04d9dfff7f3a0f27e1b0791534";

    @Test
    void 맞춘_이메일의_SHA_256_16진수_64자다() {
        assertThat(EmailHash.of("marker-hash@example.com")).contains(HASH);
    }

    @ParameterizedTest
    @ValueSource(strings = {"Marker-Hash@Example.COM", " marker-hash@example.com\t\n", "MARKER-HASH@EXAMPLE.COM\r\f"})
    void 대소문자와_앞뒤_공백이_달라도_같은_해시다(String email) {
        assertThat(EmailHash.of(email)).contains(HASH);
    }

    @Test
    void 다른_이메일은_다른_해시이고_해시에_이메일이_들어_있지_않다() {
        String other = EmailHash.of("marker-hash2@example.com").orElseThrow();
        assertThat(other).isNotEqualTo(HASH).matches("[0-9a-f]{64}").doesNotContain("marker", "example");
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {" ", "marker-Password1", "marker@hash@example.com", "@example.com", "marker-hash@",
            "비밀번호@example.com", "marker hash@example.com"})
    void 이메일_모양이_아니면_해시하지_않는다(String input) {
        assertThat(EmailHash.of(input)).isEmpty();
    }

    @Test
    void 가입_상한보다_길면_해시하지_않는다() {
        String local = "a".repeat(User.EMAIL_MAX_LENGTH);

        assertThat(EmailHash.of(local + "@example.com")).isEmpty();
    }
}
