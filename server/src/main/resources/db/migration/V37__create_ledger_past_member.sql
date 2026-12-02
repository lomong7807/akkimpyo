-- 지난 구성원 기록(#612, ADR 009 결정 3, docs/dev/phase2-contract.md 6절 2번).
-- 장부에서 나갔거나(LEFT) 내보내진(REMOVED) 사람의 행이다. 장부 경로의 인터셉터가 구성원이 아닌 사람에게 404 대신
-- 403 NO_LONGER_MEMBER를 줄 때 읽는다. 다시 참여해도 행은 남고, 판정은 구성원인지를 먼저 본다.
-- 행은 장부 영구 삭제(LedgerPurge)나 그 사람의 탈퇴 확정(#506의 흐름) 때 지운다. 정리 작업은 없다(계약 6절 2번 보관).
-- 기본 키 (ledger_id, user_id): 인터셉터의 판정(장부와 사람을 같이 안다)과 장부 삭제, ledger FK 확인이 쓴다.
-- 인덱스 (user_id): 탈퇴 확정이 그 사람의 행을 지울 때와 users 행을 지울 때의 FK 확인이 쓴다.
-- reason의 값 목록을 가진 앱 쪽 enum은 이 행을 처음 쓰는 나가기·내보내기(S6)가 SchemaValueMatchTest와 함께 더한다.
-- 바로 전 버전 앱과 맞는다: 그 앱은 이 표를 읽지도 쓰지도 않는다. 이 판에도 행을 쓰는 경로가 없다(S6이 더한다).
-- 행이 생긴 뒤 앱만 앞 버전으로 되돌리면 그 앱의 장부 삭제·탈퇴 확정이 이 표의 FK에 막혀 그 계정만 실패하고 다음 날 다시
-- 시도한다. 되돌리기 전에 행이 없는지 본다.
-- 공개 전이라 CONCURRENTLY 없이 Flyway 트랜잭션 안에서 만든다(migration-standards 2절).
-- 되돌리기는 이 파일을 고치지 않고 새 마이그레이션으로 한다.
CREATE TABLE ledger_past_member (
    ledger_id UUID        NOT NULL,
    user_id   UUID        NOT NULL,
    ended_at  TIMESTAMPTZ NOT NULL,
    reason    TEXT        NOT NULL,
    CONSTRAINT pk_ledger_past_member PRIMARY KEY (ledger_id, user_id),
    CONSTRAINT fk_ledger_past_member_ledger FOREIGN KEY (ledger_id) REFERENCES ledger (id),
    CONSTRAINT fk_ledger_past_member_user FOREIGN KEY (user_id) REFERENCES users (id),
    CONSTRAINT ck_ledger_past_member_reason_values CHECK (reason IN ('LEFT', 'REMOVED'))
);

CREATE INDEX ix_ledger_past_member_user ON ledger_past_member (user_id);
