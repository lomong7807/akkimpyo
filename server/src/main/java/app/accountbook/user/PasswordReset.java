package app.accountbook.user;

/**
 * 비밀번호 재설정(#507, F-013)의 새 해시. 트랜잭션 밖에서 {@link UserService#hashNewPassword}로 만들어 auth의 트랜잭션에서
 * {@link UserService#resetPassword}로 돌려준다. 해시는 user 밖에서 꺼낼 수 없다.
 */
public final class PasswordReset {

    private final String newHash;

    PasswordReset(String newHash) {
        this.newHash = newHash;
    }

    String newHash() {
        return newHash;
    }

    @Override
    public String toString() {
        return "PasswordReset[]";
    }
}
