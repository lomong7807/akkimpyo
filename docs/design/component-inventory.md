# 화면이 직접 만든 모양 목록과 공통 컴포넌트 후보

- 작성일: 2026-12-01
- 기준 코드: main `88340f3`(#490 머지 뒤. #470·#471·#482·#483·#487 포함)
- 이슈: #451. [guide.md](guide.md) 11.3 "모양을 직접 만들지 않는다"의 둘째 줄("지금 화면에 남아 있는 직접 만든 모양은 #451에서 목록으로 모아 고친다")이 가리키는 목록이다.
- 범위: 목록과 후보만 정한다. 코드를 옮기거나 모양을 바꾸지 않는다. 모양이 바뀌는 항목은 시안 C OK 뒤에 따로 이슈를 연다.

## 1. 읽는 법

- 찾은 곳: `web/src/features/**/*.module.css`와 같은 폴더의 tsx. 공통 컴포넌트(`web/src/components/`)를 쓰지 않고 화면 CSS가 바탕·모서리·테두리·누름 바탕·줄 짜임을 직접 정한 곳을 모았다.
- 넣지 않은 것: 여백·배치만 정하는 클래스(margin, gap, grid 칸). 값은 모두 토큰이라 11.3 첫 줄(값 직접 쓰기)을 어기는 곳은 찾지 못했다. 이 문서의 문제는 "같은 모양을 화면마다 따로 그린다"는 것이다.
- 줄 번호는 위 기준 코드의 CSS 선택자 줄이다.
- 우선순위
  - **높음**: 3곳 이상에서 같은 모양을 되풀이하거나, 공통 컴포넌트가 이미 있는데 따로 그렸다. 하나를 고치면 나머지가 어긋난다.
  - **중간**: 2곳에서 되풀이하거나, 공통 컴포넌트에 선택지 하나를 더하면 옮길 수 있다.
  - **낮음**: 한 화면만의 모양이거나, 옮겨도 얻는 것이 적다.
- "추정"이라고 적은 것은 코드만 보고 판단했고 화면설계서나 designer 결정으로 확인하지 않은 것이다.

## 2. 후보 요약

| # | 옮길 곳(새 이름은 가칭) | 지금 그리는 곳 수 | 우선순위 |
|---|---|---|---|
| C-1 | **이름·금액 줄**(새 `AmountRow` 또는 `ListRow` 확장) | 8 | 높음 |
| C-2 | **누르는 목록 줄**(`ListRow`의 링크 줄 확장) | 4 | 높음 |
| C-3 | **불러오기 실패**(`LoadFailure`에 카드 안 크기 선택지) | 1 | 높음 |
| C-4 | **뼈대 막대**(`Skeleton`에 막대·게이지·칩 모양) | 3 | 중간 |
| C-5 | **"기준 시각" 줄**(새 `BasisTime`) | 4 | 중간 |
| C-6 | **아래 고정 버튼 띠**(`FullScreenForm`의 `.bottom`을 꺼낸 틀) | 2 | 중간 |
| C-7 | **카드 안 날짜 묶음**(`Card`에 안쪽 여백 없는 선택지) | 1 | 중간 |
| C-8 | **화면에서 숨긴 읽기 글자**(새 `VisuallyHidden`) | 8 | 낮음 |
| C-9 | **두 칸 비교·이름-값 목록**(새 `DetailList`) | 2 | 낮음 |
| C-10 | 한 화면만의 모양(달력 칸, 연결 띠, 계좌 묶음 선 등) | 각 1 | 낮음 |

통계 막대(이슈 본문의 ProgressBar 후보)는 #465에서 `StackedBar`와 `CategoryGaugeList`로 이미 옮겼다. 남은 것은 통계 뼈대의 막대 두 개(C-4)다. 홈 예산 막대(guide.md 10.5 "막대")는 지금 코드에 없다.

## 3. 화면별 목록

### 3.1 홈 (`features/home/`)

| 파일:줄 | 지금 모양 | 비슷한 공통 컴포넌트 | 옮길 후보 | 이유 | 우선순위 |
|---|---|---|---|---|---|
| `Home.module.css:134` `.figure`, `:149` `.figureAmount` | 이번 달 합계 카드의 [이름(보조색) … 금액(오른쪽, body-strong)] 줄. 좁으면 금액이 다음 줄 오른쪽으로 내려간다 | `Amount`(금액 글자만) | 예, C-1 | 같은 짜임이 다른 화면 7곳에 있다 | 높음 |
| `Home.module.css:181` `.sums`, `:185` `.balanceTotal`, `:189` `.balanceKind` | 계좌 잔액 카드의 모든 계좌 합계 줄(굵게)과 종류별 줄. 이름·금액 줄은 `AmountRow`가 그린다(#527) | `AmountRow`(이미 씀) | 아니오(옮김 끝) | 이 칸은 #527 전에는 이름·잔액 줄 CSS를 직접 가졌다. 지금은 합계 줄 굵기(`weight="total"`)와 간격만 화면 CSS에 남는다 | — |
| `Home.module.css:219` `.failure`, `:225` `.failureTitle`, `:230` `.failureDescription`, `:237` `.retry` (`HomePage.tsx:198`) | 카드 안 "불러오지 못했어요." + 둘째 줄 + 글자 버튼 "다시 시도". 문구와 연결 없음 분기를 화면이 직접 쓴다 | `LoadFailure`(같은 문구·분기, 화면 크기 `ScreenMessage`), `RetryMessage` | 예, C-3 | 문구와 연결 없음 동작이 `LoadFailure`와 두 벌이다. 문구가 바뀌면 한쪽만 고쳐질 수 있다. `LoadFailure`는 화면 가운데 크기라 카드 안 크기 선택지가 필요하다(추정) | 높음 |
| `Home.module.css:91` `.basis` | "10:42 기준" 보조 글자 | 없음 | 예, C-5 | 4곳 되풀이 | 중간 |
| `Home.module.css:157` `.pendingNote` | 카드 아래 캡션 한 줄 | 없음 | 아니오 | 글자 토큰 한 줄뿐이다 | — |
| `Home.module.css:56` `.title` | 휴대폰에서 숨기고 1024px 이상에서 보이는 화면 이름 | `screenTitle.ts` | 아니오(C-8 참고) | 넓은 화면에서만 보이는 예외라 숨김 글자와 다르다 | 낮음 |
| `OneLineResult.module.css:72` `.wide` | 넓은 화면 한 줄 입력 결과 위 1px 선 | 없음 | 아니오 | 한 곳. 선 하나 | 낮음 |

### 3.2 내역 목록 (`features/transactions/TransactionList.module.css`, `DayGroup.tsx`)

| 파일:줄 | 지금 모양 | 비슷한 공통 컴포넌트 | 옮길 후보 | 이유 | 우선순위 |
|---|---|---|---|---|---|
| `:37` `.total`, `:44` `.totalName`, `:49` `.totalAmount` | 합계 카드의 [이름 … 금액(title)] 줄. 1024px 이상은 오른쪽으로 모여 한 줄 | `Amount` | 예, C-1 | 통계 합계(`MonthlyStats.module.css:63`)와 거의 같은 코드다. 넓은 화면 배치만 다르다 | 높음 |
| `:149` `.row`, `:204` `.row:active`, `:210` `.row:hover`, `:216` `.row:focus-visible` | 거래 줄: [아이콘 40 · 제목·둘째 줄 · 금액] 격자, 누름·올림 `--color-press`, 휴대폰에서 초점선을 안쪽에 | `ListRow`(아이콘 + 이름만), `CategoryIcon` | 예, C-2 | guide.md 10.5 "거래 줄"은 컴포넌트 목록에 있는데 코드는 화면 CSS다. 홈 최근 거래도 이 `DayGroup`을 쓴다 | 높음 |
| `:247` `.first`, `:265` `.title`, `:275` `.amount` | 거래 줄 첫 줄의 제목 … 금액 | `Amount` | 예, C-1 | 위와 같다. 제목을 한 줄로 자르는 것만 다르다 | 높음 |
| `:83` `.dayHead`, `:100` `.date`, `:107` `.daySums` | 날짜 묶음 머리(붙어 있는 머리, 날짜 + 그날 합계) | 없음 | 예, C-2와 함께 | guide.md 10.5 "날짜 묶음 머리". 내역 하나에서만 쓰여 거래 줄과 같이 옮기면 된다 | 중간 |
| `:170` `.cardGroup`, `:179`, `:185` `.onCard`, `:200` | 카드 안 날짜 묶음. `Card` 안에서 음수 여백(-20px)으로 카드 여백을 지우고 `--radius-16`과 바탕을 다시 그린다 | `Card` | 예, C-7 | 카드 모서리·여백 값을 화면이 다시 쓴다. `Card`의 모서리나 여백이 바뀌면 어긋난다 | 중간 |
| `:162` `.highlighted` | 방금 고친 줄을 `--color-surface`로 칠함 | 없음 | 예, C-2의 상태로 | 거래 줄 상태라 줄과 같이 옮긴다 | 중간 |
| `:329` `.basis` | "10:42 기준" | 없음 | 예, C-5 | | 중간 |
| `:342` `.outOfRange` | 가운데 맞춘 보조 글자 한 줄(범위 밖 안내) | `EmptyState`(추정: 모양이 다르다) | 아니오 | 목록 끝의 한 줄 안내라 빈 상태와 쓰임이 다르다(추정) | 낮음 |
| `:351` `.announcement` | 화면에서 숨긴 읽기 글자 | 없음 | 예, C-8 | | 낮음 |

### 3.3 달력 (`features/transactions/CalendarPage.module.css`)

| 파일:줄 | 지금 모양 | 비슷한 공통 컴포넌트 | 옮길 후보 | 이유 | 우선순위 |
|---|---|---|---|---|---|
| `:63` `.day`, `:74`, `:80`, `:86`, `:92`, `:98` | 날짜 칸: 모서리 12px, 누름·올림 `--color-press`, 고른 날 `--color-surface`, 초점선 | `Calendar`(날짜 고르기용 한 달 달력) | 아니오 | 칸 안에 그날 합계를 넣는 달력이라 날짜 고르기 달력과 하는 일이 다르다. 따로 두고 칸 모양은 `Calendar`와 같은 토큰을 쓴다(designer #494) | 낮음 |
| `:114` `.day[aria-current='date'] .number` | 오늘 날짜 둥근 테두리(accent) | `Calendar`의 오늘 표시(추정) | 아니오 | 위와 같다 | 낮음 |
| `:147` `.dot` | 8px 점(그날 거래가 있다는 표시) | 범례 점 `--size-legend-dot`(StackedBar) | 아니오 | 크기는 범례 점과 같은 `--size-legend-dot`이다(designer #494) | 낮음 |
| `:18` `.monthColumn` | 휴대폰에서 달력 아래 1px 선 | 없음 | 아니오 | 한 곳 | 낮음 |

### 3.4 거래 상세·충돌 (`features/transactions/`)

| 파일:줄 | 지금 모양 | 비슷한 공통 컴포넌트 | 옮길 후보 | 이유 | 우선순위 |
|---|---|---|---|---|---|
| `TransactionDetail.module.css:32` `.head`, `:45` `.amount` | 맨 위 [유형 … 금액(title)] | `Amount`, `HeroAmount` | 예, C-1 | 이름·금액 줄과 같은 짜임 | 높음 |
| `TransactionDetail.module.css:26` `.summary` | 맨 위 묶음 아래 1px 선 | 없음 | 아니오 | 한 곳 | 낮음 |
| `TransactionDetail.module.css:72` `.item`, `:80` `.name`, `:88` `.value` | [이름(보조색) … 값(오른쪽)] 목록, 좁으면 위아래로 | 없음 | 예, C-9 | 충돌 비교와 같은 "이름-값" 목록이다 | 낮음 |
| `ConflictPanel.module.css:73` `.columns`, `:93` `.row`, `:104` `.value` | 두 칸 비교 표(내 값 / 서버 값), 좁으면 한 칸 | 없음 | 예, C-9 | 위와 같다 | 낮음 |
| `ConflictPanel.module.css:180` `.latest`, `:197`, `:210` `.latestAmount` | 중복 후보 줄: [제목·둘째 줄 … 금액] | 거래 줄(3.2) | 예, C-1 | 거래 줄의 아이콘 없는 모양이다 | 중간 |
| `ConflictPanel.module.css:25` `.actions`, `:42` `.actions > div` | 버튼 두 개를 반반으로 나누고 좁으면 한 줄씩 | `Button` | 아니오(추정) | 배치만 정한다. 같은 배치가 `OneLineResult.module.css:52`에도 있어 되풀이가 늘면 다시 본다 | 낮음 |
| `ConflictPanel.module.css:127` `.label` | 좁을 때만 보이는 숨긴 글자 | 없음 | 아니오 | 좁을 때 보이는 예외라 C-8과 다르다 | 낮음 |

### 3.5 계좌 (`features/accounts/Accounts.module.css`)

| 파일:줄 | 지금 모양 | 비슷한 공통 컴포넌트 | 옮길 후보 | 이유 | 우선순위 |
|---|---|---|---|---|---|
| `:16` `.row`, `:20` `.total` | 계좌 줄과 모든 계좌 합계 줄의 [이름 … 잔액]. 줄 짜임은 `AmountRow`가 그리고 화면 CSS는 안쪽 여백(`--bleed`)과 합계 줄 위아래 간격만 정한다(#527) | `AmountRow`(이미 씀) | 아니오(옮김 끝) | 이 칸은 #527 전에는 `.name`, `.amount`를 직접 가졌다 | — |
| `:99` `.link`, `:105`, `:111`, `:116` | 누르면 계좌 수정으로 가는 줄. 누름·올림 `--color-press`, 휴대폰 초점선 안쪽 | `ListRow`의 `ListLink` | 예, C-2 | `ListLink`와 누름·초점 규칙이 같고 오른쪽에 금액만 더 있다 | 높음 |
| `:67` `.group`, `:76` `.head` | 계좌 종류 묶음: 위 1px 선 + 묶음 이름·합계 | `ListRow`의 `ListGroup`(추정: 모양이 다르다) | 아니오(추정) | 다른 목록은 카드로 묶는데 계좌만 선으로 묶는다. 카드로 바꿀지는 시안 C 뒤 designer 판단 | 낮음 |
| `:55` `.basis` | "10:42 기준" | 없음 | 예, C-5 | | 중간 |

### 3.6 카테고리 (`features/categories/Categories.module.css`)

| 파일:줄 | 지금 모양 | 비슷한 공통 컴포넌트 | 옮길 후보 | 이유 | 우선순위 |
|---|---|---|---|---|---|
| `:22` `.row`, `:41` `.uncategorized` | [카테고리 아이콘 · 이름 (· 칩)] 줄, 높이 `--size-row` | `ListRow`(아이콘 + 이름), `CategoryIcon` | 예, C-2 | 누를 수 없는 줄이라 `ListRow`에 "누르지 않는 줄"이 있으면 옮길 수 있다(추정) | 중간 |
| `:57` `.iconSpace` | 아이콘 없는 하위 카테고리의 빈 자리(40px) | `CategoryIcon` | 예, C-2와 함께 | 줄 컴포넌트가 아이콘 자리를 가지면 필요 없다 | 낮음 |

### 3.7 통계 (`features/stats/MonthlyStats.module.css`)

| 파일:줄 | 지금 모양 | 비슷한 공통 컴포넌트 | 옮길 후보 | 이유 | 우선순위 |
|---|---|---|---|---|---|
| `:63` `.total`, `:70`, `:75` `.totalAmount` | 합계 카드 [이름 … 금액], 1024px 이상 두 칸(이름 위, 금액 아래) | `Amount` | 예, C-1 | 내역 합계(3.2)와 같은 코드 | 높음 |
| `:114` `.skeletonTrack` (`MonthlyStatsSkeleton.tsx:27`) | 누적 막대 자리 뼈대: 높이 `--size-stacked-bar`, 둥근 `--color-border` 막대 | `Skeleton`(`SkeletonBar`는 글자 줄만), `StackedBar` | 예, C-4 | 막대 높이·모서리를 `StackedBar`와 따로 쓴다. 막대 모양이 바뀌면 뼈대만 남는다 | 중간 |
| `:133` `.skeletonGauge` (`MonthlyStatsSkeleton.tsx:47`) | 카테고리 게이지 자리 뼈대 | `Skeleton`, `CategoryGaugeList` | 예, C-4 | 위와 같다 | 중간 |
| `:42` `.basis` | "10:42 기준" | 없음 | 예, C-5 | | 중간 |
| `:20` `.title` | 화면에서 숨긴 화면 이름 | 없음 | 예, C-8 | | 낮음 |

### 3.8 보내지 않은 입력 (`features/pending/Pending.module.css`)

| 파일:줄 | 지금 모양 | 비슷한 공통 컴포넌트 | 옮길 후보 | 이유 | 우선순위 |
|---|---|---|---|---|---|
| `:54` `.main`, `:63` `.title`, `:69` `.amount` | [가맹점·내용 … 금액] | `Amount` | 예, C-1 | 같은 짜임 | 높음 |
| `:79` `.fixable`, `:85` `.pressable`, `:90`, `:96` | 고칠 수 있는 줄: 화면 끝까지 넓힌 누름 바탕 `--color-press`. 줄 안 버튼을 누를 때는 바탕을 깔지 않는다 | 거래 줄(C-2) | 예, C-2 | 주석에 "거래 줄처럼"이라고 적혀 있다. 줄 안에 버튼이 있는 경우를 C-2가 다뤄야 한다 | 중간 |
| `:36` `.row`, `:43` `.meta` | 줄 짜임(위아래 12, 줄 안 4) | 거래 줄 | 예, C-2와 함께 | | 중간 |
| `:130` `.spoken` | 숨긴 읽기 글자 | 없음 | 예, C-8 | | 낮음 |

### 3.9 동기화·연결 (`features/sync/`, `features/connection/`)

| 파일:줄 | 지금 모양 | 비슷한 공통 컴포넌트 | 옮길 후보 | 이유 | 우선순위 |
|---|---|---|---|---|---|
| `SyncStatus.module.css:5` `.syncStatus`, `:20` | 맨 위 줄의 동기화 상태 링크: 44px, 모서리 `--radius-10`, 올림 `--color-press` | `Button`의 아이콘·글자 버튼(추정) | 아니오(추정) | 글자 버튼과 모양이 가까우나 링크이고 숫자 여러 개를 담는다. 같은 모양인지 designer 확인 필요 | 낮음 |
| `SidebarSync.module.css:5` `.counts`, `:15`, `:20` | 사이드바 동기화 줄: 누름·올림 `--color-press`, 고른 상태 accent 글자 | 사이드바 메뉴 줄(`app/`, 추정) | 아니오 | 사이드바 안 한 곳 | 낮음 |
| `ConnectionBand.module.css:13` `.bar` | 연결 없음 띠: `--color-border` 바탕, 아이콘 + 보조 글자, 맨 위에 붙음 | `Notice`(알림 띠, 아이콘 + 글자) | 아니오(추정) | 모양은 비슷하나 `Notice`는 화면 안 안내이고 이것은 앱 틀에 붙는 띠다. 바탕 색이 같은지 designer 확인 필요 | 낮음 |
| `SyncStatus.module.css:40`, `ConnectionBand.module.css:31` `.spoken` | 숨긴 읽기 글자 | 없음 | 예, C-8 | | 낮음 |

### 3.10 시작·가입 (`features/welcome/`, `features/auth/`)

| 파일:줄 | 지금 모양 | 비슷한 공통 컴포넌트 | 옮길 후보 | 이유 | 우선순위 |
|---|---|---|---|---|---|
| `Welcome.module.css:17` `.bottom`, `:132` | 휴대폰 아래 고정 버튼 띠: 위 1px 선, `--color-surface` 바탕, 안전 영역. 넓은 화면에서 선·바탕 없음 | `FullScreenForm`의 `.bottom`(`FullScreenForm.module.css:102`, 같은 값) | 예, C-6 | 같은 값을 세 곳이 따로 쓴다 | 중간 |
| `SignupPage.module.css:20` `.bottom`, `:56` | 위와 같다 | `FullScreenForm`의 `.bottom` | 예, C-6 | | 중간 |
| `Welcome.module.css:71` `.chipBar` (`CategoriesStep.tsx:64`) | 카테고리 칩 뼈대: 높이 `--size-chip`, 완전히 둥근 `--color-border` 막대 | `Skeleton`, `StatusChip` | 예, C-4 | 칩 높이를 뼈대가 따로 안다 | 중간 |
| `Welcome.module.css:33` `.spoken` | 숨긴 읽기 글자 | 없음 | 예, C-8 | | 낮음 |

### 3.11 직접 만든 모양이 없는 화면

`more/`(`ListRow` 사용), `export/`(배치와 `~` 글자만), `accounts/AccountFields`, `auth/LoginPage`·`AuthLink`, `transactions/TransactionNew`, `drafts/`, `not-found/`(`ScreenMessage`)에는 바탕·모서리·누름 바탕을 직접 그리는 곳이 없었다. 빈 상태를 보이는 화면(홈, 내역 목록·달력, 거래 입력의 고르기, 계좌, 카테고리, 통계, 보내지 않은 입력)은 모두 `EmptyState`를 쓰고, 칩은 모두 `StatusChip`을 쓴다.

## 4. 후보별 정리

### C-1 이름·금액 줄 — 높음

- 지금: `Home.module.css:134`·`:173`, `TransactionList.module.css:37`·`:247`, `MonthlyStats.module.css:63`, `Accounts.module.css:19`, `Pending.module.css:54`, `TransactionDetail.module.css:32`(8곳). `ConflictPanel.module.css:180`도 비슷하다.
- 공통 짜임: `display: flex; flex-wrap: wrap; align-items: baseline; column-gap: var(--space-12)`, 이름 `flex: 1 1 50%`, 금액 `margin-inline-start: auto; text-align: end`. 이름 자리가 줄의 절반보다 좁아지면 금액이 다음 줄 오른쪽으로 내려간다(큰 글자 대응).
- 다른 것: 금액 글자(body-strong / title), 이름 색(본문 / 보조), 제목을 한 줄로 자르는지, 넓은 화면 배치(내역 합계는 오른쪽 모음, 통계 합계는 두 칸).
- 제안: 이름·금액 두 칸과 금액 글자 단계만 받는 컴포넌트. 넓은 화면 배치는 부르는 쪽 CSS에 남긴다. `Amount`는 그대로 안에서 쓴다.
- 이유: 큰 글자에서 금액이 내려가는 규칙을 고칠 때 8곳을 함께 고쳐야 한다. 실제로 각 파일에 같은 주석이 되풀이돼 있다.

### C-2 누르는 목록 줄 — 높음

- 지금: 거래 줄 `TransactionList.module.css:149`, 계좌 줄 `Accounts.module.css:99`, 고칠 수 있는 보내지 않은 입력 `Pending.module.css:85`, 카테고리 줄 `Categories.module.css:22`(누르지 않음).
- 공통: 높이 `--size-row` 이상, 누름·올림 `--color-press`, 휴대폰에서 화면 끝까지 닿고 초점선을 안쪽(`outline-offset: calc(-1 * var(--focus-ring-width))`)에, 768px 이상에서 바깥에.
- `ListRow`(`ListLink`, `ListButton`)는 같은 누름·초점 규칙을 갖지만 [아이콘 · 이름]만 받는다. 앞 자리(카테고리 아이콘 / 없음), 오른쪽 금액(C-1), 둘째·셋째 줄, 줄 안 버튼, "방금 고친 줄" 상태를 받도록 넓히거나, 같은 규칙을 쓰는 거래 줄 컴포넌트를 따로 둔다. 어느 쪽인지는 designer와 frontend가 정한다.
- 이유: guide.md 10.5가 "목록 줄", "거래 줄"을 컴포넌트로 적었는데 코드에는 화면 CSS만 있다.

### C-3 카드 안 불러오기 실패 — 높음

- 지금: `HomePage.tsx:198`, `Home.module.css:219`~`:239`.
- `LoadFailure`와 같은 문구("불러오지 못했어요.", "잠시 후 다시 시도해 주세요." / "연결되면 자동으로 불러올게요.")를 화면이 직접 쓴다. `LoadFailure`는 `ScreenMessage`(화면 가운데) 크기라 카드 안에 넣지 못해 따로 만든 것으로 보인다(추정).
- 제안: `LoadFailure`에 카드 안 크기 선택지를 더하거나, 문구와 연결 없음 분기만 꺼내 함께 쓴다.
- 이유: 문구·동작 규칙(00-common 4.3)이 두 벌이다. 한 곳뿐이지만 규칙 어긋남 위험이 커서 높음으로 둔다.

### C-4 뼈대 막대 — 중간

- 지금: 통계 `MonthlyStats.module.css:114`(누적 막대), `:133`(게이지), 시작 `Welcome.module.css:71`(칩).
- `Skeleton`의 `SkeletonBar`는 글자 한 줄 자리(name / amount × hero / title / body / label)만 그린다. 막대·게이지·칩 높이와 모서리를 화면이 다시 쓴다.
- 제안: `SkeletonBar`에 모양(막대 / 게이지 / 칩)을 더하거나, `StackedBar`·`CategoryGaugeList`·`StatusChip`이 각자 뼈대 모양을 내보낸다.

### C-5 "기준 시각" 줄 — 중간

- 지금: `Home.module.css:91`, `TransactionList.module.css:329`, `MonthlyStats.module.css:42`, `Accounts.module.css:55`.
- 연결이 없거나 새로 못 불러왔을 때의 "10:42 기준"(캡션, 보조색, 오른쪽). 홈만 카드 머리 안에 있고 나머지 셋은 합계 바로 위다. 다음 요소와의 간격(4px)도 화면마다 따로 쓴다.
- 제안: 시각을 받아 문구와 모양을 같이 그리는 작은 컴포넌트. 시각 형식이 한 곳에 모이는 것도 얻는다(추정: 지금 형식 함수가 공통인지는 확인하지 않았다).

### C-6 아래 고정 버튼 띠 — 중간

- 지금: `Welcome.module.css:17`, `SignupPage.module.css:20`, 그리고 원본 `FullScreenForm.module.css:102`. 세 곳의 휴대폰 값이 같다(위 1px 선, `--color-surface`, 위아래 12 + 안전 영역). 넓은 화면에서 선·바탕을 없애는 것은 시작·가입 둘이 따로 쓴다.
- 제안: `FullScreenForm`의 아래 띠를 꺼내 함께 쓰는 틀.

### C-7 카드 안 날짜 묶음 — 중간

- 지금: `TransactionList.module.css:170` `.cardGroup`(`DayGroup.tsx:49`, `card` 선택지). `Card` 안에서 음수 여백으로 카드 여백 20px을 지우고, 줄 누름 바탕이 모서리 밖으로 나가지 않게 `--radius-16`과 `overflow: clip`을 다시 쓴다.
- 제안: `Card`에 안쪽 여백 없이 내용이 카드 끝까지 닿는 선택지.
- 이유: `Card`의 여백이나 모서리가 바뀌면 이 묶음만 어긋난다.

### C-8 화면에서 숨긴 읽기 글자 — 낮음

- 지금: 같은 7줄(`position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap`)이 `Home.module.css:56`, `TransactionList.module.css:351`, `MonthlyStats.module.css:20`, `Pending.module.css:130`, `SyncStatus.module.css:40`, `ConnectionBand.module.css:31`, `Welcome.module.css:33`, `ConflictPanel.module.css:127`(8곳, `app/TabBar.module.css`·`components/Skeleton`·`components/Field`에도 있다).
- 보이는 모양이 아니라 우선순위는 낮다. `Home`의 `.title`과 `ConflictPanel`의 `.label`은 넓을 때·좁을 때 보이게 바꾸므로 같은 컴포넌트로 옮기면 그 예외를 따로 다뤄야 한다.

### C-9 이름-값 목록 — 낮음

- 지금: 거래 상세 `TransactionDetail.module.css:72`, 충돌 비교 `ConflictPanel.module.css:73`. 둘 다 좁은 폭에서 위아래로 바뀌는 컨테이너 쿼리를 따로 쓴다(13.25em / 14em).
- 두 곳뿐이고 모양(한 칸 / 두 칸)이 달라 지금은 옮길 이득이 적다.

### C-10 한 화면만의 모양 — 낮음, 옮기지 않음

- 달력 날짜 칸·오늘 표시·점(3.3), 계좌 묶음 선(3.5), 동기화 링크·사이드바 동기화(3.9), 연결 띠(3.9), 상세·한 줄 입력의 구분선(3.1, 3.4).
- 지금은 옮기지 않는다. 달력 칸은 `Calendar`와 따로 두고 같은 토큰을 쓴다(designer #494). 연결 띠와 `Notice`, 동기화 링크와 글자 버튼이 같은 모양이어야 하는지는 designer 확인이 필요하다(3절 표의 "추정").

## 5. 옮기는 순서(제안)

1. C-1, C-2: 내역·홈·계좌·보내지 않은 입력의 줄이 한꺼번에 바뀌므로 시안 C OK 뒤 이슈 하나로 시작하고, 화면별로 PR을 나눈다.
2. C-3: 모양이 바뀌지 않아 시안 C와 상관없이 할 수 있다(추정: 카드 안 크기 선택지가 지금 홈 모양과 같게 나오면).
3. C-4~C-7: 각각 작은 이슈.
4. C-8, C-9: 같은 파일을 고칠 때 함께.
