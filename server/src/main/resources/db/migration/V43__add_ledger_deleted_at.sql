-- 장부 삭제(휴지통으로 보내기, #614, ADR 009 결정 4, docs/dev/phase2-contract.md 6절 3번).
-- deleted_at이 있으면 삭제된 장부다. 구성원 행은 그대로 두고, 복구하면 null로 돌린다. 30일이 지난 장부는 매일 도는
-- 영구 삭제 작업(LedgerAutoPurge)이 LedgerPurge로 지운다.
-- 부분 인덱스 (deleted_at) WHERE deleted_at IS NOT NULL: 영구 삭제 작업이 기한이 지난 장부를 찾을 때 쓴다. 살아 있는
-- 장부는 들어가지 않아 장부 수와 무관하게 작다. deleted_at 때문에 바꿀 고유 제약은 없다(dba, 계약 6절).
-- 바로 전 버전 앱과 맞는다: 그 앱은 이 칸을 읽지도 쓰지도 않고, 칸은 null을 허용해 그 앱의 INSERT가 그대로 된다.
-- 삭제된 장부가 생긴 뒤 앱만 앞 버전으로 되돌리면 그 앱은 삭제된 장부를 살아 있는 장부로 보여 준다. 되돌리기 전에
-- deleted_at이 있는 행이 없는지 본다.
-- 공개 전이라 CONCURRENTLY 없이 Flyway 트랜잭션 안에서 만든다(migration-standards 2절).
-- 되돌리기는 이 파일을 고치지 않고 새 마이그레이션으로 한다.
ALTER TABLE ledger ADD COLUMN deleted_at TIMESTAMPTZ NULL;

CREATE INDEX ix_ledger_deleted_at ON ledger (deleted_at) WHERE deleted_at IS NOT NULL;
