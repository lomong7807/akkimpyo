package app.accountbook.user;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * 가입의 약관 동의(#504, F-004, P-112). 입력을 지금 버전과 대 보고, 가입 트랜잭션 안에서 두 문서의 동의 기록을 넣는다.
 * 기록이 없는 계정(이 기능보다 먼저 가입한 계정)도 로그인과 이용은 막지 않으므로 기록을 읽어 판단하는 곳은 없다.
 * 기록은 탈퇴 영구 삭제(#506) 때 사용자 행보다 먼저 지운다.
 */
@Component
class UserConsents {

    private final ConsentProperties current;
    private final JdbcClient jdbc;

    UserConsents(ConsentProperties current, JdbcClient jdbc) {
        this.current = current;
        this.jdbc = jdbc;
    }

    /**
     * 동의가 {@code true}가 아니면 REQUIRED, 버전이 없으면 REQUIRED, 지금 버전과 글자 그대로 같지 않으면 NOT_ALLOWED다.
     * 오류는 다른 입력란의 오류와 함께 알리도록 모은다. 문구에 입력값을 넣지 않는다.
     */
    void check(SignupConsent consent, List<InvalidRequestException> errors) {
        requireAgreed(consent.termsAgreed(), "termsAgreed", "이용약관에 동의해야 합니다.", errors);
        requireAgreed(consent.privacyAgreed(), "privacyAgreed", "개인정보 처리방침에 동의해야 합니다.", errors);
        requireCurrent(consent.termsVersion(), current.termsVersion(), "termsVersion", "이용약관", errors);
        requireCurrent(consent.privacyVersion(), current.privacyVersion(), "privacyVersion", "개인정보 처리방침", errors);
    }

    /**
     * 두 문서의 동의 기록을 넣는다. 가입 트랜잭션 안에서 사용자 행을 넣은 뒤에 부른다.
     * 버전은 지금 버전이다({@link #check}가 입력이 이 값과 같은지 봤다).
     */
    void record(UUID userId, Instant agreedAt) {
        insert(userId, ConsentKind.TERMS, current.termsVersion(), agreedAt);
        insert(userId, ConsentKind.PRIVACY, current.privacyVersion(), agreedAt);
    }

    /**
     * 사용자의 동의 기록을 모두 지운다. 탈퇴 영구 삭제(#506)가 같은 트랜잭션에서 사용자 행을 지우기 바로 전에 부른다.
     * 처리방침상 동의 기록은 탈퇴 때 지운다. FK가 기본 동작(거절)이라 남아 있으면 사용자 행을 지울 수 없다.
     */
    void deleteOf(UUID userId) {
        jdbc.sql("delete from user_consent where user_id = :userId").param("userId", userId).update();
    }

    private void insert(UUID userId, ConsentKind kind, String version, Instant agreedAt) {
        jdbc.sql("""
                        insert into user_consent (id, user_id, kind, version, agreed_at)
                        values (:id, :userId, :kind, :version, :agreedAt)
                        """)
                .param("id", UUID.randomUUID()).param("userId", userId).param("kind", kind.name())
                .param("version", version).param("agreedAt", agreedAt.atOffset(ZoneOffset.UTC))
                .update();
    }

    private static void requireAgreed(Boolean agreed, String field, String message,
                                      List<InvalidRequestException> errors) {
        if (!Boolean.TRUE.equals(agreed)) {
            errors.add(new InvalidRequestException(field, FieldErrorCode.REQUIRED, message));
        }
    }

    private static void requireCurrent(String version, String currentVersion, String field, String document,
                                       List<InvalidRequestException> errors) {
        if (version == null || version.isEmpty()) {
            errors.add(new InvalidRequestException(field, FieldErrorCode.REQUIRED, document + " 버전이 있어야 합니다."));
        } else if (!version.equals(currentVersion)) {
            errors.add(new InvalidRequestException(field, FieldErrorCode.NOT_ALLOWED, "지금 " + document + " 버전이 아닙니다."));
        }
    }
}
