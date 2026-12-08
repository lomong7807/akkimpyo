# 아낌표 _(akkimpyo)_

[![server](https://github.com/lomong7807/akkimpyo/actions/workflows/server.yml/badge.svg?branch=main)](https://github.com/lomong7807/akkimpyo/actions/workflows/server.yml)
[![web](https://github.com/lomong7807/akkimpyo/actions/workflows/web.yml/badge.svg?branch=main)](https://github.com/lomong7807/akkimpyo/actions/workflows/web.yml)
[![e2e](https://github.com/lomong7807/akkimpyo/actions/workflows/e2e.yml/badge.svg?branch=main)](https://github.com/lomong7807/akkimpyo/actions/workflows/e2e.yml)
[![Security](https://github.com/lomong7807/akkimpyo/actions/workflows/security.yml/badge.svg?branch=main)](https://github.com/lomong7807/akkimpyo/actions/workflows/security.yml)

맥과 아이폰에서 같이 보고, 여행이나 데이트 지출은 기간만 정하면 따로 묶이는 가계부.

![넓은 화면의 홈](docs/images/readme/home-wide.png)

![휴대폰 화면 네 장: 홈, 달력, 통계, 이벤트](docs/images/readme/phone-screens.png)

아낌표는 웹 브라우저에서 쓰는 가계부다. 맥에서는 넓은 화면으로, 아이폰에서는 홈 화면에 추가한 웹앱으로 쓴다. 은행이나 카드에 연결하지 않고 직접 적는다. 카드번호와 계좌번호는 받지 않고 저장하지도 않는다.

위 화면은 2026-12-08의 main을 로컬에서 띄운 것이고, 내용은 지어낸 데모 데이터다.

코드와 폴더에는 처음 이름인 `account-book`, `accountbook`이 남아 있다. 앱 이름만 아낌표다.

## 목차

- [상태](#상태)
- [기능](#기능)
- [시작하기](#시작하기)
- [테스트와 검사](#테스트와-검사)
- [폴더 구조](#폴더-구조)
- [기술](#기술)
- [문서](#문서)
- [배포와 운영](#배포와-운영)
- [보안](#보안)
- [기여](#기여)
- [라이선스](#라이선스)

## 상태

2026-12-08 기준이다.

- 개발 중이다. 공개 서비스는 아직 없고, 첫 배포도 하지 않았다.
- 가입은 서버 설정의 허용 목록에 있는 이메일만 된다.
- 웹은 2단계와 출시 준비가 끝난 뒤에 공개한다.

| 단계 | 내용 | 상태 |
|---|---|---|
| 1단계 | 혼자 쓰는 가계부 | 끝남 |
| 2단계 | 이벤트와 공유 | 만드는 중 |
| 출시 준비 | 약관 동의, 비밀번호 재설정, 회원 탈퇴, 소개 페이지 등 | 일부 끝남 |
| 3단계 | 입력 줄이기: 문자 자동 입력, 엑셀 가져오기, 반복 거래, 할부, 예산 | 예정 |
| 4단계 | iPhone·Mac 네이티브 앱 | 예정 |

이슈별 진행은 [마일스톤](https://github.com/lomong7807/akkimpyo/milestones)에서 본다.

## 기능

### 지금 되는 것

- **거래 적기**: 지출, 수입, 이체를 적는다. "점심 12000"처럼 한 줄로도 적는다. 금액은 원 단위 정수다.
- **내역**: 달별 목록과 달력으로 본다.
- **통계**: 달별 지출과 카테고리별 비중을 본다.
- **계좌와 카테고리**: 은행, 카드, 현금 계좌의 잔액을 본다. 이체는 수입과 지출 합계에 넣지 않는다.
- **이벤트**: 이름과 기간(날짜와 시각)을 정하면 그 기간의 지출이 자동으로 묶인다.
  - 이벤트를 나중에 만들어도 이미 적은 거래가 묶인다.
  - 거래 하나를 이벤트에서 빼거나, 기간 밖의 거래를 넣을 수 있다.
  - 이벤트마다 총액, 카테고리별 금액, 하루 평균을 보여 준다.
  - 통계에서 이벤트 지출을 빼고 볼 수 있다.
- **내보내기**: 엑셀(xlsx)과 CSV로 내보낸다.
- **연결이 없을 때**: 새 거래는 기기에 쌓아 두었다가 연결되면 보낸다. 마지막으로 서버와 맞춘 시각을 화면에 보여 준다.
- **화면**: 휴대폰 폭과 넓은 화면, 밝은 화면과 어두운 화면을 지원한다. 아이폰 홈 화면에 추가해 앱처럼 쓸 수 있다.

### 만드는 중

- **장부와 공유**: 장부 여러 개, 초대 만들기, 구성원과 권한(편집, 보기 전용)은 들어가 있다. 초대받아 참여하기와 장부 삭제·복구를 만들고 있다.

### 예정

- 문자 자동 입력(아이폰 단축어), 엑셀 가져오기, 반복 거래, 할부, 월 예산
- iPhone·Mac 네이티브 앱

### 출시 범위에 넣지 않는 것

은행·카드 직접 연동, 안드로이드 앱, 정산 계산, 영수증 인식, 다중 통화는 출시 범위에 없다. 출시 뒤에 다시 본다.

## 시작하기

로컬에서 띄우는 방법이다. Docker, JDK 21, Node.js가 필요하다. Node.js 버전은 고정하지 않았고 24.3.0에서 확인했다.

```sh
git clone https://github.com/lomong7807/akkimpyo.git
cd akkimpyo
```

1. DB를 띄운다. PostgreSQL 17이 `127.0.0.1:5433`에 뜬다.

   ```sh
   docker compose up -d
   ```

2. 서버를 띄운다. `127.0.0.1:8080`에 뜨고, 시작할 때 스키마를 적용한다.

   ```sh
   cd server
   SPRING_PROFILES_ACTIVE=local ACCESS_TOKEN_SIGNING_KEY=$(openssl rand -base64 32) ./gradlew bootRun
   ```

3. 다른 터미널에서 웹을 띄운다.

   ```sh
   cd web
   npm ci
   npm run dev
   ```

4. 다른 터미널에서 데모 계정과 예시 데이터를 넣는다. 건너뛰어도 된다.

   ```sh
   cd server
   ./gradlew demoSeed
   ```

5. 브라우저에서 <http://localhost:5173>을 연다.

알아 둘 것:

- 주소는 `localhost`로 연다. `127.0.0.1`로 열면 서버가 요청을 거부한다.
- 데모 계정의 이메일과 비밀번호, 넣는 데이터는 [docs/dev/demo-seed.md](docs/dev/demo-seed.md)에 있다. 로컬에서만 동작한다.
- 직접 가입해 보려면 서버를 띄울 때 `SIGNUP_ALLOWLIST`에 이메일을 준다. 비어 있으면 아무도 가입할 수 없다.
- 명령과 환경 변수의 자세한 설명은 [CLAUDE.md](CLAUDE.md)에 있다.

## 테스트와 검사

| 위치 | 명령 | 하는 일 |
|---|---|---|
| `server/` | `./gradlew test` | 서버 테스트. Testcontainers가 PostgreSQL을 띄우므로 Docker가 켜져 있어야 한다 |
| `server/` | `./gradlew build` | 테스트를 돌리고 jar를 만든다 |
| `web/` | `npm test` | Vitest |
| `web/` | `npm run lint` | ESLint와 Stylelint |
| `web/` | `npm run build` | 타입 검사와 빌드 |
| `e2e/` | `npm test` | Playwright(Chromium, 아이폰 크기 WebKit). 준비는 [e2e/README.md](e2e/README.md)에 있다 |

## 폴더 구조

```
server/        Spring Boot 서버
web/           React 웹앱
e2e/           Playwright 끝에서 끝까지 테스트
deploy/        서버 배포 파일(Caddy, compose, systemd, 배포와 백업 스크립트)
scripts/       복원 훈련, 시점 복구, 첫 화면 JS 크기 검사
perf/          성능 진단 도구
docs/          기획, 설계 결정, 디자인, 운영, DB, QA 문서
claudedocs/    초기 조사 기록
compose.yaml   로컬 개발용 PostgreSQL
```

## 기술

- **서버**: Java 21, Spring Boot 4.2, PostgreSQL 17, Flyway
- **웹**: React 19, TypeScript, Vite, TanStack Query, React Router. CSS 프레임워크 없이 CSS 변수 토큰과 CSS Modules를 쓴다
- **테스트**: JUnit과 Testcontainers, Vitest, Playwright
- **배포**: 컨테이너 이미지, Caddy, GitHub Actions

## 문서

| 문서 | 내용 |
|---|---|
| [docs/planning/](docs/planning/) | 무엇을 만드는지. [개요](docs/planning/01-project-overview.md), [페르소나](docs/planning/01a-personas.md), [정보 구조](docs/planning/02-information-architecture.md), [기능정의서](docs/planning/03-feature-spec.md), 화면설계서 |
| [docs/adr/](docs/adr/) | 설계 결정. 인증, API 규칙, 모듈 경계, 배포 구조, 오프라인 입력, 변경 이력, 백업, 공유와 권한, 이벤트 |
| [docs/design/guide.md](docs/design/guide.md) | 디자인 기준. 색, 글자, 간격, 움직임, 컴포넌트 |
| [docs/dev/](docs/dev/) | 프런트엔드 규칙, 데모 데이터, 2단계 API 계약 |
| [docs/ops/](docs/ops/README.md) | 배포, 백업과 복원, 알림, 비밀값, 서버 설치 |
| [docs/db/](docs/db/README.md) | 스키마와 마이그레이션 기준, 복원 절차 |
| [docs/qa/](docs/qa/README.md) | 테스트 전략, PR 점검표 |
| [CLAUDE.md](CLAUDE.md) | 명령, 환경 변수, 프로젝트 규칙 |

## 배포와 운영

- main에 병합되면 컨테이너 이미지를 만든다. 병합은 배포가 아니다.
- 배포는 소유자가 서버에서 버전을 골라 명령할 때만 일어난다. 절차는 [docs/ops/deploy.md](docs/ops/deploy.md)에 있다.
- 서버 한 대에서 Caddy가 웹과 API를 같은 출처로 내보낸다. 근거는 [ADR 005](docs/adr/005-deployment-topology.md)에 있다.
- 백업과 복원 절차는 [docs/ops/backup-restore.md](docs/ops/backup-restore.md)에 있다.

## 보안

- 카드번호, 계좌번호 같은 개인신용정보를 받거나 저장하는 기능은 만들지 않는다. 실제 카드 내역은 저장소와 테스트 데이터에 넣지 않는다.
- 비밀값과 서버 주소는 저장소에 두지 않는다.
- 모든 PR과 main에서 비밀값 검사(gitleaks)와 의존성 취약점 검사(OSV-Scanner)를 돌린다.
- 보안 문제를 찾았다면 공개 이슈에 자세한 내용을 적지 말아 달라. 이슈에 "보안 제보가 있다"고만 남기면 따로 연락한다.

## 기여

- 1인 개발 프로젝트다. 관리자는 [@lomong7807](https://github.com/lomong7807)이다.
- 이 저장소의 이슈와 PR은 대부분 코딩 에이전트가 만들고, 소유자가 방향과 결정을 맡는다. 에이전트가 스스로 정한 것은 [#102](https://github.com/lomong7807/akkimpyo/issues/102)에 기록한다.
- 버그 제보와 제안은 [이슈](https://github.com/lomong7807/akkimpyo/issues)로 받는다. 코드 기여는 먼저 이슈에서 이야기해 달라.
- 지키는 규칙은 [CLAUDE.md](CLAUDE.md)의 "프로젝트 규칙"에 있다. 금액은 원 단위 정수만 쓰고, 시간대는 Asia/Seoul이고, 무엇을 만들지는 `docs/planning/`이 정한다.

## 라이선스

아직 정하지 않았다(UNLICENSED). © 2026 lomong7807.

정하기 전까지 이 저장소의 코드와 문서는 저작권자의 허락 없이 복제, 배포, 수정할 수 없다. 함께 들어 있는 Pretendard 글꼴과 Phosphor 아이콘은 각자의 라이선스를 따른다([글꼴](web/src/assets/fonts/pretendard/LICENSE.txt), [아이콘](web/src/assets/icons/phosphor/LICENSE)).
