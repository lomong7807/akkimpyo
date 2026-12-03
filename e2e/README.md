# e2e — 끝에서 끝까지 테스트

Playwright로 web 화면을 실제 브라우저에서 돌린다. 무엇을 여기에 두는지는 [테스트 전략](../docs/qa/test-strategy.md)을 따른다.
핵심 흐름만 두고, 계산과 분기는 아래 층(`web/tests/`, `server/`)에서 본다.

| 프로젝트 이름 | 브라우저 | 화면 |
|---|---|---|
| `chromium` | Chromium (`Desktop Chrome`) | 1280×720. 넓은 화면(화면설계서 00-common 2.5, 1024px 이상) |
| `webkit-iphone` | WebKit (`iPhone 17`) | 402×681, 터치. Safari와 같은 엔진이지만 실제 아이폰은 아니다 |

## 실행

테스트는 web 개발 서버와 서버 jar를 함께 띄우고, 서버는 PostgreSQL에 붙는다. 그래서 먼저 셋을 준비한다.

1. DB: 레포 루트에서 `docker compose up -d`(포트 5433). 다른 DB를 쓰려면 `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`를 준다.
   테스트마다 새 사용자로 가입하므로 개발용 DB에 `e2e-…@example.com` 사용자가 쌓인다. 따로 두려면 다른 DB를 준다.
2. 서버 jar: `server/`에서 `./gradlew bootJar`. 서버를 고치면 다시 만든다. `PATH`의 `java`가 21이어야 한다.
3. web 의존성: `web/`에서 `npm ci`.

아래 명령은 `e2e/`에서 실행한다. 2026-11-27에 macOS(arm64), Node 24.3.0 / npm 11.4.2, JDK 21(Corretto 21.0.3)에서 실행해 확인했다.
그때 DB는 compose DB 대신 따로 띄운 `postgres:17` 컨테이너를 `DB_URL`로 주었다.

| 할 일 | 명령 |
|---|---|
| 설치 | `npm ci` |
| 브라우저 설치 (처음 한 번, Playwright 버전을 올린 뒤에도) | `npx playwright install chromium webkit` |
| 전체 실행 (두 브라우저) | `npm test` |
| 한 브라우저만 | `npx playwright test --project=chromium` 또는 `npx playwright test --project=webkit-iphone` |
| 배포 빌드로 도는 흐름 (두 브라우저, `tests/build/`) | `npm run test:build` |

- 테스트를 시작하면 `playwright.config.ts`의 `webServer`가 둘을 띄우고, 끝나면 끈다.
  - 서버 jar를 포트 **8080**으로 띄운다. web 개발 서버가 `/api`를 8080으로 넘기기 때문이다(`web/vite.config.ts`).
    local 프로파일이다. refresh 쿠키의 Secure와 `__Secure-` 접두어가 local에서만 꺼져 http에서도 브라우저가 쿠키를 남긴다.
    가입 허용 목록은 `@example.com`이고, access token 서명 키는 실행마다 무작위로 새로 만든다(어디에도 남기지 않는다).
  - web 개발 서버를 포트 **5180**으로 띄운다. 개발할 때 쓰는 5173과 겹치지 않게 했다.
  - 8080이나 5180을 이미 다른 프로세스가 쓰고 있으면 이어 쓰지 않고 실패한다. 다른 작업의 `bootRun`이 8080을 쓰고 있으면 그것이 끝난 뒤에 돌린다.
