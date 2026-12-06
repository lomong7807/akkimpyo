# 2단계 계약: 장부 공유·초대, 보기 전용 권한, 이벤트

- 상태: 채택 (2026-12-02). 결정은 ADR 009(공유와 권한), ADR 010(이벤트)이 갖고, 이 문서는 서버와 화면 사이의 계약과 구현 단위를 적는다
- 결정한 사람: architect. 검토: security, dba(PR #602에서 둘 다 막을 것 없음, 2026-12-02)
- 기준: 경로와 필드의 최종 기준은 구현이 생긴 뒤 `server/openapi.json`(ADR 003)이다. 그 전에는 이 문서가 기준이다
- 이 문서 밖(다음 계약 문서에서 정한다): 열람 링크(P-311, F-822~F-830), 내 전체 지출(P-314), 회비 현황(P-312), 결제한 사람별 합계(P-315), 이벤트 반복 규칙(P-411, 3단계), 반복 거래(3단계)
- 장부 삭제와 소유권 이전 때 열람 링크를 폐기하는 것(P-308, P-306)과 문자 입력 주소를 푸는 것(P-308)은 그 기능의 계약 문서에서 같이 정한다. 이 문서의 삭제·이전 동작은 초대만 끝낸다.

## 1. 공통

ADR 002를 따른다.

- 필드는 camelCase, 목록은 `{ "items": [...] }`, 날짜는 `YYYY-MM-DD`, 사용자가 고른 시각은 `HH:mm`, 서버가 기록한 시각은 UTC ISO 8601, 없는 값은 `null`.
- 오류는 problem+json과 `code`다.
- id는 서버가 만든다(계좌·카테고리와 같다).
- 검사 순서는 인증 401 → 구성원 404 → 권한 403 → 입력 검증 400 → 상태 409다.

## 2. 장부 밖 경로

| 메서드와 경로 | 누가 | 요청 | 응답 |
|---|---|---|---|
| `GET /api/v1/ledgers` | 로그인 | 쿼리 `deleted`(기본 `false`) | `{items: [Ledger]}`. `deleted=true`면 내가 소유한 삭제된 장부만 |
| `POST /api/v1/ledgers` | 로그인 | `{name}` (앞뒤 공백을 뗀 1~30자, 겹쳐도 됨) | `201 Ledger`(기본 카테고리와 미분류가 들어 있다). 내가 소유자인 장부가 20개면 `409 LEDGER_LIMIT_REACHED`이고 아무것도 만들지 않는다 |
| `POST /api/v1/invites/lookup` | 토큰은 로그인 없이, 코드는 로그인 | `{token}` 또는 `{code}` 가운데 하나 | `200 InvitePreview`. 없으면 `404`, 막혔으면 `429`. `Cache-Control: no-store` |
| `POST /api/v1/invites/accept` | 로그인 | `{token}` 또는 `{code}` 가운데 하나 | `200 {ledgerId, role, alreadyMember}`. 없으면 `404`, 막혔으면 `429`(`lookup`과 같은 실패 횟수를 센다). 이미 구성원이면 역할을 바꾸지 않는다 |

- `Ledger`: `{id, name, role, memberCount, deletedAt, purgeAt}`. 살아 있는 장부는 `deletedAt`과 `purgeAt`이 `null`.
- 장부 수 상한(#664): 내가 소유자인 장부를 센다. 삭제했지만 영구 삭제 전인 장부도 세므로 복구에는 따로 검사가 없다. 다른 사람의 장부에 구성원으로 들어간 것은 세지 않는다. 상한을 보는 것은 이 경로와 소유권 넘기기(3절, 받는 사람의 수, #753)이고, 가입과 속한 장부가 없어진 구성원의 "내 가계부"(F-831)는 상한을 보지 않지만 수에는 든다. 이름이 틀리면 개수와 무관하게 `400`이다.
- `InvitePreview`: `{status, ledgerId, ledgerName, inviterDisplayName, role}`.
  - `status`가 `USABLE`일 때만 `ledgerName`, `inviterDisplayName`, `role`이 있다. `ALREADY_MEMBER`일 때만 `ledgerId`가 있다. 나머지는 `null`.
  - 초대한 사람은 id 없이 표시 이름만 준다. 로그인 없이 열리는 응답이라 ADR 002의 사람 값 모양(`{id, displayName}`)을 쓰지 않는다.
  - `status` 값은 `USABLE`, `ALREADY_MEMBER`, `UNUSABLE`, `CANCELED`, `EXPIRED`, `FULL`이다. 판정 순서는 ADR 009 결정 7이다.
- `GET /api/v1/me`의 `ledgers[].role`에 `VIEWER`가 더해진다. 삭제된 장부는 `ledgers`에 없다.
- 초대 링크는 `(서비스 주소)/invite#<토큰>`이다. 토큰과 코드는 경로나 쿼리에 넣지 않는다(ADR 009 결정 7).

## 3. 장부 경로

`/api/v1/ledgers/{ledgerId}` 아래다. "장부 자신"은 이 경로 그대로다.

| 메서드와 경로 | 권한 | 요청 | 응답 |
|---|---|---|---|
| `PUT` (장부 자신) | 소유자만 | `{name}` | `200 Ledger` |
| `DELETE` (장부 자신) | 소유자만 | 없음 | `204`. 마지막 장부면 `409 LAST_LEDGER` |
| `POST /restore` | 소유자만, 삭제된 장부 | 없음 | `200 Ledger`. 삭제된 장부가 아니면 `409 INVALID_STATE` |
| `POST /leave` | 구성원 전체 | 없음 | `204`. 소유자면 `409 OWNER_MUST_TRANSFER`, 마지막 장부면 `409 LAST_LEDGER` |
| `POST /transfer-ownership` | 소유자만 | `{userId}` | `204`. 받는 사람이 `MEMBER`가 아니면 `409 INVALID_STATE`. 받는 사람이 탈퇴 유예 중이면 `409 INVALID_STATE`(#685). 그 밖에 받는 사람이 소유자인 장부가 20개면 `409 LEDGER_LIMIT_REACHED`(#753, 세는 법은 2절과 같다). 거절되면 역할과 초대가 그대로다 |
| `GET /members` | 구성원 전체 | | `{items: [Member]}` |
| `PUT /members/{userId}/role` | 소유자만 | `{role}`(`MEMBER` 또는 `VIEWER`) | `200 Member`. 대상이 소유자이거나 자신이면 `409 INVALID_STATE` |
| `DELETE /members/{userId}` | 소유자만 | | `204`. 대상이 자신이면 `409 INVALID_STATE` |
| `GET /invites` | 소유자만 | | `{items: [Invite]}`. 쓸 수 있는 초대만, 만료가 가까운 순. `Cache-Control: no-store` |
| `POST /invites` | 소유자만 | `{role, expiresInDays}`(`MEMBER`·`VIEWER`, 1·7·30) | `201 Invite`. 정원이 찼으면 `409 MEMBER_LIMIT_REACHED` |
| `POST /invites/{inviteId}/cancel` | 소유자만 | 없음 | `204`. 이미 쓸 수 없으면 `409 INVALID_STATE` |
| `GET /events` | 구성원 전체 | | `{items: [Event]}`. 전부(쪽 없음), 시작이 늦은 순 |
| `POST /events` | 편집 이상 | `EventRequest` | `201 Event`. 겹치면 `400 VALIDATION_FAILED`(`fieldErrors[].code`=`OVERLAP`, `field`=`startDate`) |
| `GET /events/{eventId}` | 구성원 전체 | | `EventDetail` |
| `PUT /events/{eventId}` | 편집 이상 | `EventRequest` | `200 Event` |
| `DELETE /events/{eventId}` | 편집 이상 | | `204` |
| `GET /events/{eventId}/transactions` | 구성원 전체 | 쿼리 `membership`(`BOUND` 기본, `EXCLUDED`), `limit`, `cursor` | `{items: [Transaction], nextCursor}`(F-407) |
| `GET /events/{eventId}/candidates` | 구성원 전체 | `limit`, `cursor` | `{items: [Transaction], nextCursor}`. 이 이벤트 소속이 아닌 지출, 기간 앞뒤 7일(F-408) |
| `PUT /transactions/{transactionId}/event` | 편집 이상 | `{version, eventMode, eventId}`(`eventId`는 `INCLUDED`일 때만) | `200 Transaction`. 낡은 version이면 `409 STALE_VERSION` |

- 장부 경로 아래의 하위 id(`eventId`, `inviteId`, `userId`, `PUT .../event` 본문의 `eventId`)는 경로의 `ledgerId` 안에서만 찾는다. 다른 장부의 id는 `404`다(본문 값이면 `400`, `fieldErrors[].code`=`NOT_FOUND`). 서비스의 몫이고 구현 단위마다 사용자 둘로 테스트한다(ADR 009 결정 2).

### 값 모양

- `Member`: `{id, displayName, role, email, joinedAt}`. `id`는 사용자 id. `email`은 요청한 사람이 소유자일 때만 값이 있고 아니면 `null`(F-809).
- `Invite`: `{id, role, token, code, expiresAt, createdAt, joinedCount}`.
- `EventRequest`: `{name, startDate, startTime, endDate, endTime, excludeRecurring}`. 이름은 1~30자, 넷(`startDate`, `startTime`, `endDate`, `endTime`)은 필수, 종료가 시작보다 뒤(P-402). `excludeRecurring`을 빼거나 `null`이면 `true`.
  - 시작일과 종료일은 거래 날짜와 같은 범위다: 2000-01-01부터 장부 시간대의 오늘로부터 1년 뒤까지. 밖이면 그 입력란의 `OUT_OF_RANGE`.
  - 종료가 시작보다 뒤가 아니면 `endDate`의 `NOT_ALLOWED`.
  - 시각은 `HH:mm`이다(초와 24:00은 `INVALID_FORMAT`).
- 이벤트 경로에서 고치기·지우기는 이 장부의 이벤트가 아니면 본문이 틀려도 `404`가 먼저다. 목록에서 시작이 같으면 id 순이다.
- 이벤트를 만들거나 고치거나 지울 때 장부 행을 잠근다(`FOR NO KEY UPDATE`, ADR 010 결정 1). 이벤트 지우기는 삭제 기록에 넣지 않는다(ADR 010 결정 1, ADR 008 결정 8).
- `Event`: `{id, name, startDate, startTime, endDate, endTime, excludeRecurring, totalAmount, createdAt, updatedAt}`.
  - `totalAmount`는 늘 원 단위 정수다. 소속 거래가 없으면 `0`이고 `null`을 주지 않는다. E3(#620)이 더하기 전에는 응답에 이 필드가 없다.
- `EventDetail`: `Event`에 `{days, dailyAverage, outOfPeriodCount, categories: [{categoryId, amount}]}`를 더한 것.
  - `days`는 장부 시간대로 기간이 걸친 달력 날짜 수다(최소 1, P-408). 기간은 종료를 넣지 않으므로(P-401) 종료 시각이 00:00이면 종료일은 세지 않는다. 예: 11-19 10:00 ~ 11-25 16:00은 7, 11-21 07:00 ~ 11-22 00:00은 1, 11-21 22:00 ~ 11-22 00:01은 2.
  - 일수와 하루 평균이 서버에서 오는 화면은 서버 값을 쓴다. 화면이 직접 세는 일수는 서버 값이 없는 곳에서만 쓰고 계산은 위와 같다.
- 이벤트의 날짜와 시각은 장부 시간대의 값이다. 화면이 진행 중·예정·지난 것을 가를 때의 "지금"(F-401)도 기기의 지금을 장부 시간대의 날짜·시각으로 바꿔서 견준다.
- `Transaction`(지금의 `TransactionResponse`)에 더한다: `eventMode`(`AUTO`·`INCLUDED`·`EXCLUDED`), `event`(`{id, name}` 또는 `null`, 지금 소속된 이벤트).
- 거래 응답의 사람 값(`createdBy`, `paidBy`, `updatedBy`)은 그 장부의 지난 구성원 기록(`ledger_past_member`, 나갔거나 내보내진 사람)에 있는 사람에게도 `{id, displayName}`을 준다(#696, P-309, F-205). 모양은 지금 구성원과 같고 새 칸은 없다. 변경 이력 응답의 `actor`도 같다.
  - 화면은 그 id가 `GET /members`에 없으면 "나간 구성원"으로 본다. 나간 사람의 이메일은 어디에도 주지 않는다. 다른 장부의 지난 구성원은 이름이 없다.
  - 탈퇴가 확정되면 저장된 사람 값이 비워지므로(#109, ADR 007 결정 5) 그때부터 `null`이고 화면은 "탈퇴한 사용자"로 보인다. `null`의 뜻은 지금처럼 탈퇴뿐이다. 지난 구성원 기록과 사용자 행도 그때 지워져 값을 비우기 전에도 이름은 나오지 않는다.
- `TransactionRequest`에 더한다: `paidBy`(사용자 id, 없어도 됨). 없으면 입력한 사람이고, 이체는 값이 없다. 지금 그 장부의 구성원이 아니면 `400`(`fieldErrors[].code`=`NOT_ALLOWED`)(P-313).
  - 고치기에서 저장된 값과 같으면 그 사람이 지금 구성원이 아니어도 받는다(#696, 숨긴 계좌를 그대로 둔 고치기를 받는 것과 같다). 다른 사람으로 바꿀 때와 만들기에서는 지금 구성원이 아니면 위의 `400`이다. 고치기에서 빼거나 `null`이면 저장된 값을 둔다.
- 통계 경로 넷(`stats/categories`, `daily`, `monthly`, `yearly`)에 쿼리 `excludeEvents`(기본 `false`)를 더한다.

### 만들지 않는 것

- F-408의 검색어로 찾기는 지금 있는 `GET /transactions/search`를 화면이 쓴다. `candidates`는 검색어를 받지 않고 기간 앞뒤 7일만 준다. 검색 결과의 거래에도 `eventMode`와 `event`가 있어 화면이 지금 소속을 안다.
- 여러 거래를 한 번에 이벤트에 넣는 경로는 만들지 않는다. 화면이 `PUT .../event`를 거래마다 부른다. 중간에 실패하면 일부만 들어간 채로 남고, 이것은 받아들인다.
- 복제(F-412)는 서버 경로가 없다. 화면이 값을 채워 `POST /events`를 부른다.
- 이벤트가 겹칠 때 겹치는 이벤트의 이름과 기간(F-404)은 화면이 이벤트 목록을 다시 읽어 찾는다(목록이 작고 쪽이 없다). 오류 응답에 새 확장 필드를 더하지 않는다.

## 4. 권한 표

서버 테스트가 장부 경로의 모든 핸들러를 모아 이 표와 견준다(ADR 009 결정 2). 표에 없는 경로가 생기면 테스트가 실패한다. 권한 단계는 구성원 전체(세 역할), 편집 이상(`OWNER`, `MEMBER`), 소유자만(`OWNER`)이다. 경로는 `/api/v1/ledgers/{ledgerId}` 아래다.

### 4.1 새 경로

3절의 표와 같다. 기본 규칙과 다른 것만 비고에 적는다.

| 메서드 | 경로 | 권한 단계 | 비고 |
|---|---|---|---|
| `PUT` | (장부 자신) | 소유자만 | |
| `DELETE` | (장부 자신) | 소유자만 | |
| `POST` | `/restore` | 소유자만 | 삭제된 장부에서도 통과한다(표시 필요) |
| `POST` | `/leave` | 구성원 전체 | `GET`이 아닌데 구성원 전체(표시 필요) |
| `POST` | `/transfer-ownership` | 소유자만 | |
| `GET` | `/members` | 구성원 전체 | |
| `PUT` | `/members/{userId}/role` | 소유자만 | |
| `DELETE` | `/members/{userId}` | 소유자만 | |
| `GET` | `/invites` | 소유자만 | `GET`인데 소유자만(표시 필요) |
| `POST` | `/invites` | 소유자만 | |
| `POST` | `/invites/{inviteId}/cancel` | 소유자만 | |
| `GET` | `/events` | 구성원 전체 | |
| `POST` | `/events` | 편집 이상 | |
| `GET` | `/events/{eventId}` | 구성원 전체 | |
| `PUT` | `/events/{eventId}` | 편집 이상 | |
| `DELETE` | `/events/{eventId}` | 편집 이상 | |
| `GET` | `/events/{eventId}/transactions` | 구성원 전체 | |
| `GET` | `/events/{eventId}/candidates` | 구성원 전체 | |
| `PUT` | `/transactions/{transactionId}/event` | 편집 이상 | |

### 4.2 지금 있는 경로

`server/openapi.json`(main `9fb70ce`)에서 뽑았고 기본 규칙(`GET`은 구성원 전체, 그 밖은 편집 이상)으로 채웠다. `/api/v1/auth/...`와 `/api/v1/me...`는 장부 경로가 아니라 이 표에 없다.

| 메서드 | 경로 | 권한 단계 | 비고 |
|---|---|---|---|
| `GET` | `/accounts` | 구성원 전체 | |
| `POST` | `/accounts` | 편집 이상 | |
| `PUT` | `/accounts/{accountId}` | 편집 이상 | |
| `DELETE` | `/accounts/{accountId}` | 편집 이상 | |
| `PUT` | `/accounts/{accountId}/visibility` | 편집 이상 | 계좌 숨기기. 장부 전체의 설정이라 편집 이상으로 둔다(기본 규칙) |
| `GET` | `/categories` | 구성원 전체 | |
| `POST` | `/categories` | 편집 이상 | |
| `PUT` | `/categories/{categoryId}` | 편집 이상 | |
| `DELETE` | `/categories/{categoryId}` | 편집 이상 | |
| `GET` | `/categories/{categoryId}/deletion-impact` | 구성원 전체 | 읽기만 한다 |
| `GET` | `/category-suggestions` | 구성원 전체 | |
| `GET` | `/exports` | 구성원 전체 | 내보내기는 보기 전용도 한다(P-301) |
| `GET` | `/stats/categories` | 구성원 전체 | |
| `GET` | `/stats/daily` | 구성원 전체 | |
| `GET` | `/stats/monthly` | 구성원 전체 | |
| `GET` | `/stats/yearly` | 구성원 전체 | |
| `GET` | `/transactions` | 구성원 전체 | |
| `POST` | `/transactions` | 편집 이상 | |
| `GET` | `/transactions/duplicates` | 구성원 전체 | |
| `GET` | `/transactions/search` | 구성원 전체 | |
| `GET` | `/transactions/trash` | 구성원 전체 | |
| `GET` | `/transactions/{transactionId}` | 구성원 전체 | |
| `PUT` | `/transactions/{transactionId}` | 편집 이상 | |
| `DELETE` | `/transactions/{transactionId}` | 편집 이상 | |
| `POST` | `/transactions/{transactionId}/cancel` | 편집 이상 | |
| `GET` | `/transactions/{transactionId}/history` | 구성원 전체 | |
| `POST` | `/transactions/{transactionId}/purge` | 편집 이상 | 휴지통에서 완전 삭제(F-231) |
| `POST` | `/transactions/{transactionId}/restore` | 편집 이상 | |
| `POST` | `/transactions/{transactionId}/uncancel` | 편집 이상 | |

- 읽기만 하는데 `GET`이 아닌 경로는 없었다. "확인 필요"로 적을 줄이 없다.
- `GET`인데 쓰는 경로도 없었다(`GET /exports`는 파일만 만든다).

## 5. 새 오류 코드

ADR 002 5절의 표에 더한다.

| 상태 | code | 뜻 |
|---|---|---|
| 403 | `NO_LONGER_MEMBER` | ADR 002에 이미 있다. 삭제된 장부의 구성원도 이것을 받는다 |
| 409 | `LAST_LEDGER` | 살아 있는 마지막 장부는 삭제하거나 나갈 수 없다 |
| 409 | `OWNER_MUST_TRANSFER` | 소유자는 소유권을 넘긴 뒤에만 나갈 수 있다 |
| 409 | `MEMBER_LIMIT_REACHED` | 구성원이 20명이라 초대를 만들거나 참여할 수 없다 |
| 409 | `LEDGER_LIMIT_REACHED` | 소유자인 장부가 20개라 장부를 만들거나(#664, 2절) 소유권을 넘겨받을 수 없다(#753, 3절. 받는 사람의 수) |
| 409 | `INVITE_EXPIRED` | 참여하려는 초대가 만료됐다 |
| 409 | `INVITE_CANCELED` | 참여하려는 초대가 취소됐다 |
| 409 | `INVITE_UNUSABLE` | 더 이상 쓸 수 없는 초대다(장부 삭제, 소유권 이전, 초대한 사람의 탈퇴 유예, 내보내진 사람이 내보내기 전에 만든 초대를 쓸 때) |

- `fieldErrors[].code`에 `OVERLAP`(이벤트 기간이 다른 이벤트와 겹친다)을 더한다.
- 코드가 붙은 4xx는 다시 보내지 않는다(ADR 006). 보기 전용으로 바뀌었거나 내보내진 사람이 오프라인에서 쌓은 입력은 "보낼 수 없음"이 된다(P-310).
- `lookup`의 상태는 응답 본문의 `status`로 알리고 오류 코드를 쓰지 않는다. `accept`는 쓸 수 없는 초대에 위 `INVITE_*`와 `MEMBER_LIMIT_REACHED`를 준다.

## 6. 데이터 모델과 마이그레이션 순서

V 번호는 적지 않는다(PR을 올릴 때 main의 다음 번호를 쓴다). 열 타입과 제약 이름은 지금 마이그레이션의 방식(`text`와 CHECK, `ck_`·`ux_`·`ix_` 이름)을 따른다. 아래는 큰 틀이고 세부는 dba 검토로 정한다.

| 순서 | 바꾸는 것 | 내용 | 앞 버전 앱과 |
|---|---|---|---|
| 1 | `ledger_member` | `role` CHECK(`ck_ledger_member_role_values`)에 `VIEWER` 더하기. 부분 고유 인덱스 `(ledger_id) WHERE role = 'OWNER'`. 인덱스를 만들기 전에 소유자가 둘 이상인 장부가 있으면 마이그레이션이 실패한다(그것이 맞다) | 맞는다(앞 버전은 `VIEWER`를 쓰지 않는다) |
| 2 | `ledger_past_member`(새 표) | `ledger_id`, `user_id`, `ended_at`, `reason`(`LEFT`·`REMOVED`). 기본 키 `(ledger_id, user_id)`, 인덱스 `(user_id)` | 맞는다 |
| 3 | `ledger` | `deleted_at timestamptz NULL` | 맞는다 |
| 4 | `ledger_invite`(새 표) | `id`, `ledger_id`, `role`(`MEMBER`·`VIEWER`), `token`(고유), `code`(고유), `created_by`, `created_at`, `expires_at`, `ended_at`, `end_reason`(`CANCELED`·`OWNERSHIP_TRANSFERRED`·`LEDGER_DELETED`), `suspended_at`, `joined_count`. 인덱스 `(ledger_id)`. 토큰과 코드의 고유는 끝난 초대까지 포함한 전체 행 | 맞는다 |
| 5 | 초대 실패 횟수(새 표) | 계정별·IP별 실패 횟수와 막힌 시각. 모양은 구현 이슈에서. 막힘이 끝나고 하루가 지난 행을 매일 지운다. 어떤 행도 14일을 넘기지 않는다 | 맞는다 |
| 6 | `security_audit_event` | `kind`·`outcome` CHECK에 초대 실패와 막힘 더하기 | 맞는다 |
| 7 | `event`(새 표) | `id`, `ledger_id`, `name`(1~30자), `starts_at`·`ends_at`(시간대 없는 일시, 분 단위, 종료가 뒤), `exclude_recurring`(기본 참), `created_at`, `updated_at`. 인덱스 `(ledger_id, starts_at)`. `uq_event_id_ledger UNIQUE (id, ledger_id)` | 맞는다 |
| 8 | `transaction` | `event_mode text NOT NULL DEFAULT 'AUTO'`(CHECK 세 값), `manual_event_id uuid NULL`, `(manual_event_id, ledger_id)`가 `event (id, ledger_id)`를 참조. CHECK: `(event_mode = 'INCLUDED') = (manual_event_id IS NOT NULL)`. 부분 인덱스 `(manual_event_id) WHERE manual_event_id IS NOT NULL` | 맞는다(기본값이 있어 앞 버전의 INSERT가 통과한다) |
| 9 | `change_log` | action CHECK(`ck_change_log_action_values`)에 이벤트 소속 바꾸기(`EVENT_CHANGE`) 더하기 | 맞는다 |

- 6번의 감사 기록: 초대 실패와 막힘의 감사 기록은 P-118의 틀을 그대로 따른다. 이메일은 해시로만 남긴다(로그인한 요청은 그 계정 이메일의 해시, 로그인 없는 요청은 비운다). 출처 IP를 남기고 14일 보관한다. 사용자 id, 토큰, 코드, 입력한 값은 담지 않는다. 종류와 결과의 이름은 구현 이슈(S8)에서 정한다.
- 지우는 순서: `LedgerPurge`에 초대, 지난 구성원 기록, 이벤트(거래 다음)를 더한다. 사용자 영구 삭제(#506의 흐름)에 그 사람의 지난 구성원 기록과 그 사람이 만든 초대 행 지우기를 더한다(외래 키가 막지 않게).
- 보관: 지난 구성원 기록과 끝난 초대 행은 장부 영구 삭제나 그 사람의 탈퇴 확정 때까지 남는다(정리 작업 없음). 이벤트는 바로 지운다.
- `change_log`에 action을 더한 판에서 그 값이 저장된 뒤 이미지만 앞 판으로 내리면 앞 판의 서버가 그 거래의 이력을 읽지 못한다(ADR 007 결정 6). 9번을 싣는 배포를 되돌릴 때 먼저 본다.
- dba가 정한 것(PR #602): 인터셉터 문장은 장부 기본 키에서 구성원 고유 인덱스로 LEFT JOIN 하는 한 문장이고 #589의 서비스 쪽 확인은 따로 둔다. 지금 이벤트를 붙이는 문장에 새 인덱스는 없다. E3·E4는 날짜 조건을 먼저 걸고 perf_mix_50k 계획을 보인다. #113에는 새 표를 넣지 않는다. `deleted_at` 때문에 바꿀 고유 제약은 없다. 겹침 배제 제약은 두지 않고 E1이 integrity-checks에 점검을 더한다.

## 7. 열린 질문

1. **코드별 실패 제한**(P-304 "한 코드에서 실패가 10회 쌓이면 그 코드를 폐기한다"): 코드만으로 초대를 찾는 구조에서는 틀린 추측이 어느 코드에도 속하지 않아 셀 수 없다. 이 문서는 계정별·IP별 제한만 넣었다. security는 계정별·IP별 제한으로 충분하다고 봤다(PR #602). 정해짐: 두지 않는다. 계정별·IP별 제한만 둔다(owner 결정, 2026-12-02). 기획 문구(P-304, F-820)는 planner가 고친다.
2. **초대 링크 모양** `/invite#<토큰>`: 화면설계서 L-06의 예시(`/invite/7Hq2xLm9`)와 다르다. designer·frontend가 문서를 고친다.
3. **초대 토큰·코드의 평문 저장**: 정해짐: security가 받아들였다. 조건은 ADR 009 결정 7에 있다.
4. **이벤트 겹침을 DB 제약으로도 막을지**: 정해짐: 두지 않는다(dba). E1이 integrity-checks에 겹침 점검을 더한다.
5. **IP별 초대 실패 제한의 횟수와 시간**: 정해짐: 1시간에 30회 틀리면 1시간 막는다. IPv6는 /64 단위로 센다(security).
6. **내보내진 사람의 재참여**: 초대는 만료 전까지 여러 번 쓰이고 내보낼 때 자동으로 취소하지 않아(F-812) 내보내진 사람이 남아 있는 초대로 다시 들어올 수 있다. security의 권고는 내보낸 시각보다 먼저 만든 초대를 그 사람에게 `INVITE_UNUSABLE`로 주는 것이다. 정해짐: 서버가 막는다(owner 결정, 2026-12-02). 내보낸 시각과 같거나 먼저 만든 초대는 그 사람에게 `lookup`의 `UNUSABLE`, `accept`의 `409 INVITE_UNUSABLE`이다. 다른 사람은 그대로 쓴다. 규칙은 ADR 009 결정 6·7에 있다.

## 8. 구현 단위

planner가 이슈로 나눈다. 서버 단위마다 마이그레이션은 많아야 하나다. 두 갈래(S와 E)는 서로 기다리지 않는다. 같은 표(`transaction`)를 고치는 E2와 S10은 마이그레이션이 E2에만 있어 번호가 부딪치지 않는다.

### 8.1 공유·권한(서버)

| 번호 | 이름 | 하는 일 | 앞 | 모듈 | 검토 |
|---|---|---|---|---|---|
| S1 | 보기 전용 역할과 권한 검사 (#11) | 6절 1번, `LedgerRole.VIEWER`, 인터셉터가 역할을 읽어 기본 규칙과 표시로 판정, 권한 표와 견주는 테스트 | 없음 | ledger, api | security, dba |
| S2 | 장부 만들기·목록·이름 바꾸기 | `LedgerContentSeed`, 가입을 이것으로 바꾸기, `GET`·`POST /api/v1/ledgers`, `PUT` 장부 | 없음 | ledger, category, user, api | architect |
| S3 | 지난 구성원 기록과 `NO_LONGER_MEMBER` | 6절 2번, 인터셉터 판정(ADR 009 결정 3), 영구 삭제 순서에 더하기 | S1 | ledger, api | security, dba |
| S4 | 구성원 목록과 권한 바꾸기 | `GET /members`, `PUT /members/{userId}/role`, 장부 행 잠금, 다른 장부의 하위 id는 `404`(사용자 둘로 테스트) | S1 | ledger, api | security |
| S5 | 장부 삭제·복구·영구 삭제 | 6절 3번, 삭제·복구 경로, 장부를 넘나드는 조회 전부에 `deleted_at IS NULL`(목록을 PR에 적는다), 매일 도는 영구 삭제 작업, 구성원의 자동 장부 만들기(F-831), `LAST_LEDGER`, 탈퇴 판정 고치기 | S2, S3 | ledger, user, api | security, dba, devops(#140) |
| S6 | 나가기·내보내기·소유권 넘기기 | `leave`, `DELETE /members/{userId}`, `transfer-ownership`, 지난 구성원 기록 쓰기, F-831, `OWNER_MUST_TRANSFER`, 다른 장부의 하위 id는 `404`(사용자 둘로 테스트) | S2, S3, S4 | ledger, api | security |
| S7 | 초대 만들기·목록·취소 | 6절 4번, 토큰·코드 만들기, 소유자 쪽 경로 셋, 정원 확인, 소유권 이전·장부 삭제 때 끝내기, 토큰·코드가 로그와 오류에 나오지 않음, `GET /invites`는 `no-store`, 다른 장부의 하위 id는 `404`(사용자 둘로 테스트) | S1, S4 | ledger, api | security, dba |
| S8 | 초대 보기·참여와 추측 방어 | `lookup`, `accept`, 6절 5·6번, 계정별·IP별 제한, 감사 기록, 로그인 없는 경로 열기, `accept`도 같은 실패 횟수와 `404`·`429`, IPv6는 /64, 막힘마다 감사 한 줄, 실패 횟수 표의 매일 정리, 이미 구성원의 역할을 바꾸지 않는 테스트, `lookup`은 `no-store`, 내보내진 사람이 내보내기 전에 만든 초대는 `UNUSABLE`·`INVITE_UNUSABLE`(다른 사람은 그대로 쓰는 것과 내보낸 뒤 만든 초대로는 들어오는 것까지 테스트) | S7, S3 | ledger, auth, api | security, dba |
| S9 | 탈퇴와 맞추기 | 유예 때 초대 멈춤·재개(P-110), 확정 때 초대·지난 구성원 기록 지우기, 지난 장부의 사람 값 비우기(#109) | S3, S7 | user, ledger, transaction | security, dba |
| S10 | 결제한 사람 고르기 | `TransactionRequest.paidBy`와 구성원 검증(P-313) | S4 | transaction, api | architect |

### 8.2 이벤트(서버)

| 번호 | 이름 | 하는 일 | 앞 | 모듈 | 검토 |
|---|---|---|---|---|---|
| E1 | 이벤트 모듈과 기본 경로 | ADR 004대로 모듈과 ArchUnit 규칙, 6절 7번, 목록·만들기·고치기·지우기, 겹침 확인, `OVERLAP`, 영구 삭제 순서, 다른 장부의 하위 id는 `404`(사용자 둘로 테스트), `docs/db/integrity-checks.sql`에 겹침 점검 | 없음(S1이 먼저 머지되면 권한 표에 줄을 더한다) | event, api | architect, dba |
| E2 | 거래의 이벤트 소속 | 6절 8·9번, `PUT .../transactions/{id}/event`, version과 변경 이력, 거래 응답의 `eventMode`·`event`, 종류를 고칠 때 `AUTO`로 돌리기, 이벤트를 지울 때 직접 넣은 거래 풀기, 다른 장부의 하위 id는 `404`(사용자 둘로 테스트), 복합 외래 키 `(manual_event_id, ledger_id)` | E1 | event, transaction, api | architect, dba |
| E3 | 이벤트 숫자와 거래 목록 | 목록의 총액, 상세(`EventDetail`), 소속·제외 목록, 넣을 수 있는 거래, perf_mix_50k 계획과 계획 단언 테스트 | E2 | event, api | dba |
| E4 | 통계의 이벤트 지출 제외 | 통계 경로 넷의 `excludeEvents`, perf_mix_50k 계획과 계획 단언 테스트 | E2 | stats, api | dba |

### 8.3 화면(frontend, 화면 지침은 designer)

| 번호 | 이름 | 앞 |
|---|---|---|
| W1 | 역할에 따라 쓰기 버튼 숨기기, `403 FORBIDDEN`·`NO_LONGER_MEMBER`를 N-02로 | S1, S3 |
| W2 | 장부 목록·만들기·전환·이름 바꾸기 | S2 |
| W3 | 구성원 화면(목록, 권한 바꾸기, 내보내기, 나가기, 소유권 넘기기) | S4, S6 |
| W4 | 초대 만들기와 대기 중인 초대 | S7 |
| W5 | 초대 링크 화면(A-07)과 코드로 참여(L-08) (토큰을 쿼리에 싣지 않고 읽은 뒤 `#` 뒤를 지운다) | S8 |
| W6 | 장부 삭제와 삭제한 장부 복구 | S5 |
| W7 | 결제한 사람 고르기 | S10 |
| W8 | 이벤트 목록·만들기·고치기·지우기·복제 | E1 |
| W9 | 이벤트 상세(숫자, 소속·제외 목록, 거래 넣기와 빼기), 거래의 이벤트 표시와 소속 바꾸기 | E2, E3 |
| W10 | 통계의 이벤트 지출 제외 | E4 |

- 서버가 응답에 새 열거 값(`VIEWER`)을 내기 시작하는 단위(S7, S4)는 그 값을 아는 화면(W1)이 먼저 나간 뒤에 배포한다(ADR 002 8절).
