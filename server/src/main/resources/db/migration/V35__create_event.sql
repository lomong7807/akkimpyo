-- 이벤트(2단계 E1, #611, ADR 010 결정 1, 계약 6절 7번). 새 표뿐이라 바로 전 버전 앱과 맞는다.
-- 시작과 종료는 시간대 없는 일시(장부 시간대의 벽시계 시각)이고 분 단위다(P-402). 기간은 시작 포함·종료 제외다(P-401).
-- 같은 장부에서 기간이 겹치지 않는 것은 앱의 EventService가 장부 행을 잠근 뒤 확인한다. 배제 제약(btree_gist)은 두지 않는다
-- (dba 결정, PR #602). 겹친 행이 생겼는지는 docs/db/integrity-checks.sql의 점검이 본다.
-- 이벤트는 바로 지운다(휴지통 없음, F-411). 장부 영구 삭제(#506) 때는 거래 다음, 계좌 앞에 지운다(EventLedgerPurge).
-- 만든 사람 열은 두지 않는다(ADR 010 결정 1). version도 없다(마지막에 쓴 값이 이긴다).

CREATE TABLE event (
    id                UUID        NOT NULL,
    ledger_id         UUID        NOT NULL,
    name              TEXT        NOT NULL, -- 1~30자. 글자 규칙은 계좌·카테고리 이름과 같다(P-214, V18)
    starts_at         TIMESTAMP   NOT NULL, -- 시작(포함). 초 이하는 0이다
    ends_at           TIMESTAMP   NOT NULL, -- 종료(제외). 초 이하는 0이다
    exclude_recurring BOOLEAN     NOT NULL DEFAULT TRUE, -- 반복 거래 제외. 지금은 저장만 한다(3단계에 판정에 쓴다)
    created_at        TIMESTAMPTZ NOT NULL,
    updated_at        TIMESTAMPTZ NOT NULL,
    CONSTRAINT pk_event PRIMARY KEY (id),
    CONSTRAINT fk_event_ledger FOREIGN KEY (ledger_id) REFERENCES ledger (id),
    -- 거래의 직접 소속(E2)이 (manual_event_id, ledger_id)로 이 키를 참조해 다른 장부의 이벤트를 가리키지 못하게 한다(ADR 010 결정 2).
    CONSTRAINT uq_event_id_ledger UNIQUE (id, ledger_id),
    CONSTRAINT ck_event_name_length CHECK (char_length(name) BETWEEN 1 AND 30),
    CONSTRAINT ck_event_name_trimmed CHECK (name = btrim(name,
        U&'\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\202F\205F\3000')),
    CONSTRAINT ck_event_name_nfc CHECK (name IS NFC NORMALIZED),
    CONSTRAINT ck_event_name_no_control CHECK ((name COLLATE "C") !~ '[\x01-\x1F\x7F-\x9F]'),
    CONSTRAINT ck_event_starts_at_minute CHECK (starts_at = date_trunc('minute', starts_at)),
    CONSTRAINT ck_event_ends_at_minute CHECK (ends_at = date_trunc('minute', ends_at)),
    CONSTRAINT ck_event_period CHECK (ends_at > starts_at),
    -- 앱은 시작일과 종료일을 거래 날짜와 같은 범위(LedgerDates, 2000-01-01~오늘로부터 1년 뒤)로 받는다. DB는 하한과 유한만 본다.
    -- 종료가 시작보다 뒤이므로 하한은 시작에만 건다.
    CONSTRAINT ck_event_starts_at_min CHECK (starts_at >= TIMESTAMP '2000-01-01 00:00'),
    CONSTRAINT ck_event_ends_at_finite CHECK (isfinite(ends_at))
);

-- 목록(시작이 늦은 순)과 겹침 확인(같은 장부에서 시작이 새 종료보다 앞인 것)이 쓴다. 장부를 지울 때의 FK 확인도 맡는다.
CREATE INDEX ix_event_ledger_starts_at ON event (ledger_id, starts_at);
