package app.accountbook.auth;

/**
 * 보안 감사 기록(#567)의 결과. security_audit_event.outcome의 CHECK와 같다(SchemaValueMatchTest). 응답은 이유를 나누지 않아도
 * 기록은 나눈다(P-105, P-107의 응답은 그대로다).
 */
public enum SecurityAuditOutcome {
    /** 그 이메일로 가입한 계정이 없다. */
    NO_ACCOUNT,
    /** 비밀번호가 틀렸다. */
    WRONG_PASSWORD,
    /** 비밀번호를 정규화할 수 없거나 너무 길어 비교하지 않았다. 계정이 있는지도 보지 않았다. */
    PASSWORD_NOT_COMPARABLE,
    /** 비밀번호는 맞았지만 확인한 뒤 바뀌어 로그인하지 않았다(ADR 001 결정 7). */
    PASSWORD_CHANGED,
    /** 재설정 토큰을 만들었다. */
    ISSUED,
    /** 마지막 재설정 토큰을 만든 지 1분이 지나지 않아 만들지 않았다. */
    TOO_SOON,
    /** 그대로 됐다. */
    SUCCEEDED,
    /** 쓸 수 없는 재설정 토큰이다(모름, 만료, 이미 씀). */
    TOKEN_UNUSABLE,
    /** 거부했다(출처, 탈퇴를 막는 상태). */
    REJECTED,
    /** 링크 토큰으로 초대를 찾지 못했다(#617). */
    TOKEN_NOT_FOUND,
    /** 8자리 코드로 초대를 찾지 못했다(#617). */
    CODE_NOT_FOUND,
    /** 계정의 1시간 실패가 한도(10회)에 닿았다(#617). */
    ACCOUNT_LIMIT,
    /** 출처 IP(IPv6는 /64)의 1시간 실패가 한도(30회)에 닿았다(#617). */
    IP_LIMIT
}
