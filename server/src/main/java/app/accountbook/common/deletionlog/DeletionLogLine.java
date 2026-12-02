package app.accountbook.common.deletionlog;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.Base64;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.SecretKey;

/**
 * 기록 한 줄의 모양과 서명(#140, security). 줄은 {@code v1 TAB 종류 TAB 대상 id TAB 시각 TAB 서명}이다. 시각은 UTC의
 * ISO-8601({@link Instant#toString()})이고, 서명은 앞의 네 칸을 탭으로 이은 글자(UTF-8)의 HMAC-SHA256을 패딩 없는
 * Base64url로 쓴 것이다. 키가 없으면 다시 적용할 수 있는 줄을 만들 수 없으므로, 파일을 고칠 수 있어도 멀쩡한 데이터를 지우거나
 * 취소 기록으로 지우기로 한 계정을 되살리는 줄을 끼워 넣지 못한다.
 */
final class DeletionLogLine {

    static final String VERSION = "v1";
    private static final String ALGORITHM = "HmacSHA256";
    private static final char SEPARATOR = '\t';
    private static final int FIELDS = 5;

    private final SecretKey key;

    DeletionLogLine(SecretKey key) {
        this.key = key;
    }

    /** 줄바꿈 없는 한 줄. */
    String format(DeletionRecord record) {
        String body = VERSION + SEPARATOR + record.kind().name() + SEPARATOR + record.targetId() + SEPARATOR
                + record.at();
        return body + SEPARATOR + sign(body);
    }

    /**
     * 서명을 먼저 확인하고 그다음에 칸을 읽는다. 맞지 않는 줄은 이유만 주고 예외를 내지 않는다. 이유에 줄의 값을 넣지 않는다.
     *
     * @param line 줄바꿈을 뺀 한 줄
     */
    Parsed parse(String line) {
        String[] fields = line.split(String.valueOf(SEPARATOR), -1);
        if (fields.length != FIELDS) {
            return Parsed.invalid("칸 수가 맞지 않음");
        }
        if (!VERSION.equals(fields[0])) {
            return Parsed.invalid("모르는 판");
        }
        String body = line.substring(0, line.lastIndexOf(SEPARATOR));
        if (!verify(body, fields[4])) {
            return Parsed.invalid("서명이 맞지 않음");
        }
        try {
            return Parsed.valid(new DeletionRecord(DeletionKind.valueOf(fields[1]), UUID.fromString(fields[2]),
                    Instant.parse(fields[3])));
        } catch (IllegalArgumentException | DateTimeParseException e) {
            return Parsed.invalid("서명은 맞지만 칸을 읽을 수 없음");
        }
    }

    private String sign(String body) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(mac(body));
    }

    private boolean verify(String body, String signature) {
        byte[] given;
        try {
            given = Base64.getUrlDecoder().decode(signature);
        } catch (IllegalArgumentException e) {
            return false;
        }
        return MessageDigest.isEqual(mac(body), given);
    }

    /** {@link Mac}은 스레드 사이에 나눠 쓸 수 없어 부를 때마다 만든다. 기록은 드물다. */
    private byte[] mac(String body) {
        try {
            Mac mac = Mac.getInstance(ALGORITHM);
            mac.init(key);
            return mac.doFinal(body.getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HMAC-SHA256을 쓸 수 없다", e);
        }
    }

    /** 읽은 줄. 맞으면 {@code record}가 있고, 아니면 {@code problem}이 있다. */
    record Parsed(DeletionRecord record, String problem) {

        static Parsed valid(DeletionRecord record) {
            return new Parsed(record, null);
        }

        static Parsed invalid(String problem) {
            return new Parsed(null, problem);
        }

        boolean isValid() {
            return record != null;
        }
    }
}
