package app.accountbook.api;

import app.accountbook.auth.AccessTokenVerifier;
import app.accountbook.auth.SecurityAudit;
import jakarta.servlet.DispatcherType;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.AnonymousAuthenticationFilter;
import org.springframework.security.web.firewall.HttpFirewall;
import org.springframework.security.web.firewall.StrictHttpFirewall;
import org.springframework.security.web.header.HeaderWriterFilter;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.security.web.util.matcher.RequestMatcher;

/**
 * 접근 제한(#12, ADR 001). 공개 주소의 목록에 없는 요청은 있는 주소든 없는 주소든 유효한 access token이 있어야 한다.
 * 장부마다의 권한은 여기서 보지 않는다. 웹 서버로 뜰 때만 쓴다. 삭제 기록을 다시 적용하는 명령(#140)은 웹 없이 떠서 요청을 받지 않는다.
 */
@Configuration(proxyBeanMethods = false)
@ConditionalOnWebApplication
class SecurityConfig {

    /** 401에 적는 인증 방식. RFC 6750 3절: Bearer 뒤에 값이 하나는 있어야 한다. */
    static final String CHALLENGE = "Bearer realm=\"account-book\"";

    /** 토큰 없이 열리는 주소. 메서드와 경로를 글자 그대로 적는다(별표를 쓰지 않는다). 더할 때는 security 검토를 받는다. */
    static final RequestMatcher[] PUBLIC = {
            PathPatternRequestMatcher.pathPattern(HttpMethod.GET, "/actuator/health"),
            PathPatternRequestMatcher.pathPattern(HttpMethod.POST, "/api/v1/auth/login"),
            PathPatternRequestMatcher.pathPattern(HttpMethod.POST, "/api/v1/auth/signup"),
            // refresh 쿠키로 인증한다(ADR 001 결정 3). 만료된 access token이 같이 와도 열린다.
            PathPatternRequestMatcher.pathPattern(HttpMethod.POST, "/api/v1/auth/refresh"),
            // refresh 쿠키로만 처리한다(ADR 001 결정 3). 만료되거나 틀린 access token이 같이 와도 열린다(#28).
            PathPatternRequestMatcher.pathPattern(HttpMethod.POST, "/api/v1/auth/logout"),
            // 비밀번호를 잊은 사람이 로그인 전에 부른다(#503). 가입 여부와 무관하게 같은 202라 무엇이 있는지 알려 주지 않는다.
            PathPatternRequestMatcher.pathPattern(HttpMethod.POST, "/api/v1/auth/password-reset"),
            // 메일의 링크로 연 사람이 로그인 전에 부른다(#507). 링크의 토큰으로만 처리하고, 쓸 수 없는 토큰은 이유와 무관하게 같은 409다.
            PathPatternRequestMatcher.pathPattern(HttpMethod.POST, "/api/v1/auth/password-reset/check"),
            PathPatternRequestMatcher.pathPattern(HttpMethod.POST, "/api/v1/auth/password-reset/confirm"),
            // 초대 링크를 연 사람이 로그인 전에 부른다(#617, ADR 009 결정 7, A-07). 토큰으로 보기만 로그인 없이 되고 코드로 보기는
            // 컨트롤러가 401로 막는다. 찾지 못한 요청은 IP별로 세어 막는다(InviteGuessGuard). 참여(accept)는 열지 않는다.
            PathPatternRequestMatcher.pathPattern(HttpMethod.POST, "/api/v1/invites/lookup"),
    };

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http, AccessTokenVerifier verifier, WebOrigin webOrigin,
                                            SecurityAudit audit) {
        return http
                .authorizeHttpRequests(requests -> requests
                        // 오류 응답을 그리는 전달이다. 밖에서 직접 부른 /error는 여기에 들지 않는다.
                        .dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                        .requestMatchers(PUBLIC).permitAll()
                        .anyRequest().authenticated())
                // 토큰 확인(사용자 조회)보다 먼저 거절한다.
                .addFilterAfter(new AuthRequestFilter(webOrigin, audit), HeaderWriterFilter.class)
                .addFilterBefore(new AccessTokenFilter(verifier), AnonymousAuthenticationFilter.class)
                .exceptionHandling(handling -> handling.authenticationEntryPoint(SecurityConfig::unauthenticated))
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                // 캐시하지 말라는 것만 붙인다. HSTS와 나머지 보안 헤더는 프록시 한 곳에서 붙인다(ADR 005 결정 6).
                .headers(headers -> headers.defaultsDisabled().cacheControl(Customizer.withDefaults()))
                // 세션이 없다. 쿠키로 인증하는 요청의 방어는 출처 검사다(ADR 001 결정 5).
                .csrf(AbstractHttpConfigurer::disable)
                .logout(AbstractHttpConfigurer::disable)
                .build();
    }

    /**
     * 기본 방화벽에서 헤더 값의 글자 검사만 뺀다. 줄바꿈과 NUL 같은 제어 문자는 Tomcat이 먼저 거절한다.
     * 켜 두면 컨트롤러나 /error가 헤더를 읽는 도중에 값이 든 예외가 나서 값이 로그에 남거나(Origin) 본문이 빈 400이 나간다(Accept).
     */
    @Bean
    HttpFirewall httpFirewall() {
        StrictHttpFirewall firewall = new StrictHttpFirewall();
        firewall.setAllowedHeaderValues(value -> true);
        return firewall;
    }

    /** 이유를 나누지 않는다. 본문은 {@link ApiErrorController}가 쓴다. */
    private static void unauthenticated(HttpServletRequest request, HttpServletResponse response,
                                        AuthenticationException e) throws IOException {
        response.setHeader(HttpHeaders.WWW_AUTHENTICATE, CHALLENGE);
        response.sendError(HttpServletResponse.SC_UNAUTHORIZED);
    }
}
