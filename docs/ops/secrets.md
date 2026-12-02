# 비밀값

- 상태: 안(2026-11-30, devops). 표기(확인·추정·미확인·아직 없음)는 [README](README.md)를 따른다.
- **이 문서에는 이름과 위치만 적는다. 값은 어디에도 적지 않는다.** 레포, PR, 이슈, 채팅(봇 포함), 텔레그램 글, 화면 캡처 모두 같다.
- 처음 넣는 절차는 [server-setup.md](server-setup.md) 4~5절이다. 붙여 넣을 때 `read -rs`를 쓰고 명령줄에 값을 쓰지 않는 원칙(4.1)은 바꿀 때도 같다.

## 1. 목록 (확인)

| 이름 | 어디에 | 바꾸면 생기는 일 |
|---|---|---|
| `ACCESS_TOKEN_SIGNING_KEY` | 서버 `/etc/akkimpyo/app.env` | 발급된 access token이 모두 무효가 된다. 다시 로그인하거나 갱신한다 |
| `DB_PASSWORD`(앱 역할) | `app.env`와 DB의 역할 | 둘을 함께 바꾸지 않으면 서버가 DB에 접속하지 못한다 |
| DB 관리 역할(`postgres`) | DB 안 | `db-init.sh`가 정한다. `server-setup.md` 7.3의 확인을 본다 |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | 서버 `/etc/akkimpyo/telegram.env` | 바꾸는 동안 알림이 안 갈 수 있다 |
| 레포 읽기 전용 배포 키 | 서버 `/etc/akkimpyo/deploy-key`, 공개키는 GitHub Deploy keys(쓰기 권한 끔) | 바꾸는 동안 배포 명령이 main을 받아 오지 못해 배포하지 않는다 |
| 이미지 받기 토큰(패키지가 비공개일 때만) | 서버 `/etc/akkimpyo/docker/config.json` | 만료되면 배포 명령이 이미지를 확인하지 못해 배포하지 않는다(교체 전에 멈춘다) |
| 서버 접속 키(owner의 SSH 키) | owner 맥. 공개키는 서버 사용자의 `~/.ssh/authorized_keys` | 옛 키 줄을 지우기 전에 새 키로 접속되는지 본다. 아니면 서버에 들어가지 못한다(3절) |
| 백업 age 개인키 | owner 기기에만, 오프라인. 서버에 두지 않는다 | 6절 |
| 복원 훈련용 OCI API 키 | owner 맥 `~/.oci-akkimpyo-drill` | 버킷 읽기만 된다(`akkimpyo-drill` 그룹) |
| `SIGNUP_ALLOWLIST` | 서버 `app.env`에만 | 비밀값은 아니지만 개인 이메일이다. 레포, PR, 이슈, 알림에 적지 않는다 |

