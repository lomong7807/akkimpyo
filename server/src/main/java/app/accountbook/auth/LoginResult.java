package app.accountbook.auth;

/**
 * 로그인의 결과(F-009). 토큰과 이 로그인이 탈퇴 유예를 취소했는가(F-019, #505). 취소는 그 로그인 한 번만 참이다.
 * 토큰의 값은 {@link LoginTokens#toString()}이 가린다.
 */
public record LoginResult(LoginTokens tokens, boolean withdrawalCancelled) {
}
