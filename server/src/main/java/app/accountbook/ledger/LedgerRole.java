package app.accountbook.ledger;

/**
 * 장부 구성원의 역할(ADR 009 결정 1, P-301). 장부마다 OWNER는 한 명이다(uq_ledger_member_owner).
 * 값을 더하거나 빼면 ck_ledger_member_role_values를 바꾸는 마이그레이션을 같이 올린다(SchemaValueMatchTest).
 */
public enum LedgerRole {
    OWNER,
    MEMBER,
    /** 보기 전용(#11). 조회와 내보내기만 한다. 쓰기는 장부 경로의 인터셉터가 403으로 막는다. */
    VIEWER
}
