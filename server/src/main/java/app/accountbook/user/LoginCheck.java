package app.accountbook.user;

/**
 * 로그인의 확인 결과(F-009, #567). 맞으면 {@link #passed()}가 있고, 아니면 {@link #failure()}가 그 이유다. 응답은 이유를 나누지
 * 않고(P-105) 보안 감사 기록만 이유를 쓴다.
 *
 * @param passed  이메일과 비밀번호가 맞았을 때 그 확인 결과. 아니면 null
 * @param failure 맞지 않았을 때 그 이유. 맞았으면 null
 */
public record LoginCheck(PasswordCheck passed, Failure failure) {

    public LoginCheck {
        if ((passed == null) == (failure == null)) {
            throw new IllegalArgumentException("확인 결과와 실패 이유 중 하나만 있어야 한다");
        }
    }

    /** 로그인 확인이 맞지 않은 이유. */
    public enum Failure {
        /** 그 이메일로 가입한 계정이 없다. 이메일 모양이 아닌 입력도 여기다. */
        NO_ACCOUNT,
        /** 비밀번호가 틀렸거나 저장값이 비교할 수 없는 모양이다. */
        WRONG_PASSWORD,
        /** 비밀번호가 비교할 수 없는 입력이라 계정을 찾지 않았다({@link PasswordPolicy#isComparable}). */
        PASSWORD_NOT_COMPARABLE
    }
}
