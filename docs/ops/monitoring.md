# 알림

- 상태: 안(2026-11-30, devops). 표기(확인·추정·미확인·아직 없음)는 [README](README.md)를 따른다.
- 원칙: **받으면 할 일이 있는 것만 알린다.** 성공한 백업처럼 할 일이 없는 것은 알리지 않는다. 배포가 끝났다는 알림은 내가 서버에서 실행한 배포의 결과를 보는 용도로 둔다.
- 모든 알림은 `/opt/akkimpyo/bin/notify-telegram`으로 텔레그램에 간다. 토큰 파일 `/etc/akkimpyo/telegram.env`가 root 소유, 권한 600이 아니면 보내지 않는다(확인).
- 알림 글에 비밀값, 이메일, 거래 내용을 넣지 않는다.

## 1. 배포 (`[아낌표 배포]`, 확인)

알림의 전체 목록과 할 일은 [`deploy/deploy.md`](../../deploy/deploy.md) '알림'이 원본이다. 그중 바로 움직여야 하는 것만 추린다.

| 알림 | 할 일 |
|---|---|
| 서버에서 배포 명령을 받았다. N분 뒤 교체한다 | 내가 실행한 것인지 본다. 아니면 10분 안에 서버에서 `sudo akkimpyo-deploy --cancel`([deploy.md](deploy.md) 5절) |
| 교체하지 않았다 | 아무것도 바뀌지 않았다. 이유를 고친 뒤 같은 명령을 다시 실행한다 |
| 이전 이미지로 되돌렸다 | 서버는 앞 버전으로 돌아가 있다. 원인을 고친 버전으로 다시 명령한다([deploy.md](deploy.md) 4절) |
| 되돌렸지만 되돌린 판도 확인을 통과하지 못했다 | 서비스가 멈춰 있을 수 있다. `docker logs akkimpyo-server-1`. 복원이 필요할 수 있다([backup-restore.md](backup-restore.md)) |
| 되돌리지 않고 멈췄다 | 앞 버전으로 같은 명령을 실행한다([deploy.md](deploy.md) 4절) |
| 교체 중에 예상하지 못하게 끝났다 | `docker ps --filter label=com.docker.compose.project=akkimpyo`로 도는 것을 본다 |
| 대기 중이던 배포를 취소했다 | 내가 취소한 것이 아니면 서버 접속 자격이 새었는지 본다([secrets.md](secrets.md)) |
| 교체하지 않았다: … 이미지의 빌드 증명을 확인하지 못했다 | 그 커밋의 Image 실행에서 `Attest server`·`Attest web`이 성공했는지 본다. 증명이 없는 이미지는 배포하지 않는다(#477). 내가 실행하지 않았거나 다른 곳의 증명이면 레지스트리 쓰기 자격과 서버 접속 자격이 새었는지 본다 |

보내지 못한 결과 알림은 `/var/lib/akkimpyo-deploy/unsent.*`에 남고 다음 명령이나 배포 서비스 실행이 다시 보낸다.

## 2. 백업 (`[아낌표 백업]`, 확인)

| 알림 | 언제 | 할 일 |
|---|---|---|
| 백업이 실패했다. 단계: …, 종료 코드: … | 어느 단계든 실패 | `journalctl -u akkimpyo-backup.service`(추정)로 원인을 본다. 고친 뒤 한 번 돌려 본다 |
| 덤프 크기가 직전보다 20% 넘게 줄었다 | 백업은 올라갔다. 알림에 객체 이름이 있다 | 데이터가 지워졌는지 본다. 의도한 삭제가 아니면 그 앞 백업을 지키며 복원을 검토한다. 7일 보존 규칙 안에 판단한다 |
| 성공한 백업이 26시간 넘게 없다 | `akkimpyo-backup-check.timer`가 매시간 보고, 같은 문제는 6시간마다 | 타이머가 멈춰 있는지(`systemctl list-timers 'akkimpyo-*'`), 앞의 실패 알림을 놓쳤는지 본다 |
| 메타데이터 차단 규칙을 확인하지 못했다 | 같은 점검이 매시간 `block-metadata --check`로 본다(#477). 같은 문제는 6시간마다 | 그동안 컨테이너가 백업 자격을 얻을 수 있었다. `sudo systemctl restart akkimpyo-block-metadata.service` 뒤 `--check`. 그 사이 낯선 백업 객체가 올라갔는지 본다([server-setup.md](server-setup.md) 3절) |
| 보안 감사 기록(security_audit_event)이 N행이다(한도 200000) | 같은 점검이 매시간 센다(#598). 같은 문제는 6시간마다. 재지 못해도(표가 없다, DB가 응답하지 않는다) 같은 알림 자리로 알린다 | 인증 경로로 요청을 되풀이하는 곳이 있을 수 있다. `sudo docker exec akkimpyo-db-1 psql -U postgres -d accountbook -c "SELECT kind, outcome, count(*), min(occurred_at), max(occurred_at) FROM security_audit_event GROUP BY 1, 2 ORDER BY 3 DESC"`로 어느 종류가 늘었는지 본다. 로그인 실패나 재설정 요청이면 요청 제한(#524) 전까지는 프록시에서 그 IP를 막는 것을 검토한다. 행을 손으로 지우지 않는다(14일 뒤 정리 작업이 지운다). 디스크 알림도 함께 왔는지 본다 |
| DB 데이터가 있는 디스크의 사용률이 N%다(한도 80%) | 같은 점검이 매시간 DB 컨테이너 안에서 `PGDATA`의 파일 시스템을 `df`로 잰다(#598). 같은 문제는 6시간마다. 재지 못해도 알린다 | 다 차면 DB가 쓰기를 멈추고 서비스 전체가 멈춘다. `df -h /var/lib/docker`, `sudo docker system df`로 무엇이 차지하는지 본다. 감사 기록 알림이 같이 왔으면 위 줄부터. 아니면 쓰지 않는 이미지(`sudo docker image prune`, 지금과 바로 앞 판은 남긴다)와 다른 서비스(prometheus 등)의 데이터를 본다. DB 볼륨의 파일은 손으로 지우지 않는다 |

보내지 못한 백업 알림은 `/var/lib/akkimpyo-backup/unsent-alerts`에 남고 `backup-check`가 다시 보낸다.
돌고 있는 DB 컨테이너가 없으면(첫 배포 전) DB 점검 두 가지는 조용히 건너뛴다. DB가 멈춘 것은 백업 실패 알림이 알린다.

### DB 점검의 한도 (#598, devops 2026-12-02)

한도는 `deploy/bin/backup-check`의 상수다. `backup.env`나 환경 변수로 바꾸지 않는다(설정 허용 목록을 늘리지 않으려고). 바꾸려면 파일을 고쳐 다시 설치한다.

- **행 수 200000.** `security_audit_event`는 14일 뒤 지워지고 사용자는 owner 한 명이다. 로그인 실패, 재설정, 탈퇴는 14일에 수십 줄이다(추정).
  출처 거부는 1분에 한 줄로 묶이면(#598 서버 쪽) 14일 내내 거부가 있어도 20160줄이다. 그 10배쯤을 넘으면 누가 되풀이해 쌓고 있다고 본다.
  200000행은 인덱스까지 50MB 안팎이라(추정, 한 행 250바이트) 디스크가 위험해지기 훨씬 전에 먼저 울린다.
- **디스크 80%.** DB 볼륨은 VM 디스크에 있고 owner의 다른 서비스(prometheus, grafana)와 같이 쓴다([ADR 005](../adr/005-deployment-topology.md)). 차는 속도는 재지 않았다(미확인).
  점검이 한 시간마다라서, 남은 20%를 이미지 정리나 원인 차단에 쓸 시간으로 둔다. 사용률은 `df`처럼 root 예약분을 뺀, DB(postgres 사용자)가 쓸 수 있는 공간에 대해 잰다.
- **읽기.** 백업과 같은 접속(DB 컨테이너 안 로컬 소켓, 같은 DB 사용자)을 쓰고 새 역할이나 비밀값을 만들지 않는다.
  세션은 `default_transaction_read_only=on`, `statement_timeout=30s`, `lock_timeout=10s`로 연다. 하는 일은 `SELECT count(*)` 하나와 컨테이너 안의 `df`다.

## 3. 컨테이너 로그 정리 (`[아낌표 로그 정리]`, 확인)

`akkimpyo-trim-logs.timer`가 매일 04:10에 세 컨테이너의 실행 로그에서 12일 지난 줄을 지운다(#600, [server-setup.md](server-setup.md) 6.1). 실패할 때만 알린다.

| 알림 | 언제 | 할 일 |
|---|---|---|
| 컨테이너 실행 로그의 오래된 줄을 지우지 못했다. 종료 코드: … | 그날 정리가 실패했다. 다음 날 다시 돈다 | `journalctl -u akkimpyo-trim-logs -o cat`으로 이유를 본다. `json-file이 아니라`나 `압축된 로그`면 운영 compose의 `x-logging`이 바뀌었는지, `Read-only file system`이면 서비스의 `ReadWritePaths`가 Docker 데이터 폴더와 맞는지 본다. 고친 뒤 `sudo systemctl start akkimpyo-trim-logs.service`. 이틀 넘게 지우지 못하면 처리방침의 보관 14일을 넘길 수 있어 security에게도 알린다 |

타이머가 꺼져 있으면 알림이 없다. 첫 배포 뒤 한 번 [server-setup.md](server-setup.md) 8절로 본다.

## 4. 아직 없는 것

| 감시 | 상태 | 영향 |
|---|---|---|
| 서버 밖에서 보는 감시(VM이나 Docker가 통째로 죽었을 때) | 아직 없음(#54) | 서버가 죽으면 위 알림이 모두 나가지 않는다. 26시간 무소식 알림도 서버 안에서 돌기 때문이다 |
| 5xx 알림 | 아직 없음(#54) | 아래 정의만 정했다 |
| 가입 허용 목록이 비어 있다는 알림 | 배포 때만 있다(#52 범위 보강 23). 미리 알림과 완료 알림에 `가입 허용 목록: 비어 있음` 줄이 붙는다(확인, `deploy/tests/deploy-suite`). 배포 사이에 `app.env`를 바꾼 것은 보지 않는다 | 비어 있으면 서버는 뜨지만 아무도 가입할 수 없다. 첫 배포 전에 [server-setup.md](server-setup.md) 5.3으로도 본다 |
| 인증서 만료 | 아직 없음(미정) | Caddy가 갱신한다. 실패를 알려 주는 것은 없다. 디스크 사용률은 DB 볼륨의 파일 시스템만 본다(2절, #598) |

### 5xx 알림의 정의 (#54 댓글, 2026-11-26)

- 5분 동안 앱의 ERROR 로그와 프록시의 502·503·504 응답을 합쳐 5건 이상이면 알린다.
- 408을 500으로 바꾼 WARN은 세지 않는다.
- 알림에는 건수와 요청 id만 넣는다. 경로, 사용자, 본문은 넣지 않는다.
- 어디서 셀지(서버의 타이머, owner의 prometheus)는 정하지 않았다(미확인).