- 서버의 이 파일들은 root 소유, 권한 600이다. `app.env`가 아니면 배포가 멈추고(확인, `deploy/deploy.md` env 파일 검사), `telegram.env`가 아니면 알림을 보내지 않는다(확인).
- `app.env`에 넣을 수 있는 이름은 `/opt/akkimpyo/deploy/env.allowlist`에 있는 것뿐이다(확인). 목록에 없는 이름을 넣으면 배포가 멈춘다.
- **서버 접속 키는 봇이 확인 없이 쓰지 못하게 둔다(#477).** 봇은 owner 맥에서 owner 사용자로 돈다. 키 암호구와 `ssh-add -c`(쓸 때마다 확인), 하드웨어 키, 서버 sudo 암호 중 하나 이상을 owner가 고른다. 방법과 확인은 [server-setup.md](server-setup.md) 4.1이다(미확인: owner가 아직 고르지 않았다).
- **운영 DB 접속 값(`DB_URL`, `DB_USERNAME`, `DB_PASSWORD`)은 `app.env`에만 둔다. 맥에 두지 않는다.** 맥에서 그 값으로 `bootRun`을 하면 운영 DB에 Flyway 마이그레이션이 돈다(추정, 서버가 뜰 때 마이그레이션을 돌리므로).
- `SIGNUP_ALLOWLIST`: 쉼표로 나눈 이메일이나 `@도메인`이다. 비어 있으면 아무도 가입할 수 없다. 이메일도 `@도메인`도 아닌 항목이 있으면 서버가 뜨지 않는다(확인, #411로 main에 들어감). 예시는 `deploy/env.example`의 `owner@example.com,@example.com`처럼 자리 표시만 쓴다.

## 2. 값을 내지 않고 확인하기

```
grep -v -E '^[[:space:]]*(#|$)' /etc/akkimpyo/app.env | sed -E 's/=.+$/=(값 있음)/; s/=$/=(비어 있음)/'
stat -c '%U %a %n' /etc/akkimpyo/app.env /etc/akkimpyo/telegram.env /etc/akkimpyo/deploy-key
```

첫 줄은 `server-setup.md` 5.3과 같다(확인). 둘째 줄은 추정이다.

## 3. 바꾸는 절차 (추정)

모두 owner가 서버에서 한다. 배포는 owner가 명령할 때만 일어나므로(#52) 바꾸는 동안 배포 명령을 실행하지 않는다. 대기 중인 배포가 있으면 먼저 취소한다.

```
akkimpyo-deploy --cancel     # 대기 중인 배포가 있을 때만
flock --nonblock /var/lib/akkimpyo-deploy/lock true && echo '돌고 있는 배포가 없다'
# ... 아래 중 하나 ...
```

### access token 서명 키

1. 새 키를 서버에서 만들어 `app.env`의 그 줄만 바꾼다(`openssl rand -base64 32`, 값을 화면에 내지 않는다. `server-setup.md` 5.2의 방식).
2. 서버 컨테이너를 다시 만들어야 반영된다. 손으로 띄우는 명령은 정하지 않았다. 다음 배포 때 반영된다. 지금 도는 것과 같은 버전으로 배포 명령을 다시 실행하면 아무것도 하지 않으므로(확인, `deploy/bin/deploy`의 `is_current`) 그것으로는 다시 만들어지지 않는다.
3. 기기에서 다시 로그인되는지 본다.

### DB 비밀번호(앱 역할)

1. DB에서 역할의 비밀번호를 바꾼다. 비밀번호를 명령줄에 쓰지 않게 `psql`의 `\password <역할>`을 쓴다(`docker exec -it akkimpyo-db-1 psql -U postgres -d accountbook`). 역할 이름은 `app.env`의 `DB_USERNAME`이다.
2. `app.env`의 `DB_PASSWORD`를 같은 값으로 바꾼다.
3. 서버 컨테이너를 다시 만든다(위 2번과 같다). 그 사이 서버는 새 연결을 맺지 못할 수 있다.

### 텔레그램 봇 토큰

BotFather에서 새 토큰을 받고 옛 토큰을 폐기한 뒤 `telegram.env`를 바꾼다. 시험 알림은 `server-setup.md` 4.4의 방법으로 보낸다. 화면 이름은 미확인이다.

### 레포 배포 키

서버에서 새 키를 만들고(`server-setup.md` 4.2), GitHub Deploy keys에 새 공개키를 넣고(쓰기 권한 끔), 옛 공개키를 지운다. main을 받는 것은 배포 서비스가 아니라 배포 명령(`sudo akkimpyo-deploy <버전>`)이다(확인, `deploy/bin/deploy`의 `fetch_main`). 지금 도는 커밋으로 명령을 실행하면 main을 받은 뒤 '이미 그 버전이 돌고 있다'로 끝나고 배포하지 않는다(추정, `is_current`를 읽고). 받지 못하면 `main 를 받아 오지 못했다. 배포 키(…)와 GitHub 호스트 키, 네트워크를 본다`로 멈춘다(확인).

### 서버 접속 키

배포 명령을 실행할 수 있는 자격이다. 내가 실행하지 않은 배포 알림을 받았거나(deploy.md 5절), 맥이나 키가 새었다고 보일 때 바꾼다.

1. 맥에서 새 키를 만든다. 암호구를 두거나(`ssh-keygen -t ed25519`) 하드웨어 키로 만든다(`ssh-keygen -t ed25519-sk`). 보호 방법은 [server-setup.md](server-setup.md) 4.1을 따른다.
2. 지금 열린 접속에서 새 공개키를 서버 사용자의 `~/.ssh/authorized_keys`에 더한다.
3. **그 접속을 닫지 않고** 새 터미널에서 새 키로 접속되는지 본다.
4. 된 뒤에만 옛 키 줄을 지운다. Oracle 콘솔에 넣은 키가 따로 있으면 그것도 본다(화면 이름 미확인).

### 이미지 받기 토큰

새 토큰(read:packages만)을 만들어 `config.json`을 바꾸고 옛 토큰을 폐기한다. 만료일은 owner 일정에 적는다. 패키지가 공개면 이 토큰이 없다.

## 4. 로그나 화면에 비밀값이 나왔을 때

1. 그 값을 바꾼다(3절). 지우기만 하고 그대로 쓰지 않는다. 공개 레포, PR, 이슈, CI 로그에 나왔으면 이미 복사됐다고 본다.
2. 나온 곳을 지운다. PR·이슈 글은 고친 이력에 남으므로 owner가 이력까지 지우거나 GitHub에 요청한다(방법 미확인). 커밋에 들어갔으면 이력을 고쳐도 값은 바꿔야 한다.
3. 어떻게 나왔는지 회고를 쓴다(종류: 보안 사고, [postmortem-template.md](postmortem-template.md)). 회고에도 값은 적지 않는다.

## 5. 서버가 뚫렸을 때

- **뚫린 서버를 고쳐 쓰지 않는다.** 새 VM에 다시 설치하고 백업에서 복원한다([backup-restore.md](backup-restore.md), 백업은 침해 시점 앞의 것을 `timeCreated`로 고른다).
- 아래를 모두 바꾼다: access token 서명 키, DB 비밀번호 둘(앱 역할, 관리 역할), 텔레그램 봇 토큰, 레포 배포 키, 이미지 받기 토큰.
- 복원한 DB에서는 refresh token을 모두 지운다(`docs/db/restore-step7.sql`, 런북 7번).
- 백업 age 개인키는 서버에 없으므로 서버만 뚫렸을 때는 바꾸지 않는다. 다만 공개키 파일이 바뀌지 않았는지 지문을 대조한다.
- 같은 VM의 owner의 다른 서비스(prometheus, grafana)도 같은 자격에 노출됐다고 본다(추정). 그 처리는 이 문서의 범위 밖이다.

## 6. 백업 age 개인키

- owner 기기에만, 오프라인으로 둔다. 잃으면 모든 백업을 열 수 없다. 사본을 어디에 몇 개 두는지는 owner가 정한다(미확인).
- 새었다고 보이면 새 키 쌍을 만들고 공개키 파일을 바꾸는 PR을 낸다([backup-restore.md](backup-restore.md) 6절). 옛 키로 암호화한 백업은 35일 안에 수명 규칙으로 지워진다.
