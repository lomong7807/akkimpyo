-- 보안 감사 기록(#567): 로그인 실패, 비밀번호 재설정(요청과 저장), 탈퇴(신청과 로그인으로 한 취소), 인증 경로의 출처 거부.
-- 새 테이블뿐이라 바로 전 버전 앱과 맞는다. 행은 넣은 뒤 바꾸지 않고, 매일 도는 정리 작업(SecurityAuditCleanup)이 기록
-- 시각부터 14일(개인정보 처리방침의 접근 로그 보관 기간)이 된 행을 지운다.
-- 이메일 원문, 비밀번호, 토큰은 담지 않는다. 사용자 id도 담지 않아 사용자를 지울 때(#506) 이 표를 건드리지 않는다.

CREATE TABLE security_audit_event (
    id          UUID        NOT NULL,
    kind        TEXT        NOT NULL, -- 무엇을 했나. 앱의 SecurityAuditKind와 같다
    outcome     TEXT        NOT NULL, -- 어떻게 끝났나. 앱의 SecurityAuditOutcome과 같다
    occurred_at TIMESTAMPTZ NOT NULL,
    ip          INET,                 -- 클라이언트 IP. 요청 밖에서 부른 기록(테스트)만 비어 있다
    email_hash  TEXT,                 -- P-101로 맞춘 이메일의 SHA-256 16진수. 이메일 모양이 아니거나 모르는 기록은 비어 있다
    CONSTRAINT pk_security_audit_event PRIMARY KEY (id),
    CONSTRAINT ck_security_audit_event_kind_values CHECK (kind IN ('LOGIN_FAILURE', 'PASSWORD_RESET_REQUEST',
        'PASSWORD_RESET_CONFIRM', 'WITHDRAWAL_REQUEST', 'WITHDRAWAL_CANCEL', 'ORIGIN_CHECK')),
    CONSTRAINT ck_security_audit_event_outcome_values CHECK (outcome IN ('NO_ACCOUNT', 'WRONG_PASSWORD',
        'PASSWORD_NOT_COMPARABLE', 'PASSWORD_CHANGED', 'ISSUED', 'TOO_SOON', 'SUCCEEDED', 'TOKEN_UNUSABLE', 'REJECTED')),
    CONSTRAINT ck_security_audit_event_email_hash_format CHECK (email_hash ~ '^[0-9a-f]{64}$')
);

-- 정리 작업이 기록 시각으로 지울 행을 찾는다.
CREATE INDEX ix_security_audit_event_occurred_at ON security_audit_event (occurred_at);
