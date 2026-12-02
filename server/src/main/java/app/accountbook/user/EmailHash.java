package app.accountbook.user;

import app.accountbook.common.InvalidRequestException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Optional;

/**
 * 보안 감사 기록(#567)에 남기는 이메일의 해시. 가입과 같은 방식({@link EmailNormalizer}, P-101: 앞뒤 공백을 지우고 소문자)으로
 * 맞춘 이메일의 SHA-256 16진수 64자다. 맞춘 이메일은 출력 가능한 ASCII뿐이라 NFKC로 맞춰도 같은 값이다. 같은 계정을 노린
 * 기록끼리 묶어 보려는 것이고 비밀값을 쓰지 않는다. 이메일 모양이 아닌 입력은 이메일 칸에 잘못 넣은 비밀번호일 수 있어
 * 해시하지 않는다.
 */
public final class EmailHash {

    private EmailHash() {
    }

    /** 맞춘 이메일의 해시. 비었거나 이메일 모양이 아니거나 가입 상한보다 길면 빈 값이다. */
    public static Optional<String> of(String rawEmail) {
        String email;
        try {
            email = EmailNormalizer.normalize(rawEmail);
        } catch (InvalidRequestException e) {
            return Optional.empty();
        }
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(email.getBytes(StandardCharsets.US_ASCII));
            return Optional.of(HexFormat.of().formatHex(digest));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256이 없다", e);
        }
    }
}
