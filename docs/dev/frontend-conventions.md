# web 프론트 컨벤션

- 작성일: 2026-12-01 (main `b607591` 기준)
- 이 문서는 `web/` 코드가 **지금 쓰는 방식**을 적은 것이다. 새 규칙을 만들지 않는다. 코드와 이 문서가 다르면 코드를 보고 이 문서를 고친다.
- 화면의 모양(색, 글자, 간격, 모서리, 상태)의 기준은 [디자인 가이드](../design/guide.md)다. 무엇을 만들지는 `docs/planning/`이 정한다.
- 테스트를 어디에 어떻게 두는지는 [테스트 전략](../qa/test-strategy.md)과 [e2e README](../../e2e/README.md)가 정한다. 여기서는 겹치는 곳을 링크한다.

## 1. 컴포넌트 이름과 props

| 항목 | 지금 쓰는 방식 | 예 |
|---|---|---|
| 파일 이름 | 컴포넌트 이름 그대로 PascalCase `.tsx`. 컴포넌트가 아닌 모듈(계산, 훅 도우미)은 camelCase `.ts` | `components/Amount.tsx`, `components/amountDisplay.ts` |
| export | 파일의 주 컴포넌트 하나는 `export default function 이름`. 한 파일에 컴포넌트가 여럿이면 이름 붙인 export(`export function`)를 쓴다 | `export default function Amount`, `Button.tsx`의 `Button`과 `ButtonLink` |
| props 타입 이름 | `{컴포넌트}Props`. 파일 안에 두고 export하지 않는다. 보통 `interface`이고, 종류에 따라 받는 props가 달라지면 `type` 합집합으로 쓴다 | `interface FieldProps`, `type AmountProps = { kind: 'expense' … } \| { kind: 'balance' … }` |
| 선택 props의 기본값 | 매개변수 구조 분해에서 준다(`defaultProps`를 쓰지 않는다) | `disabled = false, busy = false, type = 'button'` |
| 선택 props의 설명 | 뜻이 이름만으로 안 보이면 타입에 `/** */` 한 줄을 단다 | `/** 처리 중. 비활성이 되고 … */ busy?: boolean` |
| 모양을 고르는 법 | 공통 컴포넌트는 모양을 `kind` 같은 종류 값으로만 고른다. `className`, `style`을 받지 않아 화면에서 덮어쓰지 못한다 | `Button`의 `WithoutLook`, `Amount`의 `kind` |

## 2. CSS Modules

