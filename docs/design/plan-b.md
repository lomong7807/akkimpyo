# B안 (2판) 디자인 기준

- 작성일: 2026-11-30
- 상태: owner가 designer의 B안 2판 시안(2026-11-28)을 승인했다. 이 문서는 그 시안의 값을 구현용으로 옮긴 것이다. 아직 앱에는 적용하지 않았다.
- 적용 이슈: [#427](https://github.com/lomong7807/akkimpyo/issues/427) 토큰·카드, [#422](https://github.com/lomong7807/akkimpyo/issues/422) 아이콘, [#423](https://github.com/lomong7807/akkimpyo/issues/423) 홈, [#424](https://github.com/lomong7807/akkimpyo/issues/424) 내역, [#425](https://github.com/lomong7807/akkimpyo/issues/425) 거래 입력, [#426](https://github.com/lomong7807/akkimpyo/issues/426) 카테고리
- 기준 그림: [plan-b/](plan-b/). 파일 이름은 `화면-폭-모드.png`이다. 그림마다 왼쪽이 지금, 오른쪽이 B안이다.

이 문서와 [tokens.md](tokens.md), [components.md](components.md), [layout-decisions.md](layout-decisions.md)가 어긋나면 이 문서가 맞다. 어긋나는 곳은 8절에 모았다. 각 적용 이슈가 끝나면 그 문서의 값을 이 문서에 맞게 고친다.

## 1. 원칙

- 그라데이션, 유리 효과, 빛나는 효과, 이모지, 일러스트를 쓰지 않는다.
- 강조색은 초록 `--color-accent` 하나뿐이다. 카테고리 색은 옅은 원 위에 같은 색조의 아이콘을 얹어, 강조로 읽히지 않게 한다.
- 바탕은 지금의 `--color-bg`(회색) 그대로다. 구역은 흰 카드로 나눈다. 카드 안은 구분선 대신 여백으로 나눈다.

## 2. 토큰

이름은 `web/src/styles/tokens.css`의 규칙을 따른다. 값을 바꿀 수 있는 이름은 값만 바꾼다. 이름에 px 숫자가 들어 있어 값만 바꿀 수 없는 것은 새 이름을 더한다.

| 토큰 | 지금 | B안 | 구분 | 쓰는 곳 | 이유 |
|------|------|-----|------|---------|------|
| `--radius-16` | 없음 | `1rem` (16px) | 새로 더함 | 카드 | 카드를 지금(12px)보다 둥글게 해 구역 묶음이 먼저 보이게 한다. `--radius-12`는 시트, 가운데 창, 펼친 판, 토스트에 그대로 쓴다 |
| `--space-20` | 없음 | `1.25rem` (20px) | 새로 더함 | 카드 안쪽 여백(네 방향) | 16px은 카드 모서리 16px과 붙어 보이고 24px은 휴대폰 폭에서 내용이 좁아진다. owner 결정 3의 간격 척도에 20을 더한다 |
| `--text-card-title` | 없음 | `700 1.0625rem/1.5rem` (17/24) | 새로 더함 | 카드 머리(11월 합계, 계좌 잔액, 최근 거래) | 본문(16)과 큰 숫자 사이에 머리 단계를 둔다. `--text-title`(20)은 화면 이름에 남긴다 |
| `--text-hero` | `700 2rem/2.5rem` (32/40) | `700 2.25rem/2.75rem` (36/44) | 값 바꿈 | 홈의 이번 달 지출 | 화면에서 가장 중요한 숫자를 한 단계 키운다 |
| `--text-amount-input` | 없음 | `700 2rem/2.5rem` (32/40) | 새로 더함 | 거래 입력의 금액 칸 | 지금의 `--text-hero` 값이다. owner 결정 8(`--text-title` 20px)을 바꾼다 |
| `--tracking-amount` | 없음 | `-0.03em` | 새로 더함 | `--text-hero`, `--text-amount-input`의 숫자 | 큰 숫자의 자릿수가 벌어져 보이지 않게 한다 |
| `--text-unit-size` | 없음 | `0.8em` | 새로 더함 | 금액 뒤의 "원" | 숫자를 먼저 읽게 한다. 색은 기존 `--color-text-secondary`다 |
| `--width-content-wide` | `45rem` (720) | `60rem` (960) | 값 바꿈 | 넓은 화면(1024px 이상)의 본문 폭 | 1280px에서 홈 두 칸이 좁았다 |
| `--width-content-history` | 없음 | `45rem` (720) | 새로 더함 | 넓은 화면의 내역 목록 | 내역은 지금 폭을 유지한다. 줄이 너무 길면 금액과 이름이 멀어진다 |
| `--size-category-icon` | 없음 | `2.5rem` (40) | 새로 더함 | 카테고리 아이콘 원(목록, 카테고리 고르기, 홈과 내역의 거래 줄) | 5절 |
| `--size-category-icon-small` | 없음 | `1.75rem` (28) | 새로 더함 | 거래 입력의 카테고리 칸 | 5절 |
| `--color-category-{키}` | 없음 | 3절 표 | 새로 더함 | 카테고리 아이콘 색 | 3절 |
| `--color-category-{키}-weak` | 없음 | 3절 표 | 새로 더함 | 카테고리 아이콘 원 바탕 | `--color-accent` / `--color-accent-weak` 짝과 같은 이름 규칙 |
| `--color-press` | 그대로 | 그대로 | 쓰임 더함 | 링크 카드의 hover와 누를 때 바탕 | 4절 |
| `--radius-full` | 그대로 | 그대로 | 쓰임 더함 | 카테고리 아이콘 원, 목록/달력 전환 | 6.2 |

- 이름이 바뀌는 토큰은 없다.
- `--text-card-title`, `--text-amount-input`, `--tracking-amount`, `--text-unit-size`, `--width-content-history`의 이름은 이 문서가 제안한 것이다. frontend가 #427에서 더 맞는 이름을 찾으면 바꾸고 이 표를 고친다.
- 금액은 모두 고정폭 숫자(`tabular-nums`, base.css의 클래스)다. 바뀌지 않는다.

## 3. 카테고리 색

- 값은 designer의 `colors.json`(2026-11-28)에서 만들었다. OKLCH가 기준이고 hex는 그 값을 sRGB로 바꾼 것이다.
- 밝은 화면: 아이콘 `oklch(0.60 0.14 h)`, 원 `oklch(0.95 0.035 h)`.
- 어두운 화면: 아이콘 `oklch(0.78 0.12 h)`, 원 `oklch(0.30 0.05 h)`.
- 기타, 미분류, 이체는 채도 0(회색)이다. 사용자가 만든 카테고리도 같은 회색 원에 태그 아이콘(`tag-fill`)을 쓴다(coordinator 전달, 2026-11-30). 토큰 키는 `neutral` 하나다.
- 계좌 종류(은행, 카드, 현금)도 같은 방식의 색이 있다. 홈의 계좌 잔액이나 계좌 화면에 쓸 때를 위해 같이 적는다.
- 대비는 아이콘 색과 원 바탕 색 사이의 WCAG 대비다(비텍스트 기준 3:1). 이 문서에서 hex로 계산했다. 3:1 미만이면 "⚠ 3:1 미만"을 붙인다. 지금은 없다.

### 밝은 화면

| 카테고리 | 유형 | 토큰 키 | 아이콘(Phosphor fill) | 아이콘 OKLCH | 아이콘 hex | 원 OKLCH | 원 hex | 아이콘:원 대비 |
|---|---|---|---|---|---|---|---|---|
| 식비 | 지출 | `food` | `fork-knife-fill` | oklch(0.60 0.14 50) | #c06325 | oklch(0.95 0.035 50) | #ffe8da | 3.52 |
| 카페·간식 | 지출 | `cafe` | `coffee-fill` | oklch(0.60 0.14 75) | #b07100 | oklch(0.95 0.035 75) | #fdecd5 | 3.48 |
| 교통 | 지출 | `transport` | `bus-fill` | oklch(0.60 0.14 250) | #3284d0 | oklch(0.95 0.035 250) | #ddf1ff | 3.39 |
| 주거·통신 | 지출 | `housing` | `house-fill` | oklch(0.60 0.14 285) | #7971d0 | oklch(0.95 0.035 285) | #ebecff | 3.53 |
| 생활용품 | 지출 | `household` | `basket-fill` | oklch(0.60 0.14 195) | #00989a | oklch(0.95 0.035 195) | #d5f6f6 | 3.08 |
| 의료·건강 | 지출 | `health` | `first-aid-fill` | oklch(0.60 0.14 20) | #c6585d | oklch(0.95 0.035 20) | #ffe6e5 | 3.57 |
| 문화·여가 | 지출 | `culture` | `film-slate-fill` | oklch(0.60 0.14 320) | #a462b4 | oklch(0.95 0.035 320) | #f9e7fe | 3.59 |
| 쇼핑 | 지출 | `shopping` | `shopping-bag-fill` | oklch(0.60 0.14 350) | #bc598c | oklch(0.95 0.035 350) | #ffe5f2 | 3.59 |
| 경조사·선물 | 지출 | `gift` | `gift-fill` | oklch(0.60 0.14 5) | #c35775 | oklch(0.95 0.035 5) | #ffe5eb | 3.57 |
| 교육 | 지출 | `education` | `book-open-fill` | oklch(0.60 0.14 225) | #008fbe | oklch(0.95 0.035 225) | #d7f4ff | 3.22 |
| 기타 | 지출 | `neutral` | `dots-three-circle-fill` | oklch(0.60 0 0) | #808080 | oklch(0.95 0 0) | #eeeeee | 3.40 |
| 미분류 | 지출 | `neutral` | `tag-fill` | oklch(0.60 0 0) | #808080 | oklch(0.95 0 0) | #eeeeee | 3.40 |
| 급여 | 수입 | `salary` | `money-fill` | oklch(0.60 0.14 155) | #1c985a | oklch(0.95 0.035 155) | #ddf6e4 | 3.23 |
| 부수입 | 수입 | `side-income` | `coins-fill` | oklch(0.60 0.14 135) | #599234 | oklch(0.95 0.035 135) | #e5f4dd | 3.28 |
| 용돈 | 수입 | `allowance` | `hand-coins-fill` | oklch(0.60 0.14 175) | #009a7b | oklch(0.95 0.035 175) | #d7f7ed | 3.12 |
| 기타(수입) | 수입 | `neutral` | `dots-three-circle-fill` | oklch(0.60 0 0) | #808080 | oklch(0.95 0 0) | #eeeeee | 3.40 |
| 미분류(수입) | 수입 | `neutral` | `tag-fill` | oklch(0.60 0 0) | #808080 | oklch(0.95 0 0) | #eeeeee | 3.40 |
| 이체 | 이체 | `neutral` | `arrows-left-right-fill` | oklch(0.60 0 0) | #808080 | oklch(0.95 0 0) | #eeeeee | 3.40 |
| 은행 | 계좌 종류 | `bank` | `bank-fill` | oklch(0.60 0.14 240) | #0089ca | oklch(0.95 0.035 240) | #daf2ff | 3.34 |
| 카드 | 계좌 종류 | `card` | `credit-card-fill` | oklch(0.60 0.14 300) | #8e6ac7 | oklch(0.95 0.035 300) | #f2eaff | 3.57 |
| 현금 | 계좌 종류 | `cash` | `wallet-fill` | oklch(0.60 0.14 110) | #868600 | oklch(0.95 0.035 110) | #eff1d6 | 3.36 |

### 어두운 화면

| 카테고리 | 유형 | 토큰 키 | 아이콘(Phosphor fill) | 아이콘 OKLCH | 아이콘 hex | 원 OKLCH | 원 hex | 아이콘:원 대비 |
|---|---|---|---|---|---|---|---|---|
| 식비 | 지출 | `food` | `fork-knife-fill` | oklch(0.78 0.12 50) | #f5a06f | oklch(0.30 0.05 50) | #422616 | 6.67 |
| 카페·간식 | 지출 | `cafe` | `coffee-fill` | oklch(0.78 0.12 75) | #e4ac59 | oklch(0.30 0.05 75) | #3c2a0e | 6.76 |
| 교통 | 지출 | `transport` | `bus-fill` | oklch(0.78 0.12 250) | #7abdff | oklch(0.30 0.05 250) | #192f46 | 6.87 |
| 주거·통신 | 지출 | `housing` | `house-fill` | oklch(0.78 0.12 285) | #afacff | oklch(0.30 0.05 285) | #2b2a46 | 6.68 |
| 생활용품 | 지출 | `household` | `basket-fill` | oklch(0.78 0.12 195) | #3bcfcf | oklch(0.30 0.05 195) | #023536 | 7.04 |
| 의료·건강 | 지출 | `health` | `first-aid-fill` | oklch(0.78 0.12 20) | #fb9797 | oklch(0.30 0.05 20) | #442323 | 6.60 |
| 문화·여가 | 지출 | `culture` | `film-slate-fill` | oklch(0.78 0.12 320) | #d99ee7 | oklch(0.30 0.05 320) | #39253d | 6.64 |
| 쇼핑 | 지출 | `shopping` | `shopping-bag-fill` | oklch(0.78 0.12 350) | #f197c2 | oklch(0.30 0.05 350) | #412331 | 6.59 |
| 경조사·선물 | 지출 | `gift` | `gift-fill` | oklch(0.78 0.12 5) | #f896ad | oklch(0.30 0.05 5) | #43232a | 6.58 |
| 교육 | 지출 | `education` | `book-open-fill` | oklch(0.78 0.12 225) | #51c7f1 | oklch(0.30 0.05 225) | #0a3341 | 6.90 |
| 기타 | 지출 | `neutral` | `dots-three-circle-fill` | oklch(0.78 0 0) | #b7b7b7 | oklch(0.30 0 0) | #2e2e2e | 6.77 |
| 미분류 | 지출 | `neutral` | `tag-fill` | oklch(0.78 0 0) | #b7b7b7 | oklch(0.30 0 0) | #2e2e2e | 6.77 |
| 급여 | 수입 | `salary` | `money-fill` | oklch(0.78 0.12 155) | #73ce95 | oklch(0.30 0.05 155) | #173523 | 7.00 |
| 부수입 | 수입 | `side-income` | `coins-fill` | oklch(0.78 0.12 135) | #96c979 | oklch(0.30 0.05 135) | #233319 | 7.01 |
| 용돈 | 수입 | `allowance` | `hand-coins-fill` | oklch(0.78 0.12 175) | #52d0b3 | oklch(0.30 0.05 175) | #0a362c | 7.00 |
| 기타(수입) | 수입 | `neutral` | `dots-three-circle-fill` | oklch(0.78 0 0) | #b7b7b7 | oklch(0.30 0 0) | #2e2e2e | 6.77 |
| 미분류(수입) | 수입 | `neutral` | `tag-fill` | oklch(0.78 0 0) | #b7b7b7 | oklch(0.30 0 0) | #2e2e2e | 6.77 |
| 이체 | 이체 | `neutral` | `arrows-left-right-fill` | oklch(0.78 0 0) | #b7b7b7 | oklch(0.30 0 0) | #2e2e2e | 6.77 |
| 은행 | 계좌 종류 | `bank` | `bank-fill` | oklch(0.78 0.12 240) | #69c1fc | oklch(0.30 0.05 240) | #133144 | 6.86 |
| 카드 | 계좌 종류 | `card` | `credit-card-fill` | oklch(0.78 0.12 300) | #c3a5f9 | oklch(0.30 0.05 300) | #322843 | 6.62 |
| 현금 | 계좌 종류 | `cash` | `wallet-fill` | oklch(0.78 0.12 110) | #bcbe5e | oklch(0.30 0.05 110) | #2f300f | 6.88 |

측정 요약:

- 밝은 화면: 3.08~3.59. 가장 낮은 것은 생활용품 3.08, 용돈 3.12, 교육 3.22다. 모두 3:1 이상이다.
- 어두운 화면: 6.58~7.04. 모두 3:1 이상이다.
- 참고(기준 대상 아님): 원 바탕과 카드 면(`--color-surface`)의 대비는 밝은 화면 1.14~1.19, 어두운 화면 1.23~1.29다. 원은 아이콘을 받치는 장식이라 3:1을 요구하지 않는다고 판단했다.

## 4. 카드

- 흰 카드다. 바탕은 `--color-surface`, 모서리 `--radius-16`, 안쪽 여백 `--space-20`이다.
- 그림자와 테두리가 없다. 바탕(`--color-bg`)과의 면 색 차이로만 나뉜다.
- 카드 사이는 `--space-12`다.
- 카드 안에 카드를 두지 않는다. 카드 안의 묶음은 여백으로 나눈다. 카드 안에 구분선도 두지 않는다(자산 합계 위 선도 없앤다).
- 머리는 `--text-card-title`이다. 오른쪽에 이동 화살표나 "모두 보기"가 올 수 있다.
- 링크 카드(카드 전체가 다른 화면으로 가는 링크, 예: 계좌 잔액)는 평소 바탕이 카드와 같은 `--color-surface`다. 마우스를 올렸을 때와 누를 때만 `--color-press`를 쓴다. 링크 요소에도 `--radius-16`을 줘서 눌림 바탕이 카드 모서리 밖으로 나오지 않게 한다.

## 5. 숫자와 아이콘

### 5.1 숫자 위계

| 단계 | 값 | 쓰는 곳 |
|------|----|---------|
| 큰 숫자 | `--text-hero` 36/44, 700, `--tracking-amount` | 홈의 이번 달 지출 |
| 입력 금액 | `--text-amount-input` 32/40, 700, `--tracking-amount` | 거래 입력의 금액 칸 |
| 합계 | `--text-title` 20/28, 700 | 내역 맨 위의 수입·지출 합계 |
| 머리 | `--text-card-title` 17/24, 700 | 카드 머리 |
| 본문 금액 | 본문 크기 16/24, 700 | 거래 줄, 계좌 잔액, 홈의 수입·차액 |

- 금액은 고정폭 숫자이고 오른쪽 정렬이다.
- 금액 뒤의 "원"은 `--text-unit-size`(0.8em), `--color-text-secondary`다. 숫자와 "원" 사이는 붙인다(시안은 1px).
- 수입은 지금처럼 `--color-accent`와 "+"다. 이체는 `--color-text-secondary`다. 금액 색과 부호 규칙([tokens.md](tokens.md) 1.4)은 바뀌지 않는다.
- 홈의 이번 달 지출 아래에 "지난달 이때보다 …" 한 줄(`--text-secondary`, `--color-text-secondary`)을 둔다. 비교할 데이터가 없으면 숨긴다. 이 줄의 계산 규칙은 화면설계서에 없다. 8절 확인 필요 B-8이다.

### 5.2 카테고리 아이콘

- [Phosphor Icons](https://phosphoricons.com)의 fill 굵기다. 라이선스 MIT, 출처 <https://github.com/phosphor-icons/core>(시안은 `@phosphor-icons/core` 2.1.1). 앱이 쓰는 `@phosphor-icons/react`와 같은 출처다.
- 카테고리 아이콘만 fill이다. 화면의 다른 아이콘(탭, 상단 바, 버튼)은 지금처럼 Regular다.
- 옅은 색 원 위에 아이콘을 얹는다. 색은 3절이다.

| 자리 | 원 | 아이콘 | 글자와의 간격 |
|------|----|--------|---------------|
| 카테고리 목록, 카테고리 고르기, 홈과 내역의 거래 줄 | `--size-category-icon` 40px | 22px(시안 값) | `--space-12` |
| 거래 입력의 카테고리 칸 | `--size-category-icon-small` 28px | 16px(시안 값) | `--space-8` |

- 카테고리별 아이콘 이름은 3절 표의 "아이콘" 열이다.
- 기타, 미분류, 이체, 사용자가 만든 카테고리는 회색(`neutral`)이다. 미분류도 점선 빈 원이 아니라 회색 원에 태그 아이콘이다.
- 같은 줄에 아이콘은 하나만 둔다. 지출·수입 탭을 바꿔 다시 그릴 때도 하나다(시안 2판에서 고친 것).
- 아이콘은 장식이다(`aria-hidden`). 카테고리 이름 글자가 늘 옆에 있다.

## 6. 화면별 규칙

### 6.1 홈 (#423)

| 폭 | 규칙 | 그림 |
|----|------|------|
| 390 | 한 줄 입력, 이번 달 합계, 계좌 잔액, 최근 거래가 각각 카드다. 카드는 화면 좌우 여백 16px 안에 놓는다. 이번 달 지출은 `--text-hero`, 그 아래 비교 한 줄, 그 아래 수입·차액 줄. 최근 거래 줄은 [아이콘 40 · 이름과 "카테고리 · 계좌" · 금액]이다 | [밝음](plan-b/home-390-light.png), [어두움](plan-b/home-390-dark.png) |
| 1280 | 본문 폭 `--width-content-wide`(60rem). 맨 위 한 줄 입력 카드는 전체 폭이고 그 안의 입력 줄은 35rem(560px)까지다. 그 아래 두 칸(왼쪽 합계와 계좌 잔액, 오른쪽 최근 거래)이고 칸 사이는 `--space-12`다 | [밝음](plan-b/home-1280-light.png), [어두움](plan-b/home-1280-dark.png) |

### 6.2 내역 (#424)

| 폭 | 규칙 | 그림 |
|----|------|------|
| 390 | 맨 위에 "목록 \| 달력" 전환. 그 아래 월 이동, 수입·지출 합계 카드(`--text-title`). 날짜마다 카드 하나이고 카드 머리에 날짜와 그날 합계가 있다. 거래 줄은 [아이콘 40 · 이름과 "카테고리 · 계좌 · 시각" · 금액]이다. 월 이동 줄의 달력 아이콘 버튼은 전환으로 옮기며 없앤다 | [밝음](plan-b/history-390-light.png), [어두움](plan-b/history-390-dark.png) |
| 1280 | 목록 폭은 `--width-content-history`(45rem)까지다. 합계는 한 줄 카드다 | [밝음](plan-b/history-1280-light.png), [어두움](plan-b/history-1280-dark.png) |

- 전환은 알약 모양이다. 바탕 `--color-border`, 모서리 `--radius-full`, 고른 칸은 `--color-surface` 바탕에 `--color-text`, 고르지 않은 칸은 `--color-text-secondary`, 글자는 `--text-label`이다. 시안 CSS의 안쪽 여백(3px, 6px 14px, 간격 2px)은 간격 척도에 없다. #424에서 척도 값으로 맞추고 이 절을 고친다.
- 달력 화면은 지금 모양 그대로다. 시안은 전환 자리만 보였다.

### 6.3 거래 입력 (#425)

| 폭 | 규칙 | 그림 |
|----|------|------|
| 390 | 유형 고르기는 지금 그대로. 금액 칸 글자는 `--text-amount-input`. 칸 묶음(가맹점, 카테고리, 계좌, 날짜)을 카드 하나에 담는다. 칸 이름은 `--color-text-secondary`다. 카테고리 칸은 앞에 28px 아이콘 원이 붙는다 | [밝음](plan-b/input-390-light.png), [어두움](plan-b/input-390-dark.png) |
| 1280 | 시안에서는 폼이 본문 폭(60rem)으로 넓어졌다. 8절 확인 필요 B-3이다 | [밝음](plan-b/input-1280-light.png), [어두움](plan-b/input-1280-dark.png) |

- 카테고리 칸은 아이콘이 앞에 있어 글자 시작선이 다른 칸보다 오른쪽에 있다. 아이콘이 앞에 오는 칸에서 흔한 모양이라 그대로 둔다(designer 판단).

### 6.4 카테고리 목록 (#426)

| 폭 | 규칙 | 그림 |
|----|------|------|
| 390 | 지출·수입 고르기 아래 목록 전체가 카드 하나다. 줄은 [아이콘 40 · 이름], 간격 `--space-12`, 줄 좌우 여백 `--space-20`, 줄 사이 선 없음 | [밝음](plan-b/categories-390-light.png), [어두움](plan-b/categories-390-dark.png) |
| 1280 | 본문 폭(60rem) 안에서 390과 같다 | [밝음](plan-b/categories-1280-light.png), [어두움](plan-b/categories-1280-dark.png) |

### 6.5 카테고리 고르기 (#422, #425)

| 폭 | 규칙 | 그림 |
|----|------|------|
| 390 | 바닥 시트. 찾기 칸 아래 줄마다 [아이콘 40 · 이름], 간격 `--space-12`. 카테고리 목록과 같은 크기다(시안 2판에서 36px → 40px) | [밝음](plan-b/picker-390-light.png), [어두움](plan-b/picker-390-dark.png) |
| 1280 | 카테고리 칸 아래 펼친 판. 줄 모양은 390과 같다 | [밝음](plan-b/picker-1280-light.png), [어두움](plan-b/picker-1280-dark.png) |

## 7. 금지

- 그라데이션, 유리 효과(흐림), 빛나는 효과, 이모지, 일러스트.
- 카드 그림자, 카드 안의 카드.
- 강조색을 하나 더 두는 것. 카테고리 색은 아이콘과 원에만 쓴다. 금액, 글자, 막대, 테두리에 쓰지 않는다.

## 8. 기존 기준과 다른 곳, 확인 필요

### 8.1 B안이 바꾸는 기존 결정

| 기존 | B안 |
|------|-----|
| owner 결정 3: 간격은 4~40 척도만 | 20px(`--space-20`)을 더한다 |
| owner 결정 8: 거래 입력 금액은 `--text-title` 20px | `--text-amount-input` 32px |
| owner 결정 12, designer 결정 13: 홈 구역은 상자 없이 구분선과 여백 | 구역마다 흰 카드, 구분선 없음 |
| [tokens.md](tokens.md) 4절: 카드 모서리 12px | 16px(`--radius-16`) |
| [tokens.md](tokens.md) 7절: 넓은 화면 내용 폭 720px | 60rem. 내역만 45rem |
| [README.md](README.md) 5절, [tokens.md](tokens.md) 8절: 아이콘은 Regular, 20px과 24px만 | 카테고리 아이콘만 fill, 원 40/28px 안에 22/16px |

### 8.2 확인 필요

| # | 내용 | 정할 곳 |
|---|------|---------|
| B-1 | 시안 CSS는 굵기 500을 쓴다("원", 거래 이름, 날짜). owner 결정 3은 500을 쓰지 않는다. 결정 3을 따라 400으로 둘지 | designer, #427 |
| B-2 | 원 안의 아이콘 크기 22px과 16px은 아이콘 크기 토큰(20, 24)에 없다. 새 토큰을 더할지, 20px로 맞출지 | designer, #422 |
| B-3 | 거래 입력(전체 화면 입력)의 넓은 화면 폭. 시안에서는 본문 폭 토큰을 바꾸며 60rem로 넓어졌다. 지금 `--width-full-screen-form`(35rem)을 유지할지 | designer, #425 |
| B-4 | 내역 1280의 오른쪽 칸. 지금 main은 넓은 화면 내역에 오른쪽 칸(거래 상세, #414)이 있다. 밝은 그림(2026-11-28)은 그 전 화면이고, 어두운 그림(2026-11-30)은 오른쪽 칸이 있는 화면이다. 목록 칸 폭과 45rem 규칙이 어떻게 겹치는지 | designer, #424 |
| B-5 | 기본 카테고리와 3절의 토큰 키를 잇는 방법(이름으로 맞출지, 서버 값으로 줄지). 사용자 카테고리는 `neutral`로 정해졌다 | frontend, #422 |
| B-6 | 목록/달력 전환의 고른 칸과 트랙의 대비. 9절 | designer, #424 |
| B-7 | 시안 CSS의 전환 여백(3px, 6px, 14px, 2px)이 간격 척도 밖이다 | #424 |
| B-8 | 홈 비교 한 줄("지난달 이때보다 …")의 계산 규칙이 화면설계서에 없다. 기획 범위를 바꾸는지 | owner |

## 9. 어두운 화면 확인 (2026-11-30)

로컬 스택(compose DB, local 프로파일 서버, vite 개발 서버)과 데모 데이터(거래 21건)로 찍었다. 시안의 `b.css`, `b.js`를 그대로 얹었다. 단 지금 main은 내역·거래 입력 화면의 CSS 모듈 해시가 시안 때와 달라, 시안 CSS의 선택자 해시 3개(`1y5nj`, `o2ndc`, `773vz`)를 지금 값으로 바꿔 얹었다. 값은 바꾸지 않았다.

측정(hex로 계산한 WCAG 대비):

| 곳 | 밝은 화면 | 어두운 화면 | 기준 |
|----|-----------|-------------|------|
| 카테고리 아이콘 : 원 | 3.08~3.59 | 6.58~7.04 | 3:1 통과 |
| 목록/달력 전환의 고른 칸 : 트랙 | 1.24 | 1.28 | 3:1 미만(B-6) |
| 카드 : 바탕 | 1.07 | 1.10 | 기준 대상 아님(판단) |
| "원"(`--color-text-secondary`) : 카드 | 4.73(지금 값) | 6.67 | 본문 4.5:1 통과 |

그림을 보고 판단한 것:

- 목록/달력 전환: 어두운 화면에서 고른 칸이 트랙과 거의 같은 색이다. 고른 상태는 글자색 차이(`--color-text`와 `--color-text-secondary`)로만 보인다. 밝은 화면도 수치는 비슷하나 흰 칸이 더 잘 보였다.
- 카드 경계: 어두운 화면에서 카드와 바탕의 차이가 작다. 그림에서 카드는 구분되었다. 카드는 눌러야 하는 요소가 아니어서 3:1을 요구하지 않는다고 판단했다.
- 카테고리 원: 어두운 원(L 0.30)이 카드 면과 비슷해 원보다 아이콘이 먼저 보인다. 아이콘 대비는 충분하다.
- 그 밖에 글자, 금액, 입력칸 테두리에서 대비가 깨진 곳은 보지 못했다.
