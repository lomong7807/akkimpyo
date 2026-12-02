package app.accountbook.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

import app.accountbook.support.CapturedLogs;
import app.accountbook.support.SignedInUser;
import app.accountbook.support.StoppedClockConfig.StoppedClock;
import app.accountbook.support.TestAccessTokens;
import app.accountbook.user.LoginCheck;
import app.accountbook.user.LoginLock;
import app.accountbook.user.PasswordCheck;
import app.accountbook.user.UserService;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionTemplate;

/** 로그인: user가 확인하고 auth가 토큰을 발급한다(#12, ADR 004 결정 6). 계열과 잠금은 LoginRaceTest와 RefreshTest가 본다. */
class LoginServiceTest {

    private static final Instant NOW = Instant.parse("2030-01-01T00:00:00Z");
    private static final String EMAIL = "marker-user@example.com";
    private static final String PASSWORD = "marker-Password1";

    private final StoppedClock clock = new StoppedClock();
    private final AccessTokenKey key = new AccessTokenKey(
            new MockEnvironment().withProperty("ACCESS_TOKEN_SIGNING_KEY", TestAccessTokens.encodedKey()));
    private final UserService users = mock();
    private final RefreshTokenService refreshTokens = mock();
    private final TransactionTemplate transactions = mock();
    private final SecurityAudit audit = mock();
    private final LoginService service =
            new LoginService(users, new AccessTokenIssuer(key, clock), refreshTokens, transactions, audit);

    @BeforeEach
    void setUp() {
        clock.stopAt(NOW);
        when(users.isActive(SignedInUser.ID)).thenReturn(true);
        when(transactions.execute(any()))
                .thenAnswer(call -> call.<TransactionCallback<?>>getArgument(0).doInTransaction(null));
    }

    @Test
    void 맞으면_그_사용자의_토큰을_주고_사용자_id로_한_줄_남긴다() {
        PasswordCheck check = passwordChecked(LoginLock.ACTIVE);

        try (CapturedLogs logs = CapturedLogs.start()) {
            LoginResult result = service.login(EMAIL, PASSWORD, null);

            assertThat(new AccessTokenVerifier(key, clock, users).verify(result.tokens().accessToken()))
                    .contains(SignedInUser.ID);
            assertThat(result.withdrawalCancelled()).isFalse();
            assertThat(mine(logs)).singleElement().satisfies(event -> {
                assertThat(event.getLevel()).isEqualTo(Level.INFO);
                assertThat(event.getFormattedMessage()).isEqualTo("로그인 성공: 사용자 " + SignedInUser.ID);
            });
            assertThat(logs.text()).doesNotContain("marker", "eyJ");
            assertThat(result.toString()).doesNotContain("marker", "eyJ");
        }
        verify(users).lockForLogin(check);
        verifyNoInteractions(audit);
    }

    /** 잠근 뒤에 user가 탈퇴 유예를 취소했다고 답하면 그대로 알린다(#505). 취소는 user가 로그로 남긴다. */
    @Test
    void 잠근_뒤에_탈퇴를_취소했으면_토큰과_함께_알린다() {
        passwordChecked(LoginLock.WITHDRAWAL_CANCELLED);

        LoginResult result = service.login(EMAIL, PASSWORD, null);

        assertThat(result.withdrawalCancelled()).isTrue();
        assertThat(result.tokens().refreshToken().userId()).isEqualTo(SignedInUser.ID);
        verify(audit).record(SecurityAuditKind.WITHDRAWAL_CANCEL, SecurityAuditOutcome.SUCCEEDED, EMAIL);
        verifyNoMoreInteractions(audit);
    }

    /** 확인한 뒤 비밀번호가 바뀌었으면 틀린 비밀번호와 같은 예외이고 계열을 만들거나 폐기하지 않는다(ADR 001 결정 7). */
    @Test
    void 잠근_뒤에_비밀번호가_바뀌었으면_예외이고_계열을_만들지_않는다() {
        passwordChecked(LoginLock.PASSWORD_CHANGED);

        assertThatThrownBy(() -> service.login(EMAIL, PASSWORD, "marker-cookie"))
                .isInstanceOf(InvalidCredentialsException.class);
        verify(refreshTokens, never()).issue(any());
        verify(refreshTokens, never()).revokeFamily(any());
        verify(audit).record(SecurityAuditKind.LOGIN_FAILURE, SecurityAuditOutcome.PASSWORD_CHANGED, EMAIL);
        verifyNoMoreInteractions(audit);
    }

