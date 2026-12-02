package app.accountbook.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

/** 초대 추측을 세는 IP 단위와 Retry-After 계산(#617). 횟수와 막기는 InviteGuessHttpTest가 본다. */
class InviteGuessGuardTest {

    private static final Instant NOW = Instant.parse("2026-12-02T03:00:00Z");

    /** IPv4는 주소 하나, IPv6는 앞 64비트다. IPv4를 담은 IPv6는 IPv4이고 범위 표시(%)는 버린다. */
    @ParameterizedTest
    @CsvSource({
            "203.0.113.7, 203.0.113.7/32",
            "127.0.0.1, 127.0.0.1/32",
            "2001:db8:1:2:3:4:5:6, 2001:db8:1:2:0:0:0:0/64",
            "2001:DB8:1:2::ffff, 2001:db8:1:2:0:0:0:0/64",
            "2001:db8::1, 2001:db8:0:0:0:0:0:0/64",
            "::1, 0:0:0:0:0:0:0:0/64",
            "fe80::1%eth0, fe80:0:0:0:0:0:0:0/64",
            "::ffff:198.51.100.9, 198.51.100.9/32",
    })
    void IPv4는_주소_하나_IPv6는_64비트_대역이다(String address, String key) {
        assertThat(InviteGuessGuard.ipKey(address)).isEqualTo(key);
    }

    /** IP 글자가 아니면 세지 않는다. 이름은 찾지 않는다. */
    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"localhost", "example.com", "1.2.3", "1.2.3.4.5", "999.1.1.1", "256.0.0.1", "01.2.3.4", "1.2.3.4/32", "::g", "%eth0"})
    void IP_글자가_아니면_null이다(String address) {
        assertThat(InviteGuessGuard.ipKey(address)).isNull();
    }

    /** 남은 시간을 초로 올림하고 적어도 1초다. */
    @ParameterizedTest
    @CsvSource({"0, 3600", "1, 3600", "999, 3600", "1000, 3599", "3599999, 1", "3600000, 1", "3600500, 1"})
    void Retry_After는_남은_초를_올림한다(long elapsedMillis, long seconds) {
        assertThat(InviteGuessGuard.retryAfterSeconds(NOW.plusMillis(elapsedMillis), NOW.plusSeconds(3600)))
                .isEqualTo(seconds);
    }
}
