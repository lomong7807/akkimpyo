-- 거래의 이벤트 소속(F-405, F-408~F-410, P-405, 이슈 #619). 거래에 소속 방식과 직접 넣은 이벤트를 더하고, change_log.action에
-- 이벤트 소속 바꾸기(EVENT_CHANGE)를 더한다. 소속 방식 값은 앱의 EventMode와 같아야 한다(SchemaValueMatchTest).
--
-- event_mode는 상수 기본값이 있는 NOT NULL 컬럼이라 PostgreSQL 11부터 테이블을 다시 쓰지 않고 붙는다. 기존 거래는 모두
-- AUTO(기간 규칙으로 판단)가 되고 manual_event_id는 NULL이라 두 CHECK와 외래 키를 지난다.
-- 직접 넣은 이벤트는 같은 장부의 이벤트만 가리킨다(event의 uq_event_id_ledger, V35). 이벤트를 지우는 쪽이 같은
-- 트랜잭션에서 그 이벤트를 가리키는 거래를 AUTO로 되돌린 뒤 지운다(EventService.delete).
--
-- 바로 전 버전 앱은 두 컬럼을 읽지도 쓰지도 않고, 새 거래는 기본값으로 AUTO가 되어 이 스키마에서 그대로 돈다.
-- EVENT_CHANGE와 형식 버전 3의 이력이 저장된 뒤에 앱만 이전 버전으로 돌리면 그 거래의 이력 행을 읽는 조회(상세의 고친 사람,
-- 이력)가 실패한다(이전 앱의 ChangeAction과 형식 버전에 없는 값, ADR 007 결정 6). 그때는 앱을 다시 올려 앞으로 고친다.
ALTER TABLE transaction
    ADD COLUMN event_mode TEXT NOT NULL DEFAULT 'AUTO',
    ADD COLUMN manual_event_id UUID,
    ADD CONSTRAINT ck_transaction_event_mode_values CHECK (event_mode IN ('AUTO', 'INCLUDED', 'EXCLUDED')),
    ADD CONSTRAINT ck_transaction_manual_event CHECK ((event_mode = 'INCLUDED') = (manual_event_id IS NOT NULL)),
    ADD CONSTRAINT fk_transaction_manual_event FOREIGN KEY (manual_event_id, ledger_id)
        REFERENCES event (id, ledger_id);

-- 이벤트를 지울 때 그 이벤트를 직접 넣은 거래를 찾고, 외래 키 검사가 거래 전체를 훑지 않게 한다.
CREATE INDEX ix_transaction_manual_event ON transaction (manual_event_id) WHERE manual_event_id IS NOT NULL;

ALTER TABLE change_log
    DROP CONSTRAINT ck_change_log_action_values,
    ADD CONSTRAINT ck_change_log_action_values
        CHECK (action IN ('CREATE', 'UPDATE', 'CANCEL', 'UNCANCEL', 'DELETE', 'RESTORE', 'PURGE', 'AUTO_PURGE',
                          'CATEGORY_MOVE', 'EVENT_CHANGE'));
