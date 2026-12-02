package app.accountbook.api;

/**
 * 로그인 없이 열린 경로에서 로그인이 있어야 하는 요청을 받았다(코드로 초대 보기, #617). 401 {@code UNAUTHENTICATED}로 답한다.
 * 문구는 응답에 싣지 않는다.
 */
class SignInRequiredException extends RuntimeException {

    SignInRequiredException() {
        super("sign-in required");
    }
}
