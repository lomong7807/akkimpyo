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
    /** 탈퇴 유예가 끝난 계정의 영구 삭제(#506, #599). 지운 계정마다 한 줄이고 요청 밖이라 IP가 없다. */
    WITHDRAWAL_PURGE,
    /** {@code /api/v1/auth} 아래 요청의 출처 검사(ADR 001 결정 5). 거부만 남기고, 1분마다 한 줄에 그 1분의 수를 센다(#598). */
    ORIGIN_CHECK,
    /** 초대 보기·참여(#617)에서 토큰이나 코드로 초대를 찾지 못했다(404). 막힌 동안의 요청은 남기지 않는다. */
    INVITE_FAILURE,
    /** 초대 추측의 실패가 한도에 닿아 막기 시작했다(#617). 막힘마다 한 줄이다. */
    INVITE_BLOCK
}