    @Test
    void 맞지_않으면_예외이고_입력한_값이_들어_있지_않으며_아무것도_폐기하지_않는다() {
        when(users.checkLogin(any(), any())).thenReturn(new LoginCheck(null, LoginCheck.Failure.WRONG_PASSWORD));

        try (CapturedLogs logs = CapturedLogs.start()) {
            Throwable thrown = catchThrowable(() -> service.login(EMAIL, PASSWORD, "marker-cookie"));

            assertThat(thrown).isInstanceOf(InvalidCredentialsException.class);
            assertThat(thrown.toString()).doesNotContain("marker");
            // 실패는 사용자를 아는 user가 남긴다.
            assertThat(mine(logs)).isEmpty();
        }
        verify(users).checkLogin(EMAIL, PASSWORD);
        verify(users, never()).lockForLogin(any());
        verifyNoInteractions(refreshTokens);
        verify(audit).record(SecurityAuditKind.LOGIN_FAILURE, SecurityAuditOutcome.WRONG_PASSWORD, EMAIL);
        verifyNoMoreInteractions(audit);
    }

    @Test
    void user의_예외는_그대로_나간다() {
        when(users.checkLogin(any(), any())).thenThrow(new IllegalStateException("DB에 닿지 못함"));

        assertThatThrownBy(() -> service.login(EMAIL, PASSWORD, null)).isInstanceOf(IllegalStateException.class);
        verifyNoInteractions(audit);
    }

    /** 같은 이름의 refresh 쿠키가 여럿인 로그아웃(#320). 같은 값은 한 번만 폐기한다. */
    @Test
    void 로그아웃은_받은_값마다_그_계열을_폐기한다() {
        service.logout(List.of("marker-a", "marker-b", "marker-a"));

        verify(refreshTokens).revokeFamily("marker-a");
        verify(refreshTokens).revokeFamily("marker-b");
        verifyNoMoreInteractions(refreshTokens);
    }

    /** 실패를 삼키면 화면이 로그아웃됐다고 보고 계열이 남는다. 나머지를 폐기한 뒤 처음 실패를 던진다(#320). */
    @Test
    void 로그아웃은_한_값의_폐기가_실패해도_나머지를_폐기하고_그_실패를_던진다() {
        IllegalStateException first = new IllegalStateException("DB에 닿지 못함 a");
        IllegalStateException second = new IllegalStateException("DB에 닿지 못함 c");
        doThrow(first).when(refreshTokens).revokeFamily("marker-a");
        doThrow(second).when(refreshTokens).revokeFamily("marker-c");

        Throwable thrown = catchThrowable(() -> service.logout(List.of("marker-a", "marker-b", "marker-c")));

        assertThat(thrown).isSameAs(first);
        assertThat(thrown.getSuppressed()).containsExactly(second);
        verify(refreshTokens).revokeFamily("marker-b");
        verify(refreshTokens).revokeFamily("marker-c");
    }

    @Test
    void 쿠키가_없는_로그아웃은_아무것도_하지_않는다() {
        service.logout(List.of());

        verifyNoInteractions(refreshTokens);
    }

    /** 비밀번호가 맞고, 계열을 만드는 트랜잭션에서 user가 lock으로 답한다. */
    private PasswordCheck passwordChecked(LoginLock lock) {
        PasswordCheck check = mock();
        when(check.userId()).thenReturn(SignedInUser.ID);
        when(users.checkLogin(EMAIL, PASSWORD)).thenReturn(new LoginCheck(check, null));
        when(users.lockForLogin(check)).thenReturn(lock);
        when(refreshTokens.issue(SignedInUser.ID))
                .thenReturn(new IssuedRefreshToken("marker-refresh", SignedInUser.ID, NOW.plusSeconds(60)));
        return check;
    }

    private static List<ILoggingEvent> mine(CapturedLogs logs) {
        return logs.events().stream()
                .filter(event -> event.getThreadName().equals(Thread.currentThread().getName()))
                .toList();
    }
}
