# 운영 문서

- 상태: 안(2026-11-30, devops). [#54](https://github.com/lomong7807/akkimpyo/issues/54)의 문서다.
- 기준: main `4ff4524`(2026-11-30)의 `deploy/`, `.github/`, `docs/db/`, `docs/adr/`, `scripts/`. 첫 배포는 아직 하지 않았다. 배포 방식은 2026-12-01에 바뀌었다(#52): owner가 서버에서 버전을 골라 명령할 때만 배포한다([deploy.md](deploy.md)). #52를 닫으며 2026-12-02에 main `f277267`의 `deploy/`와 이 디렉터리의 배포·키·주소 줄을 다시 대조했다.
- 서버는 "춘천 리전 VM"이라고만 쓴다. 서버 IP, 주소 후보, 이메일, 비밀값은 적지 않는다. 예시는 `example.com`과 `<...>` 자리 표시만 쓴다.

## 표기

| 표기 | 뜻 |
|---|---|
| **확인** | 2026-11-30(KST)에 main의 파일이나 머지된 PR을 읽어 봤다. 파일에서 가져온 이름, 경로, 명령은 따로 적지 않아도 확인이다 |
| **추정** | 확인한 것에서 미루어 생각했다. 이 문서가 처음 적은 서버 명령은 모두 추정이다(돌려 보지 않았다) |
| **미확인** | 보지 못했다. 서버, Oracle Cloud 콘솔, GitHub·텔레그램 설정 화면은 보지 않았다 |
| **아직 없음(#번호)** | main에 없다. 괄호의 이슈가 다룬다 |

## 문서

| 문서 | 다루는 것 |
|---|---|
| [deploy.md](deploy.md) | 배포할 버전 고르기, 서버에서 배포 명령 실행, `yes` 뒤 일어나는 일, 되돌리기, 마이그레이션 규칙, service worker 긴급 끄기, 배포 뒤 확인 |
| [backup-restore.md](backup-restore.md) | 백업의 종류와 한계, 보관, 복원 때 서버에서 할 일, 백업 고르기, 복원 훈련 |
| [monitoring.md](monitoring.md) | 텔레그램 알림과 받았을 때 할 일, 아직 없는 감시 |
| [secrets.md](secrets.md) | 비밀값의 이름과 위치, 바꾸는 절차, 새었을 때 |
| [server-setup.md](server-setup.md) | 첫 배포 전 서버 설치(한 번) |
| [domain.md](domain.md) | 임시 주소와 정식 도메인으로 바꾸기 |
| [postmortem-template.md](postmortem-template.md) | 회고 양식 |

원본은 아래 파일이다. 이 디렉터리의 문서는 원본을 옮겨 적지 않고 링크한다. 서로 다르면 원본이 맞다.

- 배포: [`deploy/deploy.md`](../../deploy/deploy.md), [`deploy/bin/deploy`](../../deploy/bin/deploy)(서버의 `akkimpyo-deploy` 명령), [`deploy/systemd/akkimpyo-deploy.service`](../../deploy/systemd/akkimpyo-deploy.service)
- 메타데이터 차단: [`deploy/bin/block-metadata`](../../deploy/bin/block-metadata), [`deploy/systemd/akkimpyo-block-metadata.service`](../../deploy/systemd/akkimpyo-block-metadata.service)
- 컨테이너 로그 정리: [`deploy/bin/trim-container-logs`](../../deploy/bin/trim-container-logs), [`deploy/systemd/akkimpyo-trim-logs.timer`](../../deploy/systemd/akkimpyo-trim-logs.timer)
- 백업: [`deploy/backup.md`](../../deploy/backup.md), [`docs/db/backup-restore.md`](../db/backup-restore.md), [`docs/db/restore-runbook.md`](../db/restore-runbook.md)
- 결정: [ADR 005](../adr/005-deployment-topology.md)(배포 구성), [ADR 008](../adr/008-backup-restore.md)(백업·복원), [`docs/db/migration-standards.md`](../db/migration-standards.md)

## 구성 (ADR 005, 확인)

```mermaid
flowchart LR
  user[아이폰 Safari·홈 화면 앱] -->|443| proxy
  subgraph vm[춘천 리전 VM]
    subgraph ak[compose 프로젝트 akkimpyo]
      proxy[proxy: Caddy + 웹 정적 파일] -->|/api, /actuator| server[server: Spring Boot]
      server --> db[(db: PostgreSQL 17)]
    end
    other[owner의 prometheus, grafana]
    cmd[배포 명령 akkimpyo-deploy와 akkimpyo-deploy.service: owner가 실행할 때만]
    timers[systemd 타이머: backup, backup-check, trim-logs]
  end
  owner[owner의 SSH] -->|sudo akkimpyo-deploy 버전| cmd
  cmd -->|읽기 전용 배포 키| gh[GitHub main]
  cmd -->|이미지 받기| ghcr[ghcr.io]
  cmd -->|직전 백업| oci[(Object Storage)]
  timers -->|암호화한 백업| oci
  cmd -->|알림| tg[텔레그램]
  timers -->|알림| tg
```

- 배포 타이머는 없다. GitHub에서 서버로 가는 길도 없다(확인, `deploy/systemd/`, `deploy/tests/deploy-suite` 'systemd 단위 파일').
- 컨테이너: `akkimpyo-proxy-1`, `akkimpyo-server-1`, `akkimpyo-db-1`. 볼륨: `db-data`, `caddy-data`, `caddy-config`, `assets-prev`(`deploy/compose.yaml`).
- 같은 VM의 prometheus, grafana와 그 컨테이너·네트워크·볼륨·Docker 데몬 설정은 건드리지 않는다(ADR 005, `server-setup.md` 1.2).
- 서버에서 `docker image prune`, `docker system prune`을 돌리지 않는다. 되돌리기에 쓸 앞 판 이미지와 owner의 다른 서비스 이미지가 지워진다.

## 누가 무엇을 하나

| 누구 | 하는 것 | 하지 않는 것 |
|---|---|---|
| owner | 배포할 버전을 골라 서버에서 배포 명령 실행(`sudo akkimpyo-deploy`), 서버 접속과 설치, 비밀값 넣기와 바꾸기, 복원과 복원 훈련, 운영 DB를 고치는 일의 승인 | — |
| devops(봇) | 이 문서와 배포 스크립트 준비, 배포할 버전의 정보(커밋, digest, 마이그레이션) 정리, 알림 해석 돕기 | 서버 접속, 클라우드 명령, 배포 명령 실행, 머지 |
| 다른 봇 | 이슈와 PR | 서버, 비밀값, 운영 DB |
| CI(GitHub Actions) | main 머지 때 이미지 빌드·푸시(`image.yml`), 테스트 | 배포하지 않는다. main 머지는 배포를 일으키지 않고, 배포 workflow는 없다. 서버에 접속하지 않는다 |
| 서버(배포 명령) | owner가 실행했을 때만: main 커밋과 이미지 확인, owner의 `yes`, 미리 알림, 10분 뒤 교체 | 레포에 쓰지 않는다(배포 키는 읽기 전용) |
| 서버(타이머·서비스) | 매일 백업, 무소식 점검, 매일 컨테이너 로그의 12일 지난 줄 지우기, Docker가 뜰 때 메타데이터 차단 규칙 넣기 | 배포하지 않는다(배포 타이머는 없다) |

## 보관 기간

| 무엇 | 어디 | 기간 | 근거 |
|---|---|---|---|
| 프록시 접근 로그(IP 포함) | 프록시 볼륨의 `/data/access-log/` | 최대 14일 | owner 결정 2026-12-01(ADR 005 결정 6). `deploy/Caddyfile`의 `roll_at 00:00`, `roll_keep_for 11d`(확인. 줄은 최대 13일 남짓) |
| 컨테이너 로그(프록시, 앱, DB) | Docker json-file | 최대 14일(크기 10MB × 5개 안에서) | #600. `deploy/bin/trim-container-logs`가 매일 12일 지난 줄을 지운다(확인. 줄은 최대 13일 남짓). 크기는 `deploy/compose.yaml`(확인). 프록시 로그는 IP를 지우고 남긴다(`deploy/Caddyfile`의 `log default`, 확인) |
| journald | 서버 | 35일 이상 | 백업 이름을 찾는 데 쓴다(`server-setup.md` 1.8). 아낌표 사용자의 IP는 journald로 가지 않는다(추정, `server-setup.md` 1.8) |
| 백업 | Object Storage | 최대 35일 | ADR 008, P-229 |
| 삭제 기록 | 운영 DB(2단계 전에 만든다, #140) | 40일 | owner 결정 2026-12-01. 백업보다 길어야 복원 뒤 다시 지울 수 있다 |

## 받아들인 위험 (ADR 005, 확인)

- VM 한 대라 VM이 죽으면 서비스가 멈춘다. 서버 밖에서 보는 감시는 아직 없다([monitoring.md](monitoring.md)).
- 무료 VM이 오래 놀면 회수될 수 있다. 백업은 계정 안의 Object Storage와 owner 맥의 사본 하나다([backup-restore.md](backup-restore.md)).
- owner의 다른 서비스와 CPU, 메모리, 디스크, Docker 데몬을 나눠 쓴다.
