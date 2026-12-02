-- 장부 초대(2단계 S7, #616, ADR 009 결정 7, docs/dev/phase2-contract.md 6절 4번).
-- 초대 하나에 링크 토큰과 8자리 코드가 같이 있고 만료 전까지 여러 명이 쓴다. 상태는 저장한 값과 시각으로 쓸 때 판정한다
-- (정리 작업 없음, F-819): 끝남(ended_at), 멈춤(suspended_at, 탈퇴 유예 P-110), 만료(expires_at)가 아니면 쓸 수 있다.
-- 토큰과 코드는 평문이다(열린 질문 3, security가 받아들임). 응답 로그, SQL 바인드 값 로그, 오류 응답, 감사 기록에 싣지 않는다.
-- 토큰과 코드의 고유는 끝난 초대까지 포함한 전체 행에 건다(끝난 초대의 코드가 다시 쓰이지 않게, dba). 부분 인덱스가 아니다.
-- 코드별 실패 횟수 열은 두지 않는다(열린 질문 1, owner 결정 2026-12-02). 추측 방어는 계정·IP별 제한(S8)이다.
-- 행은 장부 영구 삭제(LedgerPurge)나 만든 사람의 탈퇴 확정(WithdrawnUsers) 때 지운다. 끝난 초대도 그때까지 남는다(6절 보관).
-- 바로 전 버전 앱과 맞는다: 새 표뿐이고 그 앱은 이 표를 읽지도 쓰지도 않는다.
-- 행이 생긴 뒤 앱만 앞 버전으로 되돌리면 그 앱의 장부 삭제·탈퇴 확정이 이 표의 FK에 막혀 그 계정만 실패하고 다음 날 다시
-- 시도한다. 되돌리기 전에 행이 없는지 본다.
-- 공개 전이라 CONCURRENTLY 없이 Flyway 트랜잭션 안에서 만든다(migration-standards 2절).
-- 되돌리기는 이 파일을 고치지 않고 새 마이그레이션으로 한다.
CREATE TABLE ledger_invite (
    id           UUID        NOT NULL,
    ledger_id    UUID        NOT NULL,
    role         TEXT        NOT NULL, -- 참여한 사람의 권한. 소유자 초대는 없다
    token        TEXT        NOT NULL, -- 링크의 # 뒤 값. 32바이트 무작위의 base64url(패딩 없음)
    code         TEXT        NOT NULL, -- 영문 대문자와 숫자 8자리. 겹치면 앱이 다시 뽑는다
    created_by   UUID        NOT NULL, -- 만든 소유자. 내보낸 사람의 재참여 판정(S8)은 created_at을 쓴다
    created_at   TIMESTAMPTZ NOT NULL,
    expires_at   TIMESTAMPTZ NOT NULL, -- 만든 시각 + 1·7·30일(24시간 단위). 이 시각부터 만료다
    ended_at     TIMESTAMPTZ NULL,
    end_reason   TEXT        NULL,
    suspended_at TIMESTAMPTZ NULL,     -- 만든 사람의 탈퇴 유예로 멈춘 때(S9)
    joined_count INTEGER     NOT NULL DEFAULT 0, -- 이 초대로 참여한 사람 수(S8)
    CONSTRAINT pk_ledger_invite PRIMARY KEY (id),
    CONSTRAINT fk_ledger_invite_ledger FOREIGN KEY (ledger_id) REFERENCES ledger (id),
    CONSTRAINT fk_ledger_invite_created_by FOREIGN KEY (created_by) REFERENCES users (id),
    CONSTRAINT uq_ledger_invite_token UNIQUE (token), -- 링크로 보기·참여(S8)의 조회
    CONSTRAINT uq_ledger_invite_code UNIQUE (code),   -- 코드로 보기·참여(S8)의 조회와 만들 때 겹침 확인
    CONSTRAINT ck_ledger_invite_role_values CHECK (role IN ('MEMBER', 'VIEWER')),
    CONSTRAINT ck_ledger_invite_token_format CHECK ((token COLLATE "C") ~ '^[A-Za-z0-9_-]{43}$'),
    CONSTRAINT ck_ledger_invite_code_format CHECK ((code COLLATE "C") ~ '^[A-Z0-9]{8}$'),
    -- 만료는 시간대와 무관한 24시간 단위다. timestamptz끼리의 뺄셈은 세션 시간대와 무관한 경과 시간이다.
    CONSTRAINT ck_ledger_invite_expiry CHECK
        (expires_at - created_at IN (INTERVAL '24 hours', INTERVAL '168 hours', INTERVAL '720 hours')),
    CONSTRAINT ck_ledger_invite_end_reason_values
        CHECK (end_reason IN ('CANCELED', 'OWNERSHIP_TRANSFERRED', 'LEDGER_DELETED')),
    CONSTRAINT ck_ledger_invite_ended_pair CHECK ((ended_at IS NULL) = (end_reason IS NULL)),
    CONSTRAINT ck_ledger_invite_joined_count CHECK (joined_count >= 0)
);

-- 소유자의 목록, 소유권 이전·장부 삭제 때 끝내기, 장부 영구 삭제와 ledger FK 확인이 쓴다.
CREATE INDEX ix_ledger_invite_ledger ON ledger_invite (ledger_id);
-- 탈퇴 확정이 그 사람이 만든 행을 지울 때와 users 행을 지울 때의 FK 확인이 쓴다.
CREATE INDEX ix_ledger_invite_created_by ON ledger_invite (created_by);
