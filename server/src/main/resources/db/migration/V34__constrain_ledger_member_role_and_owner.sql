-- 보기 전용 권한(#11, P-301, ADR 009 결정 1, docs/dev/phase2-contract.md 6절 1번).
-- 1) 역할의 허용 값에 VIEWER를 더한다. 값 목록은 앱의 LedgerRole과 같아야 한다(SchemaValueMatchTest).
-- 2) 장부마다 OWNER는 한 명이다. 부분 고유 인덱스로 건다(V3의 uq_category_system과 같은 모양).
--    소유자가 둘 이상인 장부가 이미 있으면 인덱스를 만들지 못해 이 파일이 실패한다. 그것이 맞다(계약 6절 1번).
--    그 장부를 먼저 고친 뒤 다시 적용한다. 찾는 쿼리는 docs/db/integrity-checks.sql의 점검 12다.
-- 바로 전 버전 앱과 맞는다: 그 앱은 VIEWER를 쓰지 않고, 장부를 만들 때 OWNER를 한 명만 넣는다.
-- VIEWER 행이 생긴 뒤에는 앱만 앞 버전으로 되돌릴 수 없다(앞 버전의 LedgerRole이 그 값을 읽지 못한다). 되돌리기 전에
-- VIEWER 행이 없는지 본다. 이 판에는 VIEWER 행을 만드는 경로가 없다(초대와 권한 바꾸기는 2단계의 S4·S7).
-- 공개 전이라 CONCURRENTLY 없이 Flyway 트랜잭션 안에서 만든다(migration-standards 2절). 테이블을 다시 쓰지 않는다.
-- 되돌리기는 이 파일을 고치지 않고 새 마이그레이션으로 한다.
ALTER TABLE ledger_member
    DROP CONSTRAINT ck_ledger_member_role_values,
    ADD CONSTRAINT ck_ledger_member_role_values CHECK (role IN ('OWNER', 'MEMBER', 'VIEWER'));

CREATE UNIQUE INDEX uq_ledger_member_owner ON ledger_member (ledger_id) WHERE role = 'OWNER';
