# 아낌표 _(akkimpyo)_

[![server](https://github.com/lomong7807/akkimpyo/actions/workflows/server.yml/badge.svg?branch=main)](https://github.com/lomong7807/akkimpyo/actions/workflows/server.yml)
[![web](https://github.com/lomong7807/akkimpyo/actions/workflows/web.yml/badge.svg?branch=main)](https://github.com/lomong7807/akkimpyo/actions/workflows/web.yml)
[![e2e](https://github.com/lomong7807/akkimpyo/actions/workflows/e2e.yml/badge.svg?branch=main)](https://github.com/lomong7807/akkimpyo/actions/workflows/e2e.yml)
[![Security](https://github.com/lomong7807/akkimpyo/actions/workflows/security.yml/badge.svg?branch=main)](https://github.com/lomong7807/akkimpyo/actions/workflows/security.yml)

맥과 아이폰에서 같이 쓰고, 여행이나 데이트에 쓴 돈은 기간만 정하면 따로 묶어서 보여 주는 가계부예요.

![넓은 화면의 홈](docs/images/readme/home-wide.png)

![휴대폰 화면 네 장: 홈, 달력, 통계, 이벤트](docs/images/readme/phone-screens.png)

아낌표는 웹 브라우저에서 쓰는 가계부라서, 회사에서는 맥북으로 적고 밖에서는 아이폰으로 적어도 같은 장부가 보여요. 여행이나 데이트처럼 기간이 있는 지출은 날짜만 정해 두면 그 기간에 쓴 돈이 자동으로 묶이기 때문에, 여행비를 뺀 평소 지출이 얼마인지 따로 계산하지 않아도 돼요.

은행이나 카드에 연결하지 않고 직접 적는 가계부예요. 그래서 카드번호나 계좌번호는 받지도 않고 저장하지도 않아요.

위 화면은 2026년 12월 8일의 main을 제 컴퓨터에서 띄워 찍은 것이고, 보이는 내역은 모두 지어낸 데모 데이터예요. 그리고 코드와 폴더에는 처음에 쓰던 이름인 `account-book`이 그대로 남아 있는데, 앱 이름만 아낌표로 바뀐 것이니 헷갈리지 않으셔도 돼요.

## 목차

- [지금 어디까지 만들었나요](#지금-어디까지-만들었나요)
- [할 수 있는 것](#할-수-있는-것)
- [내 컴퓨터에서 띄워 보기](#내-컴퓨터에서-띄워-보기)
- [테스트 돌리기](#테스트-돌리기)
- [폴더는 이렇게 나뉘어 있어요](#폴더는-이렇게-나뉘어-있어요)
- [쓰는 기술](#쓰는-기술)
- [문서](#문서)
- [배포는 이렇게 해요](#배포는-이렇게-해요)
- [보안](#보안)
- [함께하기](#함께하기)
- [라이선스](#라이선스)

## 지금 어디까지 만들었나요

아직 만드는 중이에요. 혼자 쓰는 가계부(1단계)는 다 만들었고, 지금은 이벤트와 공유(2단계)를 만들고 있어요.

공개 서비스는 아직 열지 않았고 서버에 올린 적도 없어서, 지금은 아래 방법대로 자기 컴퓨터에서 띄워야 써 볼 수 있어요. 2단계와 출시 준비가 끝나면 웹부터 공개하려고 해요.

| 단계 | 만드는 것 | 지금 |
|---|---|---|
| 1단계 | 혼자 쓰는 가계부 | 끝났어요 |
| 2단계 | 이벤트와 공유 | 만들고 있어요 |
| 출시 준비 | 약관 동의, 비밀번호 재설정, 회원 탈퇴, 소개 페이지 | 일부만 끝났어요 |
| 3단계 | 입력 줄이기(문자 자동 입력, 엑셀 가져오기, 반복 거래, 할부, 예산) | 아직이에요 |
| 4단계 | iPhone과 Mac 네이티브 앱 | 아직이에요 |

2026년 12월 8일 기준이고, 이슈가 얼마나 남았는지는 [마일스톤](https://github.com/lomong7807/akkimpyo/milestones)에서 볼 수 있어요.

## 할 수 있는 것

### 지금 되는 것

- **거래 적기**: 지출, 수입, 이체를 적을 수 있어요. 칸을 하나씩 채우기 번거로우면 "점심 12000"처럼 한 줄로 적어도 돼요.
- **내역 보기**: 적어 둔 거래는 달별 목록으로도, 달력으로도 볼 수 있어요.
- **통계**: 이번 달에 어디에 얼마나 썼는지를 카테고리별로 보여 줘요.
- **계좌**: 은행, 카드, 현금 계좌마다 잔액을 볼 수 있어요. 계좌끼리 옮긴 돈은 이체로 적고, 수입이나 지출로 세지 않아요.
- **이벤트**: 이름과 기간만 정하면 그 기간에 쓴 돈이 자동으로 묶여요.
  - 여행을 다녀온 뒤에 만들어도, 이미 적어 둔 거래가 기간에 맞춰 묶여요.
  - 여행 중에 빠져나간 통신비처럼 상관없는 거래는 하나씩 뺄 수 있고, 미리 끊어 둔 항공권처럼 기간 밖에 쓴 돈은 직접 넣을 수 있어요.
  - 이벤트마다 총액과 카테고리별 금액, 하루 평균을 보여 줘요.
  - 통계에서는 이벤트에 쓴 돈을 빼고 평소 지출만 볼 수도 있어요.
- **내보내기**: 장부를 엑셀(xlsx)이나 CSV 파일로 내려받을 수 있어요.
- **연결이 끊겼을 때**: 지하철처럼 인터넷이 안 되는 곳에서도 새 거래는 적을 수 있어요. 기기에 잠깐 쌓아 두었다가 다시 연결되면 서버로 보내고, 마지막으로 서버와 맞춘 시각을 화면에 보여 줘요.
- **화면**: 휴대폰에서도 넓은 화면에서도 쓸 수 있고, 기기를 어두운 모드로 두면 어두운 화면으로 바뀌어요. 아이폰에서는 홈 화면에 추가해 두면 앱처럼 열려요.

### 만들고 있는 것

여러 사람이 같은 장부를 함께 쓰는 기능을 만들고 있어요. 장부를 여러 개 만들고, 초대를 보내고, 구성원마다 편집이나 보기 전용 권한을 주는 데까지는 들어가 있어요. 초대받은 사람이 참여하는 부분과 장부를 지웠다가 되살리는 부분이 아직 남아 있고요.

### 다음에 만들 것

그다음에는 입력을 줄이는 기능을 만들 계획이에요. 카드 결제 문자를 아이폰 단축어로 받아서 자동으로 적는 것, 카드사 엑셀 가져오기, 반복 거래, 할부, 월 예산이 여기에 들어 있어요. iPhone과 Mac 네이티브 앱은 그 뒤에 만들려고 해요.

### 출시 범위에 넣지 않은 것

은행·카드 직접 연동, 안드로이드 앱, 정산 계산, 영수증 인식, 다중 통화는 출시 범위에 넣지 않았어요. 필요한지는 출시한 뒤에 다시 보려고 해요.

## 내 컴퓨터에서 띄워 보기

Docker, JDK 21, Node.js가 깔려 있으면 띄울 수 있어요. Node.js는 버전을 고정해 두지 않았는데, 24.3.0에서 잘 도는 것을 확인했어요.

```sh
git clone https://github.com/lomong7807/akkimpyo.git
cd akkimpyo
```

1. 먼저 DB를 띄워요. PostgreSQL 17이 `127.0.0.1:5433`에 떠요.

   ```sh
   docker compose up -d
   ```

2. 서버를 띄워요. `127.0.0.1:8080`에 뜨고, 시작하면서 DB 스키마도 같이 만들어 줘요.

   ```sh
   cd server
   SPRING_PROFILES_ACTIVE=local ACCESS_TOKEN_SIGNING_KEY=$(openssl rand -base64 32) ./gradlew bootRun
   ```

3. 터미널을 하나 더 열어서 웹을 띄워요.

   ```sh
   cd web
   npm ci
   npm run dev
   ```

4. 빈 화면 대신 예시 데이터를 보고 싶으면, 터미널을 하나 더 열어서 데모 계정을 넣어요. 건너뛰어도 괜찮아요.

   ```sh
   cd server
   ./gradlew demoSeed
   ```

5. 브라우저에서 <http://localhost:5173>을 열면 돼요.

띄울 때 알아 두면 좋은 것들이에요.

- 주소는 꼭 `localhost`로 열어 주세요. `127.0.0.1`로 열면 서버가 요청을 받아 주지 않아요.
- 데모 계정의 이메일과 비밀번호, 어떤 데이터가 들어가는지는 [docs/dev/demo-seed.md](docs/dev/demo-seed.md)에 적혀 있어요. 데모 계정은 자기 컴퓨터에서 띄웠을 때만 만들어져요.
- 데모 계정 말고 직접 가입해 보고 싶으면, 서버를 띄울 때 `SIGNUP_ALLOWLIST`에 가입할 이메일을 넣어 주세요. 비워 두면 아무도 가입할 수 없어요.
- 명령과 환경 변수를 더 자세히 알고 싶으면 [CLAUDE.md](CLAUDE.md)를 보면 돼요.

## 테스트 돌리기

| 어디서 | 명령 | 무엇을 하나요 |
|---|---|---|
| `server/` | `./gradlew test` | 서버 테스트를 돌려요. 테스트가 PostgreSQL을 직접 띄우기 때문에 Docker가 켜져 있어야 해요 |
| `server/` | `./gradlew build` | 테스트를 돌리고 jar까지 만들어요 |
| `web/` | `npm test` | 웹 테스트(Vitest)를 돌려요 |
| `web/` | `npm run lint` | ESLint와 Stylelint로 코드를 검사해요 |
| `web/` | `npm run build` | 타입을 검사하고 빌드해요 |
| `e2e/` | `npm test` | 실제 브라우저(Chromium, 아이폰 크기의 WebKit)로 화면을 눌러 보는 테스트예요. 준비할 것이 조금 있어서 [e2e/README.md](e2e/README.md)를 먼저 봐 주세요 |

## 폴더는 이렇게 나뉘어 있어요

```
server/        Spring Boot 서버
web/           React 웹앱
e2e/           실제 브라우저로 돌리는 테스트(Playwright)
deploy/        서버에 올릴 때 쓰는 파일(Caddy, compose, systemd, 배포와 백업 스크립트)
scripts/       복원 훈련, 시점 복구, 첫 화면 JS 크기 검사
perf/          성능을 재는 도구
docs/          기획, 설계 결정, 디자인, 운영, DB, QA 문서
claudedocs/    처음에 조사한 기록
compose.yaml   내 컴퓨터에서 쓰는 PostgreSQL
```

## 쓰는 기술

- **서버**: Java 21, Spring Boot 4.2, PostgreSQL 17, Flyway
- **웹**: React 19, TypeScript, Vite, TanStack Query, React Router. CSS 프레임워크는 쓰지 않고, CSS 변수로 만든 토큰과 CSS Modules로 화면을 그려요
- **테스트**: JUnit과 Testcontainers, Vitest, Playwright
- **배포**: 컨테이너 이미지, Caddy, GitHub Actions

## 문서

무엇을 만들지, 왜 그렇게 정했는지는 문서로 남겨 두고 있어요.

| 문서 | 무엇이 적혀 있나요 |
|---|---|
| [docs/planning/](docs/planning/) | 무엇을 만드는지 적은 기획 문서예요. [개요](docs/planning/01-project-overview.md), [페르소나](docs/planning/01a-personas.md), [정보 구조](docs/planning/02-information-architecture.md), [기능정의서](docs/planning/03-feature-spec.md), 화면설계서가 있어요 |
| [docs/adr/](docs/adr/) | 인증, API 규칙, 오프라인 입력, 공유와 권한, 이벤트처럼 구조를 정할 때 무엇을 고르고 무엇을 버렸는지 적어 둔 기록이에요 |
| [docs/design/guide.md](docs/design/guide.md) | 색, 글자, 간격, 움직임, 컴포넌트를 어떻게 쓰는지 정한 디자인 기준이에요 |
| [docs/dev/](docs/dev/) | 프런트엔드 규칙, 데모 데이터, 2단계 API 계약이 있어요 |
| [docs/ops/](docs/ops/README.md) | 배포, 백업과 복원, 알림, 비밀값, 서버 설치 방법이에요 |
| [docs/db/](docs/db/README.md) | 스키마와 마이그레이션을 어떻게 다루는지, 복원은 어떻게 하는지 적혀 있어요 |
| [docs/qa/](docs/qa/README.md) | 테스트를 어디까지 어떻게 할지 정한 전략과 PR 점검표예요 |
| [CLAUDE.md](CLAUDE.md) | 명령, 환경 변수, 프로젝트 규칙을 모아 둔 문서예요 |

## 배포는 이렇게 해요

main에 병합됐다고 해서 바로 배포되지는 않아요. 병합되면 컨테이너 이미지만 만들어 두고, 실제 배포는 제가 서버에서 버전을 골라 명령할 때만 일어나요. 자세한 절차는 [docs/ops/deploy.md](docs/ops/deploy.md)에 있어요.

서버는 한 대만 쓰고, Caddy가 웹과 API를 같은 주소로 내보내요. 왜 이렇게 정했는지는 [ADR 005](docs/adr/005-deployment-topology.md)에 적어 두었어요. 백업하고 복원하는 방법은 [docs/ops/backup-restore.md](docs/ops/backup-restore.md)에 있어요.

## 보안

가계부라서 조심하는 것들이 있어요.

- 카드번호나 계좌번호 같은 개인신용정보를 받거나 저장하는 기능은 만들지 않아요. 실제 카드 내역도 저장소나 테스트 데이터에 넣지 않고요.
- 비밀값과 서버 주소는 저장소에 두지 않아요.
- PR을 올릴 때마다, 그리고 main에 병합될 때마다 비밀값이 섞여 들어가지 않았는지(gitleaks)와 쓰는 라이브러리에 알려진 취약점이 없는지(OSV-Scanner)를 검사해요.

혹시 보안 문제를 찾으셨다면 공개 이슈에 자세한 내용을 적지는 말아 주세요. 이슈에 "보안 제보가 있다"고만 남겨 주시면 제가 따로 연락드릴게요.

## 함께하기

혼자 만드는 프로젝트이고, 관리는 [@lomong7807](https://github.com/lomong7807)이 하고 있어요.

조금 특이한 점이 하나 있는데, 이 저장소의 이슈와 PR은 대부분 코딩 에이전트가 만들어요. 저는 방향을 정하고 결정하는 일을 맡고 있고, 에이전트가 스스로 정한 것은 [#102](https://github.com/lomong7807/akkimpyo/issues/102)에 기록해 두고 있어요.

버그를 찾았거나 제안하고 싶은 것이 있으면 [이슈](https://github.com/lomong7807/akkimpyo/issues)로 남겨 주세요. 코드를 고쳐서 보내고 싶다면 먼저 이슈에서 이야기해 주시면 좋겠어요. 코드를 쓸 때 지키는 규칙은 [CLAUDE.md](CLAUDE.md)의 "프로젝트 규칙"에 있는데, 금액은 원 단위 정수로만 다루고 시간대는 Asia/Seoul로 맞춘다는 것 정도만 먼저 알아 두면 돼요.

## 라이선스

아직 라이선스를 정하지 못했어요(UNLICENSED). 정하기 전까지는 이 저장소의 코드와 문서를 허락 없이 복제하거나 배포, 수정할 수 없어요.

함께 들어 있는 Pretendard 글꼴과 Phosphor 아이콘은 각자의 라이선스를 따라요([글꼴](web/src/assets/fonts/pretendard/LICENSE.txt), [아이콘](web/src/assets/icons/phosphor/LICENSE)).

© 2026 lomong7807
