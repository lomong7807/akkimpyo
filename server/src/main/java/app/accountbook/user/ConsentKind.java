package app.accountbook.user;

/** 가입할 때 동의받는 문서(P-112). 선택 동의 항목은 없다. DB의 {@code ck_user_consent_kind_values}와 값이 같다. */
public enum ConsentKind {
    /** 이용약관(A-08). */
    TERMS,
    /** 개인정보 처리방침(A-09). */
    PRIVACY
}
