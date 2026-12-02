package app.accountbook.user;

/** 로그인이 계열을 만드는 트랜잭션에서 사용자 행을 잠근 뒤에 본 결과({@link UserService#lockForLogin}, #505). */
public enum LoginLock {
    /** 확인한 뒤 비밀번호가 바뀌었거나 사용자가 지워졌다. 로그인은 실패한다(ADR 001 결정 7). */
    PASSWORD_CHANGED,
    /** 확인한 저장값이 그대로이고 탈퇴 유예 중이 아니었다. */
    ACTIVE,
    /** 확인한 저장값이 그대로이고 탈퇴 유예 중이어서 이 트랜잭션에서 취소했다(F-019, P-110). */
    WITHDRAWAL_CANCELLED
}
