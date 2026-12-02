package app.accountbook.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/**
 * 보안 감사 기록(#567)의 클라이언트 IP. 앞의 프록시(deploy/Caddyfile)는 받은 X-Forwarded-For를 지우고 클라이언트 IP 하나로 다시
 * 쓴다. 그래서 연결한 쪽이 루프백이나 사설 대역(믿는 앞 주소)이고 그 헤더가 IP 하나일 때만 헤더 값을 쓰고, 아니면 연결한 쪽의
 * 주소를 쓴다. 헤더 값으로 DNS를 찾지 않는다. DB와 스프링 없이 본다.
 */
class ForwardedClientAddressTest {

    private static final String CLIENT = "198.51.100.7";

    @AfterEach
    void unbind() {
        RequestContextHolder.resetRequestAttributes();
    }

    @ParameterizedTest
    @ValueSource(strings = {"127.0.0.1", "127.255.0.9", "0:0:0:0:0:0:0:1", "10.0.0.1", "10.255.255.255", "172.16.0.1",
            "172.31.255.255", "192.168.0.1", "192.168.255.254", "fd00:0:0:0:0:0:0:1", "fc12:0:0:0:0:0:0:9"})
    void 믿는_앞_주소가_보낸_헤더의_IP를_쓴다(String peer) {
        assertThat(ForwardedClientAddress.resolve(peer, List.of(CLIENT))).isEqualTo(CLIENT);
    }

    @ParameterizedTest
    @ValueSource(strings = {"203.0.113.5", "172.15.255.255", "172.32.0.1", "192.169.0.1", "11.0.0.1", "169.254.0.1",
            "100.64.0.1", "2001:db8:0:0:0:0:0:1", "fe80:0:0:0:0:0:0:1", "fec0:0:0:0:0:0:0:1"})
    void 믿지_않는_주소가_보낸_헤더는_보지_않는다(String peer) {
        assertThat(ForwardedClientAddress.resolve(peer, List.of(CLIENT))).isEqualTo(peer);
    }

    @Test
    void 헤더가_없으면_연결한_쪽의_주소다() {
        assertThat(ForwardedClientAddress.resolve("127.0.0.1", List.of())).isEqualTo("127.0.0.1");
        assertThat(ForwardedClientAddress.resolve("203.0.113.5", List.of())).isEqualTo("203.0.113.5");
    }

    @Test
    void 헤더가_여럿이면_연결한_쪽의_주소다() {
        assertThat(ForwardedClientAddress.resolve("10.0.0.2", List.of(CLIENT, "203.0.113.9"))).isEqualTo("10.0.0.2");
        assertThat(ForwardedClientAddress.resolve("10.0.0.2", List.of(CLIENT, CLIENT))).isEqualTo("10.0.0.2");
    }

    @ParameterizedTest
    @ValueSource(strings = {"198.51.100.7, 203.0.113.9", "198.51.100.7,203.0.113.9", "", " ", "unknown", "localhost",
            "example.com", "abc", "1.2.3", "1.2.3.4.5", "256.1.1.1", "01.2.3.4", "1.2.3.4:443", "[2001:db8::1]",
            "fe80::1%eth0", "::ffff:zz", ".:1", "2001:db8::1::2", "１.２.３.４", "198.51.100.7\n", "for=198.51.100.7"})
    void 헤더가_IP_하나가_아니면_연결한_쪽의_주소다(String forwarded) {
        assertThat(ForwardedClientAddress.resolve("10.0.0.2", List.of(forwarded))).isEqualTo("10.0.0.2");
    }

    @Test
    void IPv6은_같은_모양으로_적는다() {
        assertThat(ForwardedClientAddress.resolve("172.20.0.1", List.of("2001:DB8::1")))
                .isEqualTo("2001:db8:0:0:0:0:0:1");
        assertThat(ForwardedClientAddress.resolve("172.20.0.1", List.of("::ffff:198.51.100.7"))).isEqualTo(CLIENT);
    }

    @Test
    void 연결한_쪽의_주소가_IP가_아니면_없다() {
        assertThat(ForwardedClientAddress.resolve("example.com", List.of(CLIENT))).isNull();
        assertThat(ForwardedClientAddress.resolve(null, List.of(CLIENT))).isNull();
    }

    @Test
    void 지금_요청의_주소를_읽고_요청_밖에서는_없다() {
        ForwardedClientAddress address = new ForwardedClientAddress();
        assertThat(address.current()).isNull();

        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr("172.18.0.3");
        request.addHeader("X-Forwarded-For", CLIENT);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));

        assertThat(address.current()).isEqualTo(CLIENT);
    }
}
