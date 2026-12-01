-- 회원 탈퇴 신청(F-018, P-110, 이슈 #502): 사용자에 탈퇴 접수 시각과 마지막 취소 가능일을 더한다.
-- 둘 다 NULL이면 탈퇴하지 않은 사용자, 둘 다 있으면 30일 유예 중인 사용자다. 마지막 취소 가능일은 접수한 서울 날짜 + 30일이다.
-- 유예 중인 사용자의 access token은 통하지 않는다(ADR 001 결정 1). 다시 로그인해 취소하면(#505) 둘을 함께 비우고,
-- 영구 삭제(#506)는 마지막 취소 가능일이 지난 사용자를 부분 인덱스로 찾는다. 기존 행은 모두 NULL(탈퇴하지 않음)이다.
--
-- 되돌리기: 인덱스와 칸을 지우면 V24의 스키마로 돌아간다. 유예 중이던 사용자는 탈퇴하지 않은 사용자로 돌아간다.
ALTER TABLE users
    ADD COLUMN withdrawal_requested_at timestamptz,
    ADD COLUMN withdrawal_last_day date,
    ADD CONSTRAINT ck_users_withdrawal_pair
        CHECK ((withdrawal_requested_at IS NULL) = (withdrawal_last_day IS NULL));

CREATE INDEX ix_users_withdrawal_last_day ON users (withdrawal_last_day) WHERE withdrawal_last_day IS NOT NULL;
