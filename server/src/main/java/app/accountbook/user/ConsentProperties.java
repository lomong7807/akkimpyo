package app.accountbook.user;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 지금 이용약관과 개인정보 처리방침의 버전(#504, P-112). 웹이 함께 배포하는 고정 문서의 버전이고(A-08),
 * 가입 요청이 보낸 버전이 이 값과 같을 때만 가입한다. 기본값이 없다. 없거나 잘못된 값이면 서버가 뜨지 않는다.
 * 운영에서는 환경 변수 {@code ACCOUNTBOOK_CONSENT_TERMS_VERSION}, {@code ACCOUNTBOOK_CONSENT_PRIVACY_VERSION}으로 준다.
 *
 * @param termsVersion   이용약관의 버전. 앞뒤 공백 없이 1~{@value #VERSION_MAX_LENGTH}자
 * @param privacyVersion 개인정보 처리방침의 버전. 규칙은 같다
 */
@ConfigurationProperties("accountbook.consent")
public record ConsentProperties(String termsVersion, String privacyVersion) {

    /** 버전의 최대 글자 수. DB의 {@code ck_user_consent_version_length}와 같다. */
    public static final int VERSION_MAX_LENGTH = 50;

    public ConsentProperties {
        requireVersion(termsVersion, "accountbook.consent.terms-version");
        requireVersion(privacyVersion, "accountbook.consent.privacy-version");
    }

    /** 문구에는 설정 이름만 넣고 값은 넣지 않는다. 글자 수는 DB의 char_length처럼 코드 포인트로 센다. */
    private static void requireVersion(String version, String property) {
        if (version == null || version.isBlank()) {
            throw new IllegalArgumentException(property + "가 있어야 합니다.");
        }
        if (!version.equals(version.strip())) {
            throw new IllegalArgumentException(property + "의 앞뒤에 공백이 없어야 합니다.");
        }
        if (version.codePointCount(0, version.length()) > VERSION_MAX_LENGTH) {
            throw new IllegalArgumentException(property + "는 " + VERSION_MAX_LENGTH + "자 이하여야 합니다.");
        }
    }
}
