package app.accountbook;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import app.accountbook.support.IntegrationTest;
import app.accountbook.user.ConsentProperties;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 약관 동의 기록 표(V28, #504)의 DB 제약. 앱 검사를 거치지 않고 바로 넣는다.
 * 사용자를 지우려면 이 표의 행을 먼저 지워야 한다(탈퇴 영구 삭제 #506의 순서).
 */
@IntegrationTest
class UserConsentSchemaTest {

    @Autowired JdbcTemplate jdbc;

    private UUID userId;

    @BeforeEach
    void setUp() {
        userId = UUID.randomUUID();
        jdbc.update("""
                insert into users (id, email, password_hash, display_name, created_at)
                values (?, 'consent-schema@example.com', 'hash', '동의', now())
                """, userId);
    }

    @ParameterizedTest
    @ValueSource(strings = {"TERMS", "PRIVACY"})
    void knownKindIsAccepted(String kind) {
        insert(userId, kind, "2026-12-01");

        assertThat(jdbc.queryForObject("select count(*) from user_consent where user_id = ?", Long.class, userId))
                .isOne();
    }

    @ParameterizedTest
    @ValueSource(strings = {"terms", "MARKETING", ""})
    void unknownKindIsRejected(String kind) {
        assertThatThrownBy(() -> insert(userId, kind, "2026-12-01"))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("ck_user_consent_kind_values");
    }

    @Test
    void versionOfMaxCharactersIsAccepted() {
        insert(userId, "TERMS", "가".repeat(ConsentProperties.VERSION_MAX_LENGTH));

        assertThat(jdbc.queryForObject("select count(*) from user_consent where user_id = ?", Long.class, userId))
                .isOne();
    }

    /** 테스트 트랜잭션 안에서는 실패한 문장 뒤의 문장이 모두 거절되므로 값마다 따로 돈다. */
    @ParameterizedTest
    @MethodSource("versionsOutsideOneToMaxCharacters")
    void versionOutsideOneToMaxCharactersIsRejected(String version) {
        assertThatThrownBy(() -> insert(userId, "PRIVACY", version))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("ck_user_consent_version_length");
    }

    static Stream<String> versionsOutsideOneToMaxCharacters() {
        return Stream.of("", "가".repeat(ConsentProperties.VERSION_MAX_LENGTH + 1));
    }

    /** 다른 버전에 다시 동의한 기록은 쌓인다. 같은 버전은 한 번만이다. */
    @Test
    void sameKindAndVersionTwiceIsRejectedButAnotherVersionIsKept() {
        insert(userId, "TERMS", "2026-12-01");
        insert(userId, "TERMS", "2027-01-01");

        assertThatThrownBy(() -> insert(userId, "TERMS", "2026-12-01"))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("uq_user_consent_user_kind_version");
    }

    @Test
    void consentOfMissingUserIsRejected() {
        assertThatThrownBy(() -> insert(UUID.randomUUID(), "TERMS", "2026-12-01"))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("fk_user_consent_user");
    }

    /** FK는 기본 동작(거절)이다. 사용자를 지우는 쪽이 동의 기록을 먼저 지운다. */
    @Test
    void userWithConsentCannotBeDeleted() {
        insert(userId, "TERMS", "2026-12-01");

        assertThatThrownBy(() -> jdbc.update("delete from users where id = ?", userId))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("fk_user_consent_user");
    }

    @Test
    void userCanBeDeletedAfterConsentIsDeleted() {
        insert(userId, "TERMS", "2026-12-01");
        insert(userId, "PRIVACY", "2026-12-02");

        jdbc.update("delete from user_consent where user_id = ?", userId);

        assertThat(jdbc.update("delete from users where id = ?", userId)).isOne();
    }

    private void insert(UUID user, String kind, String version) {
        jdbc.update("""
                insert into user_consent (id, user_id, kind, version, agreed_at)
                values (?, ?, ?, ?, now())
                """, UUID.randomUUID(), user, kind, version);
    }
}