- `npm run test:build`는 `playwright.build.config.ts`로 `tests/build/`만 돌린다. web 개발 서버 대신 `web/`에서 `npm run build`를 한 뒤
  `vite preview`로 같은 포트 **5180**에 띄운다(`/api`를 8080으로 넘기는 것은 개발 서버와 같다). 서버 jar는 같은 설정으로 띄운다.
  - 개발 서버는 조각 나눔과 파일 이름이 배포 빌드와 달라, 연결이 없을 때 받으려 한 조각이 없는지 같은 것을 볼 수 없어 따로 둔다(#703).
  - 서버는 웹의 출처(`WEB_ORIGIN`)를 하나만 받아 다른 포트로 띄우면 가입과 로그인이 거절된다. 그래서 같은 포트를 쓰고 `npm test`와
    함께 돌리지 않고 차례로 돌린다. `npm test`는 `tests/build/`를 돌지 않는다.
  - 카탈로그(`/dev/components`)는 개발 서버에만 있어 전체를 배포 빌드로 옮기지 않았다.
  - 빌드는 로컬에서 몇 초다. 실패한 테스트의 기록은 `test-results/build/`에 남는다.
- 서버 로그는 출력에 찍지 않는다(Playwright `webServer`의 기본값).
- 재시도는 0이다. 실패하면 다시 돌려서 덮지 말고 원인을 본다. 실패한 테스트의 기록(trace)은 `test-results/`에 남고,
  그것을 여는 명령은 실패 출력에 함께 찍힌다. trace에는 그 테스트 사용자의 비밀번호와 token이 들어 있다.
- 브라우저의 시간대는 `Asia/Seoul`이다(`timezoneId`). 실행하는 컴퓨터의 시간대에 따라 기기의 오늘이 달라지지 않게 한다.
- 브라우저는 움직임 줄이기를 켠다(`reducedMotion: 'reduce'`, guide.md 7.7). 앱은 이때 `--motion-scale`을 0으로 두어 움직임 시간이 모두 0이다.
  움직임을 보는 `tests/motion.spec.ts`와 사진 비교(`tests/component-catalog.spec.ts`)만 파일 안에서 끈다.
- CI는 `.github/workflows/e2e.yml`이다. PostgreSQL 17 서비스 컨테이너에 붙여 같은 명령으로 돌리고, 실패하면 trace를 7일 동안 아티팩트로 남긴다.
  `npm test`가 끝나면(실패해도) `npm run test:build`를 이어 돌린다.

## 쓰는 규칙

- 요소는 사용자가 보는 것으로 찾는다: `getByRole` → `getByLabel` → `getByText` 순서이고 `getByTestId`는 마지막이다.
  role로 찾지 못하면 테스트를 우회하지 말고 접근성 결함으로 보고한다.
- 기대 동작은 화면설계서(`docs/planning/05-screen-spec/`)와 기능정의서에서 가져오고, 테스트에 근거 위치를 적는다.
  화면이 다르게 동작하면 테스트를 화면에 맞추지 말고 버그로 보고한다.
- 기대 금액은 손으로 계산한 값을 화면에 보이는 글자 그대로("987,700원", "-5,000원") 적고, 계산을 주석으로 둔다.
- 테스트마다 새 이메일로 가입해 데이터를 따로 쓰고(`tests/support/ledger.ts`의 `newUser`), 다른 테스트의 결과에 기대지 않는다.
- 고정 대기(`waitForTimeout`)를 쓰지 않는다. 기다림은 `expect`의 자동 재시도에 맡긴다.
- 서버 응답을 `page.route`로 흉내 내지 않는다. 실제 서버로 돌린다.
  요청 중에 연결이 끊기는 것은 요청을 실제 서버에 보내고(`route.fetch`) 그 응답을 버려(`route.abort`) 만든다(`tests/build/offline-save.spec.ts`).
- 날짜가 걸리는 기대값("이번 달")은 브라우저 시계를 고정해, 월말·자정에 돌려도 같게 한다(`tests/support/clock.ts`의 `fixBrowserClock`).
  - 고정하는 때는 실행을 시작한 날(서울)의 12:00이다. 서버의 시계는 실제 시계라, 브라우저의 오늘을 서버의 오늘과 같은 날로 둬야
    서버의 날짜 범위 검사(P-202, 오늘+1년까지)와 장부 전체 목록(홈의 최근 거래, 서버의 오늘까지)에 어긋나지 않는다.
    실행 도중 자정을 넘으면 서버의 오늘만 하루 뒤로 간다. 달의 중간(15일 등)으로 옮기면 15일 전에 돌릴 때 거래가 서버의 오늘보다 뒤라
    홈의 최근 거래에 없다.
  - 시각 칸의 처음 값(지금 시각)도 "12:00"이 되어 거래 줄의 이름을 리터럴로 적을 수 있다. 날짜 글자("11월 27일 (금)")는 그 날로 만든다.
  - `setFixedTime`은 `Date`만 고정하고 타이머는 그대로 흐른다(토스트가 사라지는 시간 등).
- 값이 그대로인 것("모든 계좌 합계 그대로", "이체는 합계에 들지 않음")만 보면 다시 받기 전의 값으로도 통과한다. 이어서 바뀐 값을 보거나,
  그대로인 값과 바뀐 값이 한 응답에 함께 오는 곳을 본다.

## 지금 있는 흐름

| 파일 | 흐름 | 근거 |
|---|---|---|
| `tests/core-flows.spec.ts` | 흐름 1: 가입 → 첫 실행 안내 → 첫 계좌(은행, 시작 잔액 1,000,000원) → 지출 12,300원 → 홈의 계좌 잔액이 은행 987,700원, 모든 계좌 합계 987,700원. 이번 달 합계가 지출 12,300원, 수입 0원, 넘은 돈 12,300원. 내역의 이번 달 합계가 수입 0원, 지출 12,300원이고, 오늘 묶음(그날 지출 12,300원) 아래 줄 하나 "미분류 12,300원 {오늘} 12:00 미분류 · 월급 통장". 지난달로 옮기면 거래가 없다 | test-strategy.md 3절 1, A-03, C-02, D-04, C-01 (2)·(5), F-111, F-112, P-206, D-01 (1)·(4)·(7)·(8), 02 0.4·0.5 |
| `tests/core-flows.spec.ts` | 흐름 1·4: 카드 계좌(지금 갚을 금액 0원)를 더해 지출 5,000원 → 카드 -5,000원, 이번 달 지출 5,000원. 은행에서 카드로 이체 5,000원 → 은행 995,000원, 카드 0원, 모든 계좌 합계 그대로. 수입 50,000원 → 은행 1,045,000원, 이번 달 지출 5,000원, 수입 +50,000원, 남은 돈 +45,000원(이체가 들지 않음) | test-strategy.md 3절 1·4, G-02, F-502, P-207, F-203, P-205, C-01 (2) |
| `tests/core-flows.spec.ts` | 흐름 2: 흐름 1의 사용자가 로그아웃 → 로그인 → 같은 잔액. 새로 고쳐도 로그인이 남는다(refresh 쿠키) | test-strategy.md 3절 2, M-01, F-016, A-02, ADR 001 결정 1 |
| `tests/core-flows.spec.ts` | 흐름 3: 지출 12,300원을 홈의 최근 거래에서 열어 15,000원으로 고침 → 잔액 985,000원, 이번 달 지출 15,000원. 삭제 → 홈으로 돌아와 잔액 1,000,000원, 지출 0원. 토스트의 "되돌리기" → 잔액 985,000원, 지출 15,000원(고친 값) | test-strategy.md 3절 3, D-06 (1)·(21), D-04 수정, F-208, F-227, F-230, P-205, 00-common 5.7 |
| `tests/login.spec.ts` | 로그인 화면의 칸(이메일, 비밀번호)과 버튼(로그인, 비밀번호 보기)을 role과 이름으로 찾는다 | 01-auth-home-settings.md A-02 요소 (1)~(4) |
| `tests/login.spec.ts` | 비밀번호 보기 버튼이 칸을 보이게 했다가 다시 가린다 | A-02 요소 (3) |
| `tests/signup.spec.ts` | 비밀번호 확인이 다르면 가입을 보내지 않고 그 칸에 "비밀번호가 서로 달라요"를 보이고 초점을 옮긴다 | A-03 예외 처리 "입력값 오류" |
| `tests/signup.spec.ts` | 표시 이름이 20자를 넘으면 가입을 보내지 않고 그 칸에 "1자부터 20자까지 쓸 수 있어요"를 보이고 초점을 옮긴다 | A-03 예외 처리 "입력값 오류" |
| `tests/motion.spec.ts` | 컴포넌트 카탈로그(`/dev/components`)에서 앱의 움직임 토큰 읽기 함수(`web/src/components/motionToken.ts`)가 guide 7.1의 값을 ms·px·수·곡선으로 준다. `--motion-scale` 0.5면 시간 토큰과 버튼의 transition이 반이 된다(처리 중 원은 그대로). 움직임 줄이기면 시간 토큰이 0, 누름 크기 1, 버튼 transition 0초이고 처리 중 원은 0.8초로 돈다 | guide.md 7.1, 7.4, 7.6, 7.7, #769 |
| `tests/component-catalog.spec.ts` | 컴포넌트 카탈로그(`/dev/components`)를 밝은·어두운 화면으로 열어 묶음 8개(버튼, 입력칸, 고르기와 이동, 목록과 카드, 금액과 표시, 안내와 오류, 불러오는 중, 창)를 기준 이미지와 견준다. 리눅스에서만 돈다(아래 "화면 사진 비교") | #450, 공통 컴포넌트 카탈로그 #449 |
| `tests/component-catalog.spec.ts` | 달력, 고르기 목록, 확인 창 4가지(기본, 처리 중, 실패, 누를 수 없음), 바닥 시트, 가운데 창을 하나씩 열어 화면 전체를 기준 이미지와 견준다 | #450 |
| `tests/build/offline-save.spec.ts` (배포 빌드) | 연결이 있을 때 입력 화면에서 지출 12,300원을 채운 뒤 연결을 끊고 저장 → "기기에 저장했어요. 연결되면 보낼게요." 토스트와 홈, B-04 1건, 최근 거래의 줄 끝에 "보내지 않음". 끊긴 동안 받으려 한 JS·CSS 조각이 없다. 다시 연결 → B-04가 사라지고 "보내지 않음"이 빠지며 잔액 987,700원, 이번 달 지출 12,300원(보내지 않은 입력은 잔액과 합계에 들지 않아 서버에 생긴 것이다) | #703, F-103, F-105, D-04 예외 처리 네트워크 오류, 00-common 6.5(B-04), C-01 (10), 작성자 판단 43 |
| `tests/build/offline-save.spec.ts` (배포 빌드) | 지출 4,500원 저장 요청이 서버에 닿아 201로 만들어진 뒤 응답 전에 연결이 끊김 → 같은 토스트, B-04 1건, 조각 요청 없음. 다시 연결 → 같은 거래 id로 다시 보내 서버가 200(이미 저장됨)으로 답하고, B-04가 사라지며 잔액 995,500원, 이번 달 지출 4,500원(두 번 생기지 않음) | #703, P-904, P-225, F-105, ADR 006 결정 3 |


## 화면 사진 비교

`tests/component-catalog.spec.ts`는 `toHaveScreenshot`으로 카탈로그를 기준 이미지와 견준다. 공통 컴포넌트의 모양이 바뀌면 실패한다.

- 기준 이미지는 `tests/component-catalog.spec.ts-snapshots/`에 있고 이름은 `{사진}-{테마}-{프로젝트}-linux.png`이다.
- 글자 그리기가 OS마다 달라 기준 이미지는 CI와 같은 리눅스(ubuntu-24.04)에서 만든 것만 쓴다.
  다른 OS에서는 이 파일의 테스트를 건너뛴다. 맥에서 만든 이미지를 넣지 않는다.
- 실패하면 `test-results/`의 그 테스트 폴더에 기준(`-expected.png`), 이번(`-actual.png`), 차이(`-diff.png`)가 남는다.
  CI는 이것을 아티팩트 `e2e-traces`로 7일 동안 남긴다.

### 기준 이미지를 만들고 바꾸는 법

로컬에서 만들지 않고 CI가 찍은 것을 쓴다. 워크플로를 고치지 않고 기존 `e2e-traces` 아티팩트를 쓴다.

1. 모양을 바꾼 커밋을 PR에 올린다. CI의 e2e가 실패한다(기준 이미지가 없을 때도 같다).
2. 아티팩트의 차이 이미지(`-diff.png`)를 열어 바뀐 곳이 의도한 곳뿐인지 본다.
3. 아래를 `e2e/`에서 실행해 그 실행의 `-actual.png`를 기준 이미지 자리로 옮긴다. `<run-id>`는 실패한 실행의 번호다.

   ```sh
   tmp=$(mktemp -d)
   gh run download <run-id> -n e2e-traces -D "$tmp"
   mkdir -p tests/component-catalog.spec.ts-snapshots
   for f in "$tmp"/*/*-actual.png; do
     case "$(basename "$(dirname "$f")")" in
       *-webkit-iphone) project=webkit-iphone ;;
       *-chromium) project=chromium ;;
       *) continue ;;
     esac
     cp "$f" "tests/component-catalog.spec.ts-snapshots/$(basename "$f" -actual.png)-$project-linux.png"
   done
   rm -rf "$tmp"
   ```

4. 바뀐 기준 이미지를 커밋해 올리고, CI가 통과하는지 본다. 같은 커밋으로 한 번 더 돌려(`gh run rerun <run-id>`) 흔들리지 않는지 본다.

### 흔들림을 막는 것

| 할 것 | 어떻게 |
|---|---|
| 애니메이션·transition 끄기 | 카탈로그를 연 뒤 `:root`의 `--motion-scale`을 0으로 두어 움직임 시간이 모두 0이다(guide.md 7.7). 남는 처리 중 원은 `toHaveScreenshot`의 `animations: 'disabled'`(기본값)가 멈춘다. 다른 e2e와 달리 `prefers-reduced-motion`은 켜지 않는다(`reducedMotion: 'no-preference'`). 앱이 줄인 움직임에서 눌림 크기를 1로 바꿔 눌림 견본이 기본과 같아진다 |
| 캐럿 숨기기 | `caret: 'hide'`(기본값) |
| 고정 화면 크기 | 프로젝트의 기기 값(chromium 1280×720, webkit-iphone 402×681). `scale: 'css'`(기본값)로 기기 화소 비율과 상관없이 찍는다 |
| 글꼴 | `font-display: optional`이라 첫 그리기에 늦으면 그 문서는 끝까지 대체 글꼴이다. 같은 글을 Pretendard와 대체 글꼴로 그려 폭이 다르면 앱 글꼴로 그린 것이다. 같으면 받아 둔 글꼴로 한 번 다시 연다 |
| Skeleton 0.3초 지연 | "불러오는 중" 묶음의 "불러오고 있어요." 두 개가 보인 뒤에 찍는다 |
| 시계와 데이터 | 카탈로그가 스스로 고정한 날(2026-11-12 12:00, 서울)과 고정 데이터로 그린다. 서버 응답을 쓰지 않는다 |
| 마우스 | 창을 연 뒤 마우스를 화면 왼쪽 위로 옮겨 마우스 아래 모양이 찍히지 않게 한다 |
| 다시 찍기 | `toHaveScreenshot`이 연달아 찍은 두 장이 같아질 때까지 기다린 뒤 견준다(Playwright 기본 동작) |
| 허용 오차 | Playwright 기본값 그대로다. 화소마다 색 차이 `threshold: 0.2`까지는 같은 화소로 보고, 다른 화소 수(`maxDiffPixels`)는 하나도 봐주지 않는다. 그래서 가림막 아래처럼 어두워진 곳의 작은 색 변화는 잡히지 않을 수 있다 |

## 더할 것

[테스트 전략](../docs/qa/test-strategy.md) 3절의 핵심 흐름 1~4는 모두 들어갔다.

서버가 "로그인 필요"라고 답해야 볼 수 있는 것은 아직 넣지 않았다. 서버가 함께 뜨므로 이제 넣을 수 있다.

- 로그인 없이 보호된 주소(`/home`, `/transactions/new`)를 열면 로그인으로 간다(F-011, 00-common 4.1)
- 로그인 없이 없는 주소를 열면 로그인으로 가고, 로그인 뒤에는 찾을 수 없음(N-01)이 보인다(01-auth-home-settings.md N-01)
- 휴대폰 폭에서 하단 탭, 넓은 화면에서 사이드바가 보인다(B-01, 00-common 6.2)
