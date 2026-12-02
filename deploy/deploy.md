# 배포 명령

owner가 서버에서 버전을 골라 명령할 때만 운영 이미지를 바꾼다(#52, #55). main 머지는 이미지를 빌드하고 ghcr.io에 올리기까지만 한다.
타이머도 없고 GitHub에서 서버로 오는 신호도 없다. 교체는 아래 명령으로만 시작한다.
이 문서는 설치와 운영 방법이다. 운영 compose와 프록시 설정은 [compose.yaml](compose.yaml)과 [Caddyfile](Caddyfile)(PR #306)이다. 절차는 [docs/ops/deploy.md](../docs/ops/deploy.md)다.

**한계.** 이전 이미지로 돌아가도 이미 적용된 마이그레이션은 그대로다(스키마는 되돌리지 않는다). 이전 이미지가 새 스키마에서 뜨지 않으면 백업 복구가 필요하고, 스크립트는 자동으로 복구하지 않고 멈춰서 알린다.
마이그레이션은 지금 새 서버가 뜰 때 Flyway가 적용한다. 마이그레이션을 배포의 별도 단계로 떼고 DB 역할을 나누는 일은 dba의 정의가 나온 뒤에 한다(#52 정정 댓글).

## 왜 서버에서 명령하는가

봇들의 `gh`가 owner 계정으로 돈다. 그래서 GitHub 쪽 승인(`workflow_dispatch`의 실행자 확인, environment 승인, 브랜치 ruleset, 배포 파일 PR 머지)은 모두 봇이 owner로서 통과할 수 있다(#55). 봇이 못 하는 것은 서버 접속뿐이다.
그래서 "무엇을 배포할지"는 서버에 SSH로 들어온 owner만 고른다. 레포에는 배포할 버전을 적는 파일이 없다.

## 명령

모두 root로(`sudo`) 실행한다. `/usr/local/sbin/akkimpyo-deploy`는 `/opt/akkimpyo/bin/deploy`의 링크다.

```
sudo akkimpyo-deploy                         # 지금 도는 버전, 대기 중인 배포와 배포 서비스가 기다리고 있는지, 최근 이력 5줄, 되돌릴 때 줄 값
sudo akkimpyo-deploy <버전> [--rollback-safe yes|no] [--sw-disable yes|no]
sudo akkimpyo-deploy --cancel                # 대기 중인 배포 취소(교체를 시작한 뒤에는 끊지 않는다)
```

- **버전**: main 커밋 SHA(앞 7~40자) 또는 그 커밋으로 만든 서버나 웹 이미지의 digest(`sha256:` + 64자). digest 하나를 주면 이미지 안의 커밋 표시로 짝 이미지를 찾는다.
- **`--rollback-safe`**: 교체 뒤 상태 확인이 실패할 때 지금 이미지로 되돌려도 되는가(범위 보강 11). 지금과 새 서버 이미지 사이에 마이그레이션 변경이 없거나 첫 배포면 생략할 수 있고 그때는 `yes`다. 마이그레이션이 바뀌었거나 알 수 없으면 꼭 준다.
- **`--sw-disable`**: `yes`면 프록시가 `/sw.js`에 `/sw-off.js`를 낸다(범위 보강 22). 생략하면 지금 프록시의 값을 이어 쓴다(처음이면 `no`). 같은 버전에 이 값만 바꾸면 프록시만 다시 만든다.
- **되돌리기**: 같은 명령에 앞 버전을 준다. 인자 없이 실행하면 마지막으로 성공한 다른 서버 digest를 "앞 버전으로 되돌리기" 줄에 보여 준다.

### 버전 명령이 하는 일

1. **모양 검사.** 표준 입력이 터미널이 아니면(`echo yes | sudo akkimpyo-deploy …`처럼 파이프나 스크립트) 바로 멈춘다. `yes`는 사람이 터미널에서 직접 입력한다. 버전 모양이 틀리거나 `cosign`이 없으면(`명령이 없다: cosign`) GitHub에 가기 전에 멈춘다.
2. **잠금.** `/var/lib/akkimpyo-deploy/lock`을 잡지 못하거나 대기 중인 배포가 있으면 멈춘다. 한 번에 하나만 기다린다.
3. **main 받기.** 레포 읽기 전용 배포 키로 main을 bare 저장소(`/var/lib/akkimpyo-deploy/repo.git`)에 받는다. 커밋 이력만 읽고, 레포의 파일을 꺼내 실행하지 않는다.
4. **버전 확인.** 아래 중 하나라도 아니면 이유를 내고 멈춘다(알림은 없다).
   - 커밋이 main 이력에 있다(머지되지 않은 브랜치 커밋, 여러 커밋과 맞는 짧은 SHA는 받지 않는다).
   - 그 커밋 태그의 서버·웹 이미지가 ghcr.io에 둘 다 있다.
   - 두 이미지 안의 커밋 표시(`org.opencontainers.image.revision`)가 그 커밋이다. 태그는 레지스트리에 쓸 수 있으면 옮길 수 있어서 이것까지 본다.
   - **빌드 증명(#477).** 커밋 표시는 빌드하는 쪽이 적는 값이라 그것만으로는 믿지 않는다. 두 digest마다 `cosign verify-attestation`으로 Image 워크플로가 붙인 증명(SLSA provenance, Sigstore 서명)을 확인한다. 서명 인증서가 `https://github.com/lomong7807/akkimpyo/.github/workflows/image.yml@refs/heads/main`, 발급자가 GitHub Actions(`https://token.actions.githubusercontent.com`), 워크플로 커밋이 고른 커밋이어야 한다. 이 값들은 스크립트에 고정돼 있고 설정 파일로 바꿀 수 없다. 통과하지 못하면 **알리고** 멈춘다(아래 '알림'). 증명이 없는 이미지(이 확인이 들어가기 전의 이미지)를 받는 예외는 없다.
5. **보여 주기.** 커밋, 제목, PR 번호, 지금·새 서버·웹 digest, `SW_DISABLE`, 마이그레이션 변경(두 서버 이미지의 커밋 사이), `ROLLBACK_SAFE`를 보여 준다. 이미 그 버전이 돌고 있으면 할 일이 없다고 끝난다. env 파일 검사(아래)에 걸리면 이름만 내고 멈춘다.
6. **owner 확인.** 터미널에서 `yes`를 입력해야 진행한다. 그 전에 digest가 GitHub Actions의 Image 실행 요약(그 커밋)에 나온 것과 같은지 본다.
7. **미리 알림.** 텔레그램으로 "서버에서 배포 명령을 받았다. 10분 뒤(HH:MM) 교체한다"와 위 내용을 보낸다. **보내지 못하면 배포하지 않는다.**
8. **넘기기.** 대기 중인 배포를 `/var/lib/akkimpyo-deploy/request`에 적고 `akkimpyo-deploy.service`를 시작한다. 서비스가 60초 안에 돌기 시작하는지(또는 대기 중인 배포를 가져갔는지) 본 뒤 명령은 끝난다. 넘긴 뒤로는 SSH가 끊겨도 서비스가 끝까지 간다.
   - 미리 알림을 보낸 뒤 넘기기 전에 명령이 끝나거나(SSH가 끊겨 터미널이 닫힌 경우 등), 서비스가 시작에 실패하거나 60초 안에 시작하지 않으면 대기 중인 배포를 지우고 취소 알림을 보낸다. 미리 알림만 받고 아무 일도 없이 끝나는 일이 없게 한다.

### 배포 서비스(`akkimpyo-deploy.service`, `deploy --run`)가 하는 일

1. **시작 검사.**
   - 잠금을 60초(`LOCK_WAIT_SECONDS`) 안에 잡지 못하면(다른 `deploy --run`이 돌고 있다) 대기 중인 배포를 지우고 알린다.
   - 미리 알린 시각에서 `WAIT_SECONDS` + 30분이 지난 요청이면 교체하지 않고 지운 뒤 알린다. 넘기는 중에 전원이 나가는 등으로 남은 요청을 나중에 누가 서비스를 시작해도 새 알림 없이 쓰지 않는다.
2. **기다리기.** 미리 알린 시각에서 10분(`WAIT_SECONDS`) 동안 5초마다 대기 중인 배포가 남아 있는지 본다. `--cancel`로 지워지면 교체하지 않고 끝난다.
3. **교체 시작.** `request`를 `deploying`으로 이름을 바꾼다. 취소와 이 자리를 겨루면 한쪽만 이긴다. 이 뒤로는 `--cancel`이 듣지 않는다.
4. **교체.**
   1. env 파일을 다시 검사한다(기다리는 사이 바뀌었을 수 있다).
   2. 두 이미지를 받는다.
   3. 교체 직전 백업(`/opt/akkimpyo/bin/backup`). 실패하면 교체하지 않는다. DB 컨테이너가 아직 없으면(첫 배포) 건너뛴다.
   4. 웹이 바뀌면 지금 웹 컨테이너의 `/srv/assets` 안의 파일을 `assets-prev` 볼륨으로 옮긴다(볼륨은 한 판만 갖는다, 범위 보강 21).
   5. **서버를 먼저** 바꾸고 상태 확인을 통과한 뒤에 프록시를 바꾼다. 서버가 실패하면 새 웹과 service worker가 나가지 않는다.
   6. 상태 확인: 서버 컨테이너 안에서 `GET /actuator/health`(이미지의 curl, 호스트 포트 없음). HTTP 200이고 최상위 `status`가 `UP`이면 통과. 5초 간격으로 24번. 한 요청은 35초까지 기다린다. DB가 내려가 있으면 서버가 DB를 30초 기다린 뒤 503을 내기 때문이다(PR #306에서 30.1초). `UP`이 아닌 답을 3번 받으면 남은 횟수를 기다리지 않는다.
   7. 프록시가 돌고 3초 뒤에도 다시 시작하지 않았는지 본다. 교체 뒤 도는 이미지와 `SW_DISABLE`이 고른 값과 같은지 다시 본다.
5. **실패하면.** `ROLLBACK_SAFE=yes`이고 이전 판이 있으면 이전 이미지로 되돌리고(같은 순서와 assets 규칙) 알린다. `no`이거나 첫 배포면 되돌리지 않고 멈춰서 알린다. 다시 하려면 owner가 명령을 다시 실행한다(자동으로 다시 하지 않는다).
6. **끝나면.** 이력에 한 줄, 완료 알림. 아낌표 이미지 중 지금 판과 바로 앞 판만 남기고 지운다(태그와 digest 이름 모두, `docker image rm`). `docker system prune`이나 `docker image prune`은 쓰지 않는다.

compose는 이렇게 부른다. 이미지와 `SW_DISABLE`은 확인한 값만 셸 환경으로 넘기고 나머지는 env 파일에서만 온다.

```
SERVER_IMAGE=...@sha256:... WEB_IMAGE=...@sha256:... SW_DISABLE=... docker compose --progress plain --project-name akkimpyo \
  --file /opt/akkimpyo/deploy/compose.yaml --env-file /etc/akkimpyo/app.env up --detach --no-build --pull missing server|proxy
```

### env 파일 검사(범위 보강 13)

명령을 받을 때와 교체 직전에 `/etc/akkimpyo/app.env`를 읽어 본다. 걸리면 **이름만** 내고 값은 어디에도 내지 않는다.

- 파일이 root 소유, 권한 600이다. 허용 목록은 root만 고칠 수 있다.
- 주석과 빈 줄 밖의 줄은 모두 `이름=값`이고, 이름은 허용 목록(`/opt/akkimpyo/deploy/env.allowlist`)에 있다. 같은 이름이 두 번 나오지 않는다.
- `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, `ACCESS_TOKEN_SIGNING_KEY`, `WEB_ORIGIN`, `ACCOUNTBOOK_CONSENT_TERMS_VERSION`, `ACCOUNTBOOK_CONSENT_PRIVACY_VERSION`이 있고 비어 있지 않다. 이 일곱 이름은 허용 목록에도 있어야 한다. 뒤의 둘은 지금 이용약관과 개인정보 처리방침의 버전이고, 웹이 보여 주는 문서의 버전과 같은 값이다(compose가 `${이름:?}`로 요구하므로 비면 교체 단계에서 멈춘다. 그 전에 여기서 이름을 내고 멈춘다). compose가 `:?`로 요구하는 이름(배포 스크립트가 직접 넘기는 `SERVER_IMAGE`, `WEB_IMAGE`, `SW_DISABLE` 제외)은 이 목록과 같아야 하고, 시험(proxy-suite)이 견준다.
- `WEB_ORIGIN`은 `https://`로 시작한다. `DB_URL`에 `logServerErrorDetail`이 없다(대소문자 무시). `SPRING_PROFILES_ACTIVE`에 `local`이 없다(이 이름은 허용 목록에 없어 그것만으로도 걸린다).
- 예전에 있던 `ACCESS_LOG_KEEP_DAYS`는 허용 목록에서 뺐다(접근 로그 보관은 Caddyfile에 고정). 서버의 app.env에 남아 있으면 배포가 멈춘다. 지운다.

## 알림

모두 `[아낌표 배포]`로 시작한다. 보내지 못한 결과 알림은 `/var/lib/akkimpyo-deploy/unsent.*`에 남고 다음 명령이나 서비스 실행이 다시 보낸다(`(늦게 보낸 알림)`이 붙는다).

| 알림 | 언제 | owner가 할 일 |
|---|---|---|
| 서버에서 배포 명령을 받았다. N분 뒤 교체한다 | `yes`를 입력한 직후. 커밋, PR 번호, 지금·새 digest, `SW_DISABLE`, 마이그레이션, `ROLLBACK_SAFE`. `app.env`의 `SIGNUP_ALLOWLIST`가 없거나 비어 있으면 `가입 허용 목록: 비어 있음` 줄(막지 않는다. 값은 어느 알림에도 적지 않는다) | **내가 실행한 것이 아니면** 그 안에 서버에서 `sudo akkimpyo-deploy --cancel`. 그리고 서버 접속 자격이 새었는지 본다 |
| 대기 중이던 배포를 취소했다 | `--cancel` | 없다 |
| 배포 명령이 배포 서비스에 넘기지 못하고 끝나 배포를 취소했다 | 미리 알린 뒤 서비스에 넘기기 전에 명령이 끝났다(SSH가 끊겨 터미널이 닫힘 등. 종료 코드 129). 또는 서비스가 시작에 실패했거나 60초 안에 시작하지 않았다. 알림의 '이유' 줄에 나온다 | 서비스가 실패했으면 `systemctl status akkimpyo-deploy`. 다시 하려면 같은 명령을 다시 실행한다 |
| 배포를 기다리는 중에 배포 서비스가 끝났다 | 기다리는 동안 `systemctl stop`, 재부팅 등 | 다시 하려면 같은 명령을 다시 실행한다 |
| 배포 서비스가 N초 안에 잠금을 얻지 못해 대기 중인 배포를 취소했다 | 다른 `deploy --run`이 도는 중에 서비스가 시작됐다 | 도는 `deploy --run`이 끝난 뒤 같은 명령을 다시 실행한다 |
| 미리 알린 지 N분이 지난 배포 요청이라 교체하지 않았다 | 서비스가 시작하지 못하고 남은 요청을 나중에 `systemctl start`나 `deploy --run`이 집었다 | 배포하려면 같은 명령을 다시 실행해 새로 알린다 |
| 배포가 끝났다 | 성공. 직전 백업 객체 이름, 걸린 시간. 가입 허용 목록이 비어 있으면 미리 알림과 같은 줄 | 비어 있다는 줄이 있으면 owner도 가입할 수 없다. 넣으려면 `docs/ops/server-setup.md` 5.4 뒤 다음 배포 |
| 교체하지 않았다: 서버(웹) 이미지의 빌드 증명을 확인하지 못했다 | 버전 명령이 `yes`를 묻기 전. 증명이 없다(#477 앞의 이미지), 다른 워크플로·브랜치·커밋의 증명이다, 또는 ghcr.io나 Sigstore에 닿지 못했다. 커밋, 이미지, cosign이 낸 마지막 줄이 붙는다 | 그 커밋의 Image 실행에서 `Attest server`·`Attest web`이 성공했는지 본다. 닿지 못한 것이면 다시 실행한다. 내가 실행한 명령이 아니거나 증명이 다른 곳의 것이면 레지스트리 쓰기 자격과 서버 접속 자격이 새었는지 본다 |
| 교체하지 않았다(env 파일 검사, 이미지를 받지 못했다, 직전 백업, assets) | 교체 전 단계의 실패. 아무것도 바뀌지 않았다 | 고친 뒤 같은 명령을 다시 실행한다 |
| 이전 이미지로 되돌렸다 | 상태 확인이 실패하고 `ROLLBACK_SAFE=yes` | 원인을 본다 |
| 되돌렸지만 되돌린 판도 확인을 통과하지 못했다 | 위에서 되돌린 판도 실패 | 서버 로그를 본다. 백업 복구가 필요할 수 있다(`docs/db/restore-runbook.md`) |
| 되돌리지 않고 멈췄다 | `ROLLBACK_SAFE=no`이거나 첫 배포 | `docs/ops/deploy.md`의 되돌리는 방법 |
| 교체 중에 예상하지 못하게 끝났다 | 스크립트 오류나 신호 | 도는 컨테이너를 본다 |

## 배포할 버전을 어디에 두는가(설계 비교)

| 방법 | 판단 |
|---|---|
| **버전을 명령 인자로 받고, 상태는 서버에만 둔다** | 채택. 고르는 것도 승인하는 것도 서버에 들어온 owner뿐이다. 레포의 어떤 파일도 배포를 일으키지 않는다. 대기 중인 배포(`request`), 이력(`history`), 텔레그램 알림이 기록이다 |
| 레포의 `deploy/production.env` + 서버에서 승인 | 봇이 파일을 바꿀 수 있어 승인 때 owner가 레포 값과 서버 값을 둘 다 봐야 한다. 배포마다 PR이 하나씩 생긴다 |
| 서버의 `/etc` 파일을 owner가 손으로 고친다 | digest를 손으로 옮겨 적다 틀리기 쉽다. 커밋 확인과 미리 알림을 건너뛰기 쉽다 |
| `workflow_dispatch`나 environment 승인 | 봇이 owner 계정으로 통과한다(#55). 서버 접속 키를 GitHub에 둬야 한다 |

## 레포에서 가져오는 방법

| 방법 | 판단 |
|---|---|
| **레포 읽기 전용 배포 키(SSH) + `git fetch`** | 채택. 레포 하나만 읽고 사람 계정에 묶이지 않으며 만료가 없다. 개인키는 서버에서 만들어 서버 밖으로 나가지 않는다. 커밋이 main에 있는지, PR 번호(squash 커밋 제목의 `(#번호)`), 마이그레이션 변경을 git으로 알 수 있다 |
| fine-grained 토큰 + REST API | owner 계정에 묶이고 만료가 있다. 커밋·PR 정보를 얻으려면 요청이 여럿이다 |
| GitHub Actions가 서버로 밀어 넣기 | 서버 접속 키를 GitHub에 둬야 한다(#52 공통 규칙에 어긋난다) |

호스트 키는 `github-known-hosts`로 고정하고 `StrictHostKeyChecking=yes`로 붙는다. GitHub가 호스트 키를 바꾸면 main 받기가 실패한다. `gh api meta --jq '.ssh_keys[]'`로 새 키를 확인해 파일을 다시 설치한다.

## 파일

| 파일 | 서버에서의 위치 | 역할 |
|---|---|---|
| `bin/deploy` | `/opt/akkimpyo/bin/`, 링크 `/usr/local/sbin/akkimpyo-deploy` | 배포 명령과 배포 서비스 |
| `systemd/akkimpyo-deploy.service` | `/etc/systemd/system/` | 명령이 시작한다. `[Install]`이 없어 켜 둘(enable) 것이 없다 |
| `bin/block-metadata`, `systemd/akkimpyo-block-metadata.service` | `/opt/akkimpyo/bin/`, `/etc/systemd/system/` | 컨테이너가 인스턴스 메타데이터(백업 자격)에 닿지 못하게 막는다. `docs/ops/server-setup.md` |
| `bin/trim-container-logs`, `systemd/akkimpyo-trim-logs.service`, `.timer` | `/opt/akkimpyo/bin/`, `/etc/systemd/system/` | 세 컨테이너의 실행 로그에서 12일 지난 줄을 매일 지운다(#600). `docs/ops/server-setup.md` 6.1 |
| `github-known-hosts` | `/opt/akkimpyo/deploy/` | GitHub의 SSH 호스트 키(`gh api meta`의 값, 2026-11-27 확인) |
| `compose.yaml`, `Caddyfile`, `db-init.sh`, `env.allowlist` | `/opt/akkimpyo/deploy/` | 운영 compose와 그 파일들(PR #306). 스크립트는 이 사본만 쓴다 |
| (서버에만) | `/etc/akkimpyo/app.env` | 비밀값과 운영 값(root, 600). 이름은 `env.example` |
| (서버에만) | `/etc/akkimpyo/deploy-key` | 레포 읽기 전용 배포 키의 개인키(root, 600) |
| (서버에만) | `/etc/akkimpyo/docker/config.json` | ghcr.io 이미지 받기 토큰(읽기 전용). 패키지가 공개면 없어도 된다 |
| (서버에만) | `/usr/local/bin/cosign` | 빌드 증명 확인(#477). 판과 체크섬은 `docs/ops/server-setup.md` 1.7 |
| (서버에만, 없어도 된다) | `/etc/akkimpyo/deploy.env` | 설정. 없으면 아래 기본값이 운영 값이다 |
| (서버에만) | `/var/lib/akkimpyo-deploy/` | 잠금, 대기 중인 배포, 이력, 못 보낸 알림(root, 700) |

서버의 파일은 모두 root 소유이고 레포의 내용으로 자동으로 바뀌지 않는다. 스크립트, compose, 허용 목록을 바꾸려면 owner가 다시 설치한다.
서버에 필요한 자격은 레포 읽기 전용 배포 키와 이미지 받기 토큰 둘뿐이다. 둘 다 레포와 GitHub Actions에 없다.
빌드 증명 확인에는 GitHub 토큰을 두지 않는다. 증명은 ghcr.io에 이미지와 함께 있고(패키지가 비공개면 이미지 받기 토큰으로 읽는다), 서명은 공개 Sigstore의 신뢰 루트로 확인한다.

## 서버 설치 (owner가 따로 OK한 뒤)

PR #306의 설치(compose, Caddyfile, db-init.sh, 허용 목록, app.env)와 `deploy/backup.md`의 백업 설치를 먼저 끝낸다. 레포를 받은 폴더에서 root로 실행한다.

```
# 0. 예전 판의 배포 타이머를 설치했었다면 끄고 지운다. 없으면 이 단계는 오류 없이 지나간다.
systemctl disable --now akkimpyo-deploy.timer 2>/dev/null || true
rm -f /etc/systemd/system/akkimpyo-deploy.timer

# 1. 레포 읽기 전용 배포 키. 개인키는 서버에서 만들고 밖으로 옮기지 않는다.
ssh-keygen -t ed25519 -N '' -C akkimpyo-deploy -f /etc/akkimpyo/deploy-key
cat /etc/akkimpyo/deploy-key.pub
#    이 공개키를 GitHub 레포 Settings > Deploy keys에 넣는다. "Allow write access"는 켜지 않는다.

# 2. 이미지 받기 토큰(ghcr.io 패키지가 비공개일 때). read:packages만 있는 토큰을 파일로 받아 표준 입력으로 넣는다.
install -d -m 700 /etc/akkimpyo/docker
docker --config /etc/akkimpyo/docker login ghcr.io --username <GitHub 사용자> --password-stdin </경로/토큰파일
rm /경로/토큰파일

# 3. 스크립트, 명령 링크, 호스트 키, 단위 파일
install -m 755 deploy/bin/deploy /opt/akkimpyo/bin/
ln -sfn /opt/akkimpyo/bin/deploy /usr/local/sbin/akkimpyo-deploy
install -m 644 deploy/github-known-hosts /opt/akkimpyo/deploy/
install -m 644 deploy/systemd/akkimpyo-deploy.service /etc/systemd/system/
systemctl daemon-reload

# 4. 확인. 타이머가 없어야 하고, 상태가 나와야 한다.
systemctl list-timers --all 'akkimpyo-deploy*'      # 0 timers listed
sudo akkimpyo-deploy
```

호스트에 필요한 것은 docker(compose 플러그인), git, openssh-client, util-linux(flock), coreutils(timeout, date), tzdata, cosign이다.
cosign은 apt 패키지가 아니라 릴리스 파일을 체크섬과 함께 받는다(`docs/ops/server-setup.md` 1.7). 버전 명령이 ghcr.io(증명)와 `tuf-repo-cdn.sigstore.dev`(Sigstore 신뢰 루트)에 닿아야 한다. 신뢰 루트는 root의 `~/.sigstore`에 받아 둔다(추정, sudo가 HOME을 /root로 바꾸므로).
서비스는 `ProtectSystem=strict`, `ProtectHome=yes`로 돈다. 그래서 이미지 받기 토큰을 `/root/.docker`가 아니라 `/etc/akkimpyo/docker`에 둔다. 명령도 같은 곳을 쓴다.

## 운영

```
# 상태, 이력 5줄, 되돌릴 때 줄 값
sudo akkimpyo-deploy

# 전체 이력: 시각, 결과(성공, 되돌림, 되돌림 실패, 멈춤, 중단, 취소), 서버·웹 digest, SW_DISABLE, 커밋, 걸린 초, 단계
sudo cat /var/lib/akkimpyo-deploy/history

# 진행 중인 배포의 로그
journalctl -u akkimpyo-deploy -o cat -f

# 복원할 때(docs/db/restore-runbook.md): 대기 중인 배포를 취소하고, 교체가 돌고 있지 않은지 본다.
sudo akkimpyo-deploy --cancel
systemctl is-active akkimpyo-deploy.service      # inactive나 failed면 돌고 있지 않다

# 도는 컨테이너. compose 명령은 이미지 변수 없이는 멈추므로 docker로 본다(PR #306).
docker ps --filter label=com.docker.compose.project=akkimpyo
docker logs akkimpyo-server-1
```

- 배포는 owner가 명령할 때만 일어나므로 복원 중에 배포를 "멈춰 둘" 타이머가 없다. 복원 중에는 배포 명령을 실행하지 않는다.
- 새 스키마에 맞춘 `integrity-checks.sql`은 마이그레이션이 든 배포가 끝난 **뒤에** 설치한다(`deploy/backup.md`).
- 서버에서 `docker image prune`을 돌리면 되돌리기에 쓸 바로 앞 판 이미지가 지워질 수 있다. 그 명령을 쓰지 않는다. 지워졌으면 같은 명령이 ghcr.io에서 다시 받는다.

### 설정(`/etc/akkimpyo/deploy.env`, 없어도 된다)

`이름=값` 줄만 읽고 모르는 이름이 있으면 멈춘다. 시험이 이 파일로 경로와 시간을 바꾼다.

| 이름 | 기본값 |
|---|---|
| `WAIT_SECONDS` | `600` |
| `HEALTH_TRIES`, `HEALTH_INTERVAL_SECONDS`, `HEALTH_REQUEST_SECONDS` | `24`, `5`, `35` |
| `PROXY_WAIT_SECONDS` | `60` |
| `LOCK_WAIT_SECONDS` | `60` |
| `REPO_URL`, `REPO_BRANCH` | `git@github.com:lomong7807/akkimpyo.git`, `main` |
| `SERVER_REPOSITORY`, `WEB_REPOSITORY` | `ghcr.io/lomong7807/akkimpyo-server`, `ghcr.io/lomong7807/akkimpyo-web` |
| `COMPOSE_PROJECT`, `COMPOSE_FILE_PATH`, `ENV_ALLOWLIST_FILE`, `APP_ENV_FILE` | `akkimpyo`, `/opt/akkimpyo/deploy/compose.yaml`, `/opt/akkimpyo/deploy/env.allowlist`, `/etc/akkimpyo/app.env` |
| `DEPLOY_KEY_FILE`, `KNOWN_HOSTS_FILE`, `TELEGRAM_ENV_FILE` | `/etc/akkimpyo/deploy-key`, `/opt/akkimpyo/deploy/github-known-hosts`, `/etc/akkimpyo/telegram.env` |
| `DEPLOY_STATE_DIR`, `BACKUP_BIN`, `HEALTH_URL` | `/var/lib/akkimpyo-deploy`, `/opt/akkimpyo/bin/backup`, `http://127.0.0.1:8080/actuator/health` |

### ghcr.io의 옛 이미지 (안, owner 확정 전)

범위 보강 4의 정리 정책 안이다. 자동으로 지우는 것은 만들지 않았다.

- 배포 이력(`history`)에 나온 digest와 최근 20번의 Image 실행이 만든 것은 지우지 않는다. 되돌리기에 쓴다.
- 그 밖의 것은 owner가 GitHub의 패키지 화면에서 지운다. 지우기 전에 서버의 `history`에 없는지 본다.

## 시험

```
deploy/tests/deploy-run
```

Docker(buildx, compose 플러그인)만 있으면 된다. 운영 compose 대신 시험용 최소 compose(`tests/deploy-fixture/compose.yaml`)와 작은 이미지(가짜 서버·웹)를 쓴다.
레포는 시험 안의 git 저장소(가짜 ssh가 `git-upload-pack`으로 잇는다, main 밖의 커밋도 있다), 레지스트리는 시험 안에서 호스트 네트워크의 127.0.0.1에만 띄운 것, 텔레그램, 백업, `systemctl`, `iptables`, `cosign`은 가짜다. 가짜 cosign은 받은 인자를 남기고 고른 이미지에서 실패한다. 시험은 인자(인증서 이름, 발급자, 커밋)와, 실패하면 교체하지 않고 알리는지를 본다.
운영 서버, GitHub, ghcr.io에 접속하지 않는다. 자기가 만든 컨테이너, 볼륨, 네트워크, 이미지만 지운다. CI에서는 `.github/workflows/backup-test.yml`의 `deploy` job이다.

확인하지 않은 것: 실제 VM의 systemd에서 서비스의 격리 설정(`ProtectSystem=strict` 등) 아래 docker, git, ssh가 도는지(시험은 `systemd-analyze verify`까지), 실제 GitHub 배포 키와 ghcr.io 토큰으로 받기, 텔레그램 실제 전송(전송기는 PR #129에서 시험), 실제 iptables에서 규칙이 컨테이너의 메타데이터 요청을 막는지, 진짜 cosign이 main의 Image 실행이 붙인 증명을 받아들이는지(머지 뒤 첫 Image 실행으로 본다. cosign v3.1.6은 다른 공개 레포의 GitHub 증명을 토큰 없이 확인하고, 커밋이나 인증서 이름이 다르면 거부하는 것을 2026-12-02에 맥에서 확인했다).
