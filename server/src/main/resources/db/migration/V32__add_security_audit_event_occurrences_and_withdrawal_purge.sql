-- 보안 감사 기록(V31, #567)에 두 가지를 더한다.
-- #598: 인증 경로의 출처 거부는 요청마다 한 줄을 넣지 않고, 앱이 메모리에서 1분 단위로 센 뒤 거부가 있던 1분마다 한 줄을
--       넣는다. 그 줄의 occurrences가 그 1분의 거부 수다. 다른 줄은 한 번의 일이라 1이다.
-- #599: 탈퇴 영구 삭제(WITHDRAWAL_PURGE, 결과 SUCCEEDED)를 종류에 더한다. 지운 계정마다 한 줄이다.
-- 기본값이 있는 칸을 더하고 종류의 CHECK를 넓히기만 한다. 바로 전 버전 앱은 occurrences를 모르고 넣어도 1이 들어가고
-- WITHDRAWAL_PURGE를 쓰지 않아 이 스키마에서 그대로 돈다. 앱은 이 표를 읽지 않으므로 앱만 되돌려도 실패하지 않는다.
-- 기존 행은 모두 이전 목록 안의 종류이고 occurrences는 기본값 1이라 새 CHECK를 지난다.
ALTER TABLE security_audit_event
    ADD COLUMN occurrences BIGINT NOT NULL DEFAULT 1,
    ADD CONSTRAINT ck_security_audit_event_occurrences_positive CHECK (occurrences >= 1),
    DROP CONSTRAINT ck_security_audit_event_kind_values,
    ADD CONSTRAINT ck_security_audit_event_kind_values CHECK (kind IN ('LOGIN_FAILURE', 'PASSWORD_RESET_REQUEST',
        'PASSWORD_RESET_CONFIRM', 'WITHDRAWAL_REQUEST', 'WITHDRAWAL_CANCEL', 'WITHDRAWAL_PURGE', 'ORIGIN_CHECK'));
