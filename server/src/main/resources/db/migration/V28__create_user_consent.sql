-- 가입할 때 받은 이용약관과 개인정보 처리방침 동의(#504, F-004, P-112). 새 테이블뿐이라 바로 전 버전 앱과 맞는다.
-- 문서 버전이 바뀌어 다시 동의받아도 기록이 쌓이게 users의 컬럼이 아니라 표로 둔다. 행은 넣은 뒤 바꾸지 않는다.
-- 이 표보다 먼저 가입한 계정에는 행이 없다. 행이 없어도 로그인과 이용을 막지 않는다.
-- 사용자를 지울 때(탈퇴 영구 삭제, #506)는 이 표의 행을 users보다 먼저 지운다. FK는 기본 동작(거절)이다.

CREATE TABLE user_consent (
    id        UUID        NOT NULL,
    user_id   UUID        NOT NULL,
    kind      TEXT        NOT NULL, -- TERMS(이용약관), PRIVACY(개인정보 처리방침). 앱의 ConsentKind와 같다
    version   TEXT        NOT NULL, -- 동의한 문서의 버전. 가입 때 서버 설정의 지금 버전과 같은 값만 받는다
    agreed_at TIMESTAMPTZ NOT NULL, -- 가입 트랜잭션의 시각. 사용자 행의 created_at과 같다
    CONSTRAINT pk_user_consent PRIMARY KEY (id),
    -- 같은 문서의 같은 버전 동의는 한 번이다. user_id가 맨 앞이라 사용자를 지울 때의 FK 확인도 이 인덱스가 맡는다.
    CONSTRAINT uq_user_consent_user_kind_version UNIQUE (user_id, kind, version),
    CONSTRAINT fk_user_consent_user FOREIGN KEY (user_id) REFERENCES users (id),
    CONSTRAINT ck_user_consent_kind_values CHECK (kind IN ('TERMS', 'PRIVACY')),
    CONSTRAINT ck_user_consent_version_length CHECK (char_length(version) BETWEEN 1 AND 50)
);
