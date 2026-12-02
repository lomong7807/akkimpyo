package app.accountbook.auth;

/** 보안 감사 기록(#567)의 종류. security_audit_event.kind의 CHECK와 같다(SchemaValueMatchTest). */
public enum SecurityAuditKind {
    /** 로그인 실패. 성공은 남기지 않는다. */
    LOGIN_FAILURE,
    /** 비밀번호 재설정 요청(#503). */
    PASSWORD_RESET_REQUEST,
    /** 비밀번호 재설정의 새 비밀번호 저장(#507). 링크 확인은 남기지 않는다. */
    PASSWORD_RESET_CONFIRM,
    /** 탈퇴 신청(#502). */
    WITHDRAWAL_REQUEST,
    /** 탈퇴 유예 중의 로그인이 한 취소(#505). */
    WITHDRAWAL_CANCEL,
    /** {@code /api/v1/auth} 아래 요청의 출처 검사(ADR 001 결정 5). 거부만 남긴다. */
    ORIGIN_CHECK
}
