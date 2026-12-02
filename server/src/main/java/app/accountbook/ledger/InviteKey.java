package app.accountbook.ledger;

import org.jspecify.annotations.Nullable;

/**
 * 초대를 찾는 값(#617). 링크 토큰이나 8자리 코드 가운데 하나만 있다. 값은 요청 본문으로만 받고(ADR 009 결정 7) 로그와 예외
 * 문구에 싣지 않는다. 그래서 {@link #toString()}은 어느 쪽인지만 준다.
 */
public record InviteKey(@Nullable String token, @Nullable String code) {

    public InviteKey {
        if ((token == null) == (code == null)) {
            throw new IllegalArgumentException("exactly one of token and code");
        }
    }

    public static InviteKey ofToken(String token) {
        return new InviteKey(token, null);
    }

    public static InviteKey ofCode(String code) {
        return new InviteKey(null, code);
    }

    public boolean isToken() {
        return token != null;
    }

    @Override
    public String toString() {
        return isToken() ? "InviteKey[token]" : "InviteKey[code]";
    }
}
