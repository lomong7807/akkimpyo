-- 비밀번호 재설정 링크의 토큰(F-012, P-107, #503). 새 테이블뿐이라 바로 전 버전 앱과 맞는다.
-- 원문은 메일의 링크에만 있고 여기에는 SHA-256만 둔다. 새 토큰을 만들면 그 사용자의 쓰지 않은 이전 토큰은 지운다.
-- 쓴 토큰과 만료된 토큰은 매일 정리가 지운다. 링크 확인과 새 비밀번호 저장(used_at을 채운다)은 #507이다.

CREATE TABLE password_reset_token (
    id         UUID        NOT NULL,
    user_id    UUID        NOT NULL,
    token_hash BYTEA       NOT NULL, -- 값의 SHA-256. 원문은 저장하지 않는다
    created_at TIMESTAMPTZ NOT NULL, -- 만든 시각. 같은 사용자의 다시 요청 1분 제한을 여기서부터 잰다
    expires_at TIMESTAMPTZ NOT NULL, -- 만든 시각부터 30분(P-107). 이 시각부터 쓸 수 없다
    used_at    TIMESTAMPTZ,          -- 새 비밀번호를 저장한 시각(#507). 한 번만 쓴다
    CONSTRAINT pk_password_reset_token PRIMARY KEY (id),
    CONSTRAINT uq_password_reset_token_hash UNIQUE (token_hash), -- 링크 확인(#507)의 조회
    CONSTRAINT fk_password_reset_token_user FOREIGN KEY (user_id) REFERENCES users (id),
    CONSTRAINT ck_password_reset_token_hash_length CHECK (octet_length(token_hash) = 32),
    CONSTRAINT ck_password_reset_token_expiry CHECK (expires_at > created_at)
);

-- 다시 요청의 마지막 토큰 조회, 이전 토큰 지우기, 사용자를 지울 때의 FK 확인.
CREATE INDEX ix_password_reset_token_user ON password_reset_token (user_id);