| 항목 | 지금 쓰는 방식 | 예 |
|---|---|---|
| 파일 이름 | 컴포넌트 파일과 같은 이름에 `.module.css`. 여러 컴포넌트가 함께 쓰는 배치는 소문자 이름 | `Button.module.css`, `components/layout.module.css` |
| 불러오기 | `import styles from './이름.module.css'` | |
| 클래스 이름 | camelCase. 종류별 클래스는 종류 값과 맞춘 이름을 객체로 고른다 | `styles.textDanger`, `const kindClasses = { 'text-danger': styles.textDanger }` |
| 예외 | 데이터의 키를 그대로 클래스로 쓰는 곳은 키 모양을 따른다 | `CategoryIcon.module.css`의 `.side-income`(카테고리 색 키) |
| 전역 클래스 | `src/styles/base.css`에만 있다 | `tabular-nums` |
| 인라인 `style` | CSS 변수로 값을 넘길 때만 쓴다. 모양 값을 직접 넣지 않는다 | `MonthlyStatsPage.tsx`의 `style={{ '--share': '42%' }}`(막대 길이), CSS가 `var(--share)`를 쓴다 |
| 공통 컴포넌트를 덮을 때 | 공통 컴포넌트가 정한 속성을 같이 붙는 클래스가 덮을 때는 덮는 쪽의 특정성을 올린다(같은 클래스를 두 번 적는다). 파일 차례로 이기게 두지 않는다. 올린 규칙이 원래 지던 같은 요소의 수정자 규칙(`.title`, `.large` 등)을 새로 이기면 그 수정자도 같이 올려 이기던 쪽이 그대로 이기게 한다(#806) | `.item.item`(`SegmentedLinks.module.css`가 `SegmentedChoice`의 `.option`을 덮는다) |

## 3. 토큰만 쓰기

근거: [디자인 가이드](../design/guide.md) 1절("새 값은 owner에게 묻는다"), 2·4·5절. 값은 [`web/src/styles/tokens.css`](../../web/src/styles/tokens.css)에만 있다.

- 색, 간격, 모서리, 글자 크기, 그림자, 요소 크기는 `tokens.css`의 CSS 변수(`--color-*`, `--space-*`, `--radius-*`, `--text-*`, `--size-*` 등)로만 쓴다. 직접 값(`#0F7B5F`, `12px`)을 쓰지 않는다.
- 토큰에 없는 값이 필요하면 만들지 않고 owner에게 묻는다. 정해지면 guide.md와 tokens.css에 함께 더한다(guide.md 1절).
- 화면을 그리기 전에 공통 컴포넌트(`web/src/components/`)를 먼저 쓴다. 목록과 상태는 guide.md 10절, 실제 모양은 5절의 카탈로그에서 본다.
- 계산이 필요하면 토큰을 `calc()`로 묶는다: `calc(var(--space-12) + 1px - var(--border-width))`.

### 3.1 검사 두 가지

| 검사 | 언제 | 보는 파일 | 보는 것 |
|---|---|---|---|
| stylelint ([`web/stylelint.config.js`](../../web/stylelint.config.js)) | `npm run lint`(CI의 web lint 단계) | `web/src/**/*.module.css` | hex 색, 색 이름, 색 함수(`rgb()`, `hsl()`, `oklch()`, `color-mix()` 등), 0과 1px 밖의 px 값, `ms`·`s` 시간 값(시간은 `--motion-*` 토큰, guide.md 7.7) |
| vitest ([`web/tests/css-token-rules.test.ts`](../../web/tests/css-token-rules.test.ts)) | `npm test` | `tokens.css`를 뺀 `web/src/**/*.css`(전역 스타일 포함) | 색은 위와 같다. px는 간격 척도 값(4, 8, 12, 16, 24, 32, 40)을 직접 써도 허용한다(stylelint는 0과 1px 밖을 모두 막는다). 더해 rem 값과 미디어 조건의 화면 폭도 본다 |

stylelint는 화면 CSS를 고치는 사람이 테스트를 돌리기 전에 lint에서 바로 알도록 둔 것이다. 더 넓은 기준은 vitest 검사가 본다.

stylelint가 허용하는 것과 이유:

| 허용 | 이유 |
|---|---|
| `0`, `0px` | 단위와 상관없이 없음이다. `max(0px, …)`처럼 단위가 필요한 계산도 있다 |
| `1px`, `-1px` | 1px 선(테두리, 구분선)과 그 선만큼 당기는 값. guide.md 4절의 예외다. 2px 선은 토큰(`--focus-ring-width`, `--border-width-strong`)으로 쓴다 |
| `transparent`, `currentColor`, `inherit` | 새 색을 만들지 않는 키워드다 |
| 미디어·컨테이너 쿼리의 조건(`@media (min-width: 1024px)`) | 조건 안에서는 CSS 변수를 쓸 수 없다. 화면 폭은 guide.md 9.1의 값만 쓴다(vitest 검사가 본다) |
| `src/styles/`(tokens.css, base.css, fonts.css) | 토큰을 정의하거나 전역 스타일이라 stylelint가 보지 않는다. base.css와 fonts.css는 vitest 검사가 본다 |

- 예외 목록(파일·줄 단위로 봐주는 위반)은 **0개**다. 2026-12-01에 66개 파일에서 위반이 없었다. 위반을 봐주어야 하면 그 줄에 `/* stylelint-disable-next-line 규칙 이름 -- 이유 */`를 달고 리뷰에서 이유를 본다.
- 오류 문구는 이 절을 가리킨다.

## 4. 접근성 이름

| 항목 | 지금 쓰는 방식 | 예 |
|---|---|---|
| 입력칸의 이름 | 공통 `Field`가 `<label>`과 `useId`로 칸을 잇는다. 이름을 숨겨야 하면 `labelHidden`을 쓴다(보이지 않아도 읽힌다). 도움말·오류는 `aria-describedby`로 잇는다 | `TextField`, `AmountField` |
| 아이콘만 있는 버튼 | `aria-label`이 타입에서 필수다 | `<Button kind="icon" icon={…} aria-label="닫기" />` |
| 금액 | 화면에 보이는 글자가 곧 접근 이름이다("895,700원", "-5,000원", "+50,000원"). 링크나 버튼의 이름에 금액을 넣을 때도 같은 함수 `amountText`로 만든다 | `AccountsPage.tsx`의 `aria-label={`${account.name} ${amountText('balance', …)}, 수정`}` |
| 색만으로 뜻을 전하지 않음 | 수입 "+", 환불·취소 칩 글자, 예산 "초과" 글자를 함께 쓴다 | guide.md 1절 |
| 터치 영역 | 누르는 것은 44px 이상이다. `min-width`/`min-height: var(--size-touch)`(44px)를 쓴다. 고르는 칩(32px)도 누르는 영역은 44px이다 | guide.md 4.1 |
| 초점 | 초점 테두리는 `--focus-ring-width`, `--focus-ring-offset`으로 그린다 | guide.md 7.8 |

## 5. 테스트에서 요소 찾기

- 찾는 순서는 `getByRole`(이름으로) → `getByLabelText` → `getByText`이고 `getByTestId`는 마지막이다. role로 찾지 못하면 테스트를 우회하지 말고 접근성 결함으로 본다([e2e README](../../e2e/README.md) "쓰는 규칙"과 같다). 지금 `web/tests`도 대부분 `getByRole`이다.
- 금액은 화면에 보이는 글자 그대로 적는다(`'987,700원'`). 접근 이름은 `getByRole(…, { name: '895,700원' })`로 본다.
  - 금액 뒤 "원"을 따로 감싸는 #438(PR #458)에서 금액 요소를 보이는 글자 전체로 찾는 도우미 `byAmount`(`web/tests/support/amount.ts`)가 생긴다. 머지되면 금액을 `getByText`로 찾는 곳은 `getByText(byAmount('25,000원'))`로 쓴다.
- 날짜·시각은 `lib/clock`의 `now()`로 읽고, 테스트는 `tests/support/clock.ts`의 `setDeviceClock`으로 렌더 전에 맞춘다. 가짜 타이머, msw 핸들러 비우기(`mockServer.ts`), 화면을 옮긴 뒤 읽기(`untilShown`)는 [테스트 전략](../qa/test-strategy.md) 8절을 따른다.
- 테스트 파일은 `web/tests/`에 둔다(`tests/**/*.test.{ts,tsx}`만 돈다). 공용 도우미는 `web/tests/support/`에 있다.

## 6. 컴포넌트 카탈로그와 화면 사진 비교

- 개발 서버(`npm run dev`)에서만 `/dev/components`가 열린다(`web/src/dev/ComponentCatalog.tsx`, #449). 공통 컴포넌트를 상태별로, 밝은·어두운 화면으로 늘어놓는다. 운영 빌드에는 들지 않는다.
- 공통 컴포넌트를 더하면 카탈로그에도 견본을 더한다.
- e2e의 `tests/component-catalog.spec.ts`(#450)가 카탈로그를 기준 이미지와 견준다. **공통 컴포넌트의 모양을 바꾸면 기준 이미지를 다시 만든다.** 기준 이미지는 CI(리눅스)가 찍은 것만 쓰고 맥에서 만든 것을 넣지 않는다. 만드는 법은 [e2e README "기준 이미지를 만들고 바꾸는 법"](../../e2e/README.md#기준-이미지를-만들고-바꾸는-법)에 있다.

## 7. 화면 전환

- 경로 이동(주소가 바뀌는 것)은 react-router의 `viewTransition`, 주소가 바뀌지 않는 화면 안의 바뀜은 React `<ViewTransition>`으로 하고 한 이동에 둘을 섞지 않는다. 경로 이동에 라우터의 것을 쓰는 까닭은 뒤로 가기에 전환을 열 수 있고 새 화면을 찍지 않을 수 있어서다(#102 2026-12-06).
- 경로 이동은 앱의 `Link`에 `motion`(종류는 `components/screenMotion.ts`)을 준다. 모양은 `styles/screenMotion.css`가 `<html data-screen-motion>`을 보고 고르고, 시간은 CSS의 `var(--motion-*)`다(JS로 읽지 않는다). 뒤로 가기는 `app/ScreenMotion.tsx`가 거꾸로 돌린다(#771). 코드로 옮기는 이동(`navigate`)은 `components/useMovingNavigate.ts` 하나로 연다. 라우터의 `viewTransition`을 여러 곳에서 부르지 않는다(#772).
- 라우터가 연 전환은 뿌리(`:root`)를 찍지 않고 앞 화면 칸(AppLayout `.screen`)만 찍는다(`<html data-screen-moving>`). 새 화면과 하단 탭은 찍지 않고 살아 있는 채로 움직인다. Chromium·WebKit 모두 전환이 도는 동안 찍힌 요소에는 누름을 보내지 않고, 뿌리를 찍으면 모든 누름을 뿌리로 보내 화면을 누를 수 없다(guide 7.2). 움직이는 중에 누를 요소에 `view-transition-name`을 붙이지 않는다. 달 넘기기(`month-*`)는 화면 칸 대신 달 이름과 그 달 내용(화면이 `MonthNavigation.module.css`의 `monthBody`를 composes)만 찍고, 앞 달·다음 달 버튼은 찍지 않는다(#772).
- `app/ScreenMotion.tsx`는 첫 화면 JS 밖의 조각이고 첫 그림 뒤에 받는다(`app/ScreenMotionLoader.tsx`, #806). 받아 그리기 전에는 `<html data-screen-motion-ready>`가 없어 앱은 전환을 열지 않고(`canMoveScreen`), 라우터가 뒤로 가기에 여는 전환도 뿌리를 찍지 않는다(`styles/screenMotion.css`). 전환을 여는 새 길을 더하면 `canMoveScreen`을 거친다.
