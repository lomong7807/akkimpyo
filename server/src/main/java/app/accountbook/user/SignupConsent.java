package app.accountbook.user;

/**
 * 가입 요청의 약관 동의 입력(#504, F-004, P-112). 두 문서에 모두 동의하고({@code true}), 보고 동의한 문서의 버전이
 * 지금 버전({@link ConsentProperties})과 같아야 가입한다. 빠진 값은 null이고, 서비스가 다른 입력란과 함께 본다.
 *
 * @param termsAgreed    이용약관에 동의했는가
 * @param privacyAgreed  개인정보 처리방침에 동의했는가
 * @param termsVersion   동의한 이용약관의 버전
 * @param privacyVersion 동의한 개인정보 처리방침의 버전
 */
public record SignupConsent(Boolean termsAgreed, Boolean privacyAgreed, String termsVersion, String privacyVersion) {

    /** 두 문서의 이 버전에 모두 동의한 입력. 서버가 직접 만드는 계정(데모)에 쓴다. */
    public static SignupConsent agreed(String termsVersion, String privacyVersion) {
        return new SignupConsent(true, true, termsVersion, privacyVersion);
    }
}
