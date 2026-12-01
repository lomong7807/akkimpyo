package app.accountbook.api;

/**
 * 로그인의 응답 본문(F-009, #505). {@code withdrawalCancelled}는 늘 있고, 이 로그인이 탈퇴 유예를 취소한 응답에서만 참이다.
 * 가입과 갱신은 {@link AccessTokenResponse}를 그대로 쓴다.
 */
record LoginResponse(String accessToken, boolean withdrawalCancelled) {

    /** 스프링이 응답 객체를 로그에 남길 때 토큰이 나가지 않게 한다. */
    @Override
    public String toString() {
        return "LoginResponse[]";
    }
}
