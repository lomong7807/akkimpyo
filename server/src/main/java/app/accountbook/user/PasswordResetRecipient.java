package app.accountbook.user;

import java.util.UUID;

/**
 * 비밀번호 재설정 메일을 받을 사용자(#503, F-012). id는 로그에 쓰고, 이메일은 가입할 때 맞춘 값(P-101)으로 메일을 보낼 때만 쓴다.
 * 로그에 이메일이 남지 않게 문자열로 바꿀 때 이메일을 빼고 id만 적는다(ADR 001 결정 10).
 */
public record PasswordResetRecipient(UUID userId, String email) {

    @Override
    public String toString() {
        return "PasswordResetRecipient[userId=" + userId + "]";
    }
}
