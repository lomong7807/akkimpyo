# 운영 문서

- 상태: 안(2026-11-30, devops). [#54](https://github.com/lomong7807/akkimpyo/issues/54)의 문서다.
- 기준: main `4ff4524`(2026-11-30)의 `deploy/`, `.github/`, `docs/db/`, `docs/adr/`, `scripts/`. 첫 배포는 아직 하지 않았다. `deploy/production.env`는 main에 아직 없다(첫 배포 PR이 만든다).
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
| [deploy.md](deploy.md) | 배포 PR 만들기, 머지 뒤 일어나는 일, 되돌리기, 마이그레이션 규칙, service worker 긴급 끄기, 배포 뒤 확인 |
| [backup-restore.md](backup-restore.md) | 백업의 종류와 한계, 보관, 복원 때 서버에서 할 일, 백업 고르기, 복원 훈련 |
| [monitoring.md](monitoring.md) | 텔레그램 알림과 받았을 때 할 일, 아직 없는 감시 |
| [secrets.md](secrets.md) | 비밀값의 이름과 위치, 바꾸는 절차, 새었을 때 |
| [server-setup.md](server-setup.md) | 첫 배포 전 서버 설치(한 번) |
| [domain.md](domain.md) | 임시 주소와 정식 도메인으로 바꾸기 |
| [postmortem-template.md](postmortem-template.md) | 회고 양식 |

원본은 아래 파일이다. 이 디렉터리의 문서는 원본을 옮겨 적지 않고 링크한다. 서로 다르면 원본이 맞다.

- 배포: [`deploy/deploy.md`](../../deploy/deploy.md), [`deploy/bin/deploy`](../../deploy/bin/deploy), 배포 PR 양식 [`.github/PULL_REQUEST_TEMPLATE/deploy.md`](../../.github/PULL_REQUEST_TEMPLATE/deploy.md)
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
    timers[systemd 타이머: deploy, backup, backup-check]
  end
  timers -->|읽기 전용 배포 키| gh[GitHub main]
  timers -->|이미지 받기| ghcr[ghcr.io]
  timers -->|암호화한 백업| oci[(Object Storage)]
  timers -->|알림| tg[텔레그램]
```

- 컨테이너: `akkimpyo-proxy-1`, `akkimpyo-server-1`, `akkimpyo-db-1`. 볼륨: `db-data`, `caddy-data`, `caddy-config`, `assets-prev`(`deploy/compose.yaml`).
- 같은 VM의 prometheus, grafana와 그 컨테이너·네트워크·볼륨·Docker 데몬 설정은 건드리지 않는다(ADR 005, `server-setup.md` 1.2).
- 서버에서 `docker image prune`, `docker system prune`을 돌리지 않는다. 되돌리기에 쓸 앞 판 이미지와 owner의 다른 서비스 이미지가 지워진다.

## 누가 무엇을 하나

| 누구 | 하는 것 | 하지 않는 것 |
|---|---|---|
| owner | 배포 PR 머지, 서버 접속과 설치, 비밀값 넣기와 바꾸기, 복원과 복원 훈련, 운영 DB를 고치는 일의 승인 | — |
| devops(봇) | 배포 PR과 이 문서 준비, 알림 해석 돕기 | 서버 접속, 클라우드 명령, 배포 workflow 실행, 머지 |
| 다른 봇 | 이슈와 PR | 서버, 비밀값, 운영 DB |
| CI(GitHub Actions) | 이미지 빌드(`image.yml`), 배포 PR 검사(`deploy-pr.yml`), 테스트 | 서버에 배포하지 않는다. 서버가 main을 가져간다(pull 방식) |
| 서버(타이머) | main의 `deploy/production.env`를 보고 교체, 매일 백업, 무소식 점검 | 레포에 쓰지 않는다(배포 키는 읽기 전용) |

## 받아들인 위험 (ADR 005, 확인)

- VM 한 대라 VM이 죽으면 서비스가 멈춘다. 서버 밖에서 보는 감시는 아직 없다([monitoring.md](monitoring.md)).
- 무료 VM이 오래 놀면 회수될 수 있다. 백업은 계정 안의 Object Storage와 owner 맥의 사본 하나다([backup-restore.md](backup-restore.md)).
- owner의 다른 서비스와 CPU, 메모리, 디스크, Docker 데몬을 나눠 쓴다.
