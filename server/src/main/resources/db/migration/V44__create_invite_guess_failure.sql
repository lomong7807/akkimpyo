-- 초대 보기·참여의 추측 방어(2단계 S8, #617, ADR 009 결정 7, docs/dev/phase2-contract.md 6절 5·6번).
-- 찾지 못한 요청(404)만 실패로 센다. 계정별로 1시간에 10회, 출처 IP별로 1시간에 30회 틀리면 그때부터 1시간 막는다
-- (F-820, security 결정, owner 결정 2026-12-02). IPv4는 주소 하나(/32), IPv6는 /64 단위로 센다. 코드별 실패 횟수는 두지 않는다.
-- 1시간 창은 그 창의 첫 실패(window_started_at)부터다. 창이 끝난 뒤의 실패는 새 창을 연다. 시각은 앱의 Clock 값이다.
-- 매일 정리(InviteGuessCleanup): 막힘이 끝나고(막힌 적 없으면 창이 끝나고) 하루가 지난 행과 처음 만든 지 14일이 된 행을
-- 지운다. 어떤 행도 14일을 넘기지 않는다(dba). 행 수는 틀린 계정·IP 수만큼이라 정리 문장의 인덱스는 두지 않는다.
-- 토큰·코드·입력한 값은 담지 않는다. 계정 표의 user_id는 탈퇴 확정(WithdrawalPurge)이 users 행보다 먼저 지운다.
-- security_audit_event의 kind·outcome CHECK에 초대 실패(INVITE_FAILURE)와 막힘(INVITE_BLOCK)을 더한다(6절 6번).
-- 바로 전 버전 앱과 맞는다: 새 표는 그 앱이 읽지도 쓰지도 않고, CHECK는 넓히기만 한다(기존 행은 모두 이전 목록 안이다).
-- 행이 생긴 뒤 앱만 앞 버전으로 되돌리면 그 앱의 탈퇴 확정이 계정 표의 FK에 막혀 그 계정만 실패하고 다음 날 다시 시도한다.
-- 되돌리기 전에 계정 표를 비운다(횟수만 잃는다).
-- 공개 전이라 CONCURRENTLY 없이 Flyway 트랜잭션 안에서 만든다(migration-standards 2절).
-- 되돌리기는 이 파일을 고치지 않고 새 마이그레이션으로 한다.
CREATE TABLE invite_guess_account (
    user_id           UUID        NOT NULL,
    window_started_at TIMESTAMPTZ NOT NULL, -- 지금 창의 첫 실패
    failures          INTEGER     NOT NULL, -- 지금 창의 실패 수
    blocked_until     TIMESTAMPTZ NULL,     -- 이 시각부터 다시 받는다. 막힌 적 없으면 NULL
    created_at        TIMESTAMPTZ NOT NULL, -- 14일 상한의 기준. 창이 바뀌어도 그대로다
    CONSTRAINT pk_invite_guess_account PRIMARY KEY (user_id),
    CONSTRAINT fk_invite_guess_account_user FOREIGN KEY (user_id) REFERENCES users (id),
    CONSTRAINT ck_invite_guess_account_failures CHECK (failures >= 0)
);

CREATE TABLE invite_guess_ip (
    ip                CIDR        NOT NULL, -- IPv4는 /32, IPv6는 /64 네트워크
    window_started_at TIMESTAMPTZ NOT NULL,
    failures          INTEGER     NOT NULL,
    blocked_until     TIMESTAMPTZ NULL,
    created_at        TIMESTAMPTZ NOT NULL,
    CONSTRAINT pk_invite_guess_ip PRIMARY KEY (ip),
    CONSTRAINT ck_invite_guess_ip_prefix CHECK (masklen(ip) = CASE family(ip) WHEN 4 THEN 32 ELSE 64 END),
    CONSTRAINT ck_invite_guess_ip_failures CHECK (failures >= 0)
);

ALTER TABLE security_audit_event
    DROP CONSTRAINT ck_security_audit_event_kind_values,
    ADD CONSTRAINT ck_security_audit_event_kind_values CHECK (kind IN ('LOGIN_FAILURE', 'PASSWORD_RESET_REQUEST',
        'PASSWORD_RESET_CONFIRM', 'WITHDRAWAL_REQUEST', 'WITHDRAWAL_CANCEL', 'WITHDRAWAL_PURGE', 'ORIGIN_CHECK',
        'INVITE_FAILURE', 'INVITE_BLOCK')),
    DROP CONSTRAINT ck_security_audit_event_outcome_values,
    ADD CONSTRAINT ck_security_audit_event_outcome_values CHECK (outcome IN ('NO_ACCOUNT', 'WRONG_PASSWORD',
        'PASSWORD_NOT_COMPARABLE', 'PASSWORD_CHANGED', 'ISSUED', 'TOO_SOON', 'SUCCEEDED', 'TOKEN_UNUSABLE', 'REJECTED',
        'TOKEN_NOT_FOUND', 'CODE_NOT_FOUND', 'ACCOUNT_LIMIT', 'IP_LIMIT'));
