package app.accountbook.api;

import app.accountbook.auth.ClientAddress;
import jakarta.servlet.http.HttpServletRequest;
import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.Collections;
import java.util.List;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/**
 * 보안 감사 기록(#567)의 클라이언트 IP. 이 기록에서만 쓴다.
 *
 * <p>배포에서는 앞의 프록시(deploy/Caddyfile)가 받은 X-Forwarded-For를 지우고 클라이언트 IP 하나로 다시 써서 같은 호스트나
 * 사설 망에서 넘긴다. 그래서 연결한 쪽이 루프백이나 사설 대역(믿는 앞 주소)이고 그 헤더가 IP 하나일 때만 헤더 값을 쓰고,
 * 아니면(헤더가 없거나 여럿이거나 IP가 아니거나, 연결한 쪽이 공인 주소) 연결한 쪽의 주소를 쓴다. 헤더 값은 IP 글자 모양일
 * 때만 읽어 DNS를 찾지 않는다.
 */
@Component
public class ForwardedClientAddress implements ClientAddress {

    static final String HEADER = "X-Forwarded-For";

    private static final String OCTET = "(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
    private static final Pattern IPV4 = Pattern.compile(OCTET + "(\\." + OCTET + "){3}");
    /** 16진수와 ':'와 '.'뿐이고 ':'가 있는 글자. 이 모양은 InetAddress가 DNS 없이 IPv6 글자로만 읽는다. */
    private static final Pattern IPV6 = Pattern.compile("[0-9A-Fa-f:][0-9A-Fa-f:.]*");

    @Override
    public String current() {
        RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
        if (!(attributes instanceof ServletRequestAttributes servlet)) {
            return null;
        }
        HttpServletRequest request = servlet.getRequest();
        return resolve(request.getRemoteAddr(), Collections.list(request.getHeaders(HEADER)));
    }

    /**
     * 연결한 쪽의 주소와 X-Forwarded-For 값들로 클라이언트 IP를 정한다. 연결한 쪽의 주소가 IP가 아니면 null.
     *
     * @param peer         연결한 쪽의 주소({@link HttpServletRequest#getRemoteAddr()})
     * @param forwardedFor 요청의 X-Forwarded-For 헤더 값 모두. 없으면 빈 목록
     */
    static String resolve(String peer, List<String> forwardedFor) {
        InetAddress peerAddress = literal(peer);
        if (peerAddress == null) {
            return null;
        }
        if (trusted(peerAddress) && forwardedFor.size() == 1) {
            InetAddress forwarded = literal(forwardedFor.getFirst());
            if (forwarded != null) {
                return forwarded.getHostAddress();
            }
        }
        return peerAddress.getHostAddress();
    }

    /** 루프백, 사설 IPv4(10/8, 172.16/12, 192.168/16), IPv6 고유 로컬(fc00::/7). */
    private static boolean trusted(InetAddress address) {
        if (address.isLoopbackAddress()) {
            return true;
        }
        if (address instanceof Inet4Address) {
            return address.isSiteLocalAddress();
        }
        return address instanceof Inet6Address && (address.getAddress()[0] & 0xfe) == 0xfc;
    }

    /** IP 글자이면 그 주소, 아니면 null. 이름으로 보이는 글자는 InetAddress에 넘기지 않는다. */
    private static InetAddress literal(String value) {
        if (value == null || !(IPV4.matcher(value).matches() || isIpv6Shape(value))) {
            return null;
        }
        try {
            return InetAddress.getByName(value);
        } catch (UnknownHostException e) {
            return null;
        }
    }

    private static boolean isIpv6Shape(String value) {
        return value.indexOf(':') >= 0 && IPV6.matcher(value).matches();
    }
}
