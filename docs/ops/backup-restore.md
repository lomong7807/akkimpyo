# 백업과 복원

- 상태: 안(2026-11-30, devops). 표기(확인·추정·미확인·아직 없음)는 [README](README.md)를 따른다.
- 원본: 설계는 [`docs/db/backup-restore.md`](../db/backup-restore.md)와 [ADR 008](../adr/008-backup-restore.md), 서버 쪽 설치와 명령은 [`deploy/backup.md`](../../deploy/backup.md), 복원 순서는 [`docs/db/restore-runbook.md`](../db/restore-runbook.md)다.
- 이 문서는 런북이 #54로 미룬 것(3번 "지금 상태" 덤프 명령, 4번 백업 고르기)과 운영 중에 지킬 것을 적는다. **이 문서가 처음 적은 서버 명령은 돌려 보지 않았다(추정).** 첫 복원 훈련 때 owner가 확인하고 고친다.
- 백업, 복원, 운영 DB를 고치는 일은 모두 owner가 한다.

## 1. 백업의 종류와 한계 (확인)

| 종류 | 언제 | 무엇 | 어디 |
|---|---|---|---|
| 매일 백업 | `akkimpyo-backup.timer`, 매일 03:30 KST | `pg_dump -Fc`, `globals.sql`, `manifest.txt`, `meta.txt`, `integrity-checks.sql`, `SHA256SUMS`를 tar로 묶고 age 공개키로 암호화한 `akkimpyo-<시각>KST.tar.age`와 그 sha256 | Object Storage `daily/`. 주의 첫 성공은 `weekly/`에도 |
| 배포 직전 백업 | 배포 때 교체 직전 | 매일 백업과 같다 | 같다. 객체 이름은 "배포가 끝났다" 알림에 있다 |
| 훈련 사본 | 복원 훈련 때 | 내려받은 암호화 파일 하나 | owner 맥(OCI 계정 밖) |
| 기본 백업(시점 복구, 켰을 때만) | `akkimpyo-basebackup.timer`, 매일 04:00 KST | `pg_basebackup` tar를 gzip·age로 암호화한 `akkimpyo-base-<시각>KST.tar.gz.age`와 그 sha256 | `base/` |
| WAL(시점 복구, 켰을 때만) | `akkimpyo-wal-ship.timer`, 1분마다 | 다 쓴 WAL 파일 하나씩 gzip·age로 암호화 | `wal/<클러스터 식별자>/` |

- 올리는 쪽은 VM의 instance principal이고, 정책은 객체 만들기만 준다. 서버는 백업을 읽거나 지울 수 없다(`deploy/backup.md`).
- 복호화할 age 개인키는 owner 기기에만 오프라인으로 있다. 서버가 통째로 뚫려도 백업 내용은 읽히지 않는다.
- **한계**
  - 시점 복구(WAL)는 기본으로 꺼져 있다(#141, 켜는 것은 2단계 전에 owner가 `server-setup.md` 6.2의 4로). 켜기 전에는 마지막 백업 뒤의 변경은 잃는다(최대 약 하루, 배포가 있었으면 그 뒤).
  - 켠 뒤에는 지난 7일쯤 안의 정한 시각으로 되돌릴 수 있다(`deploy/backup.md` '시점 복구'). 서버를 통째로 잃으면 아직 올리지 못한 WAL(정상이면 2분 안쪽)만 잃는다. 목표는 유실 5분, 복구 1시간(2026-12-06 owner 확정). 복구 1시간은 첫 복구 훈련에서 재서 확인한다.
  - 계정 안의 저장소와 맥 사본 하나뿐이다. OCI 계정을 잃으면 맥 사본(최대 35일 전)만 남는다.
  - 성공한 백업에는 알림이 없다. 26시간 넘게 성공이 없을 때만 알린다([monitoring.md](monitoring.md)).

## 2. 보관 (확인, `deploy/backup.md`)

| 규칙 | 값 |
|---|---|
| 수명 규칙 | `daily/` 7일, `weekly/` 33일 뒤 지운다. 가장 오래된 백업은 약 35일. 시점 복구를 켜면 `base/` 7일, `wal/` 8일(늦어도 10일 안에 지워진다) |
| 보존 규칙(retention) | 7일, 잠그지 않음. 서버 자격으로 7일 안의 백업을 지울 수 없다 |
| 버전 관리 | 켜지 않는다 |
| 할당량 | 걸어 두기를 권한다. 건 값은 미확인 |
| 맥 사본 | 훈련 때마다 바꾸고, 훈련을 걸러도 덤프 시각부터 35일이 지나면 지운다 |
| 서버 journal | 백업의 "올렸다:" 줄이 남는 곳. 35일을 남기는지는 미확인(`server-setup.md` 1.8) |

35일은 백업에 남은 지운 데이터의 상한이다(`docs/db/backup-restore.md` 7절). 3번의 "지금 상태" 덤프도 이 상한을 따른다.

## 3. 복원할 때 서버에서 할 일

전체 순서는 런북 0~11번이다. 아래는 서버 명령이 필요한 단계만이다.

### 런북 2번: 쓰기를 막는다

```
systemctl stop akkimpyo-backup.timer
akkimpyo-deploy --cancel                         # 대기 중인 배포가 있을 때만. 없으면 '대기 중인 배포가 없다'로 끝난다
flock --nonblock /var/lib/akkimpyo-deploy/lock true && echo '돌고 있는 배포가 없다'
systemctl is-active akkimpyo-backup.service      # inactive나 failed면 돌고 있지 않다
docker stop akkimpyo-server-1
```

- 배포 타이머는 없다(#52). `--cancel`, `flock`, `is-active` 줄은 `deploy/deploy.md` '운영'과 같은 형태다(확인). 백업은 작업 폴더의 `lock`으로 겹치지 않게 돈다(확인, `deploy/bin/backup`). `docker stop`으로 앱을 멈추는 것은 추정이다. 프록시는 그대로 두면 `/api` 요청이 502가 된다(추정).
- `akkimpyo-backup-check.timer`는 멈추지 않는다(런북 2번).
- 시점 복구를 켰으면 `systemctl stop akkimpyo-basebackup.timer`도 한다. `akkimpyo-wal-ship.timer`는 멈추지 않는다. 망가지기 직전까지의 WAL을 올려 두어야 그 시각으로 되돌릴 수 있다(추정).

### 런북 3번: 지금 상태를 남긴다 (추정)

평문이 서버 디스크에 놓이지 않게, 서버에서 암호화한 것을 owner 맥이 ssh로 받는다. 파일 이름에 지울 날짜(35일 뒤)를 넣는다.

```
# owner 맥에서
ssh <서버> "sudo docker exec akkimpyo-db-1 pg_dump -Fc -U postgres -d accountbook \
  | sudo /opt/akkimpyo/bin/age --encrypt --recipients-file /etc/akkimpyo/backup-recipients.txt" \
  > akkimpyo-now-<YYYYMMDD>-delete-by-<YYYYMMDD>.dump.age
```

- 사용자와 DB 이름(`postgres`, `accountbook`), age 경로, 공개키 파일은 `deploy/compose.yaml`과 `deploy/bin/backup-lib.sh`에서 가져왔다(확인). 명령 자체는 돌려 보지 않았다.
- DB가 뜨지 않아 `pg_dump`가 안 되면 볼륨을 통째로 암호화해 받는다. DB 컨테이너를 멈춘 상태에서 한다.

  ```
  ssh <서버> "sudo docker run --rm --network none --entrypoint tar \
      -v akkimpyo_db-data:/v:ro <DB 이미지> -C /v -cf - . \
    | sudo /opt/akkimpyo/bin/age --encrypt --recipients-file /etc/akkimpyo/backup-recipients.txt" \
    > akkimpyo-now-volume-<YYYYMMDD>-delete-by-<YYYYMMDD>.tar.age
  ```

  볼륨의 실제 이름(`akkimpyo_db-data`)은 `docker volume ls`로 본다(compose 기본 규칙에서 추정). `<DB 이미지>`는 `deploy/compose.yaml`의 db 이미지(digest 포함)를 그대로 쓴다.

### 런북 5번: 복원한 덤프를 넣는다 (추정)

복호화는 owner 맥에서 한다. 서버에 개인키를 두지 않는다.

```
age --decrypt --identity <개인키 파일> akkimpyo-<시각>KST.tar.age | tar -xf -
ssh <서버> "sudo docker exec -i akkimpyo-db-1 pg_restore --exit-on-error -U postgres -d accountbook_restore" < db.dump
```

`accountbook_restore`를 만드는 것, 이름을 바꿔 원래 DB를 보존하는 것, 점검(6번)과 `restore-step7.sql`(7번)은 런북을 따른다.

시점 복구를 켰으면 `db.dump`는 `scripts/pitr-restore --out`이 남긴 것(정한 시각의 DB)을 쓸 수 있다. 4절 3(서버가 뚫렸을 수 있을 때)에는 쓰지 않는다(`deploy/backup.md` '시점 복구'의 '되돌리기').

### 런북 8번: 삭제 기록을 다시 적용한다 (2단계부터)

점검(6번)과 `restore-step7.sql`(7번) 뒤, 서비스를 열기(아래 10번) 전에 한다. 앱 서버가 멈춰 있는 것을 눈으로 확인한 뒤, 서버와 같은 설정으로 서버 jar의 관리 명령을 돌린다. 환경 변수와 읽을 것은 런북 8을 따른다. 운영 데이터를 바꾸므로 owner 승인으로 한다.

```
java -jar app.jar replay-deletion-log --since=<값>
```

`--since`(시간대 포함, 예: `2026-12-01T02:00:00+09:00`)는 다음으로 정한다.

| 복원 방법 | `--since` |
|---|---|
| 덤프 복원 | 쓴 백업의 시작 시각 1시간 전(매니페스트의 백업 시작 시각) |
| 시점 복구(`pitr-restore`) | 목표 시각(`--target-time`) 1시간 전. `--latest`면 마지막으로 적용한 커밋 시각 1시간 전 |

1시간 앞에서 시작하는 이유: 삭제 기록 줄의 시각은 DB 커밋 전에 잡혀 경계 즈음의 삭제가 빠질 수 있다. 겹쳐 적용해도 결과가 같아 안전하다.
명령이 보여 주는 건너뛰는 줄을 읽고 `yes`를 입력한다. 결과의 `적용함 N, 건너뜀 M` 줄은 11번 보고에 적는다.

### 런북 10번: 서비스를 연다

순서를 지킨다(런북 10번, 확인). 백업을 먼저 한 번 돌리고, 백업 타이머를 켠다. 배포에는 다시 켤 타이머가 없다(#52). 지금 도는 버전을 보고, 다른 버전이 필요하면 그때 배포 명령을 실행한다.

```
systemctl start akkimpyo-backup.service          # 끝날 때까지 기다린다
cat /var/lib/akkimpyo-backup/last-success
systemctl start akkimpyo-backup.timer
akkimpyo-deploy                                  # 인자 없이: 지금 도는 digest와 최근 이력
```

시점 복구를 켰으면 기본 백업도 한 번 돌린 뒤 그 타이머를 켠다: `systemctl start akkimpyo-basebackup.service && systemctl start akkimpyo-basebackup.timer`.

`akkimpyo-backup.service`는 `Type=oneshot`이다(확인). 그래서 `systemctl start`는 백업이 끝날 때까지 돌아오지 않는다(추정).

## 4. 복원할 백업 고르기 (런북 4번)

런북 4번이 #54로 미룬 "무엇과 대조할지"를 정한다.

1. **서버를 믿을 수 있을 때**: 서버의 기록과 대조한다.
   - 마지막 성공: `/var/lib/akkimpyo-backup/last-success`(시각, 객체 이름, 덤프 크기).
   - 그 앞: `journalctl -u akkimpyo-backup.service | grep '올렸다:'`(줄의 모양 "올렸다: daily/<이름> (덤프 N바이트)"는 확인, 명령은 추정).
   - 배포 직전 백업은 "배포가 끝났다" 알림의 객체 이름과도 대조할 수 있다.
2. **기록이 남아 있지 않을 때**: 저장소가 기록한 올린 시각(`timeCreated`)으로 고른다. 객체 이름의 시각은 서버가 붙인 것이라 이름만으로 고르지 않는다.
3. **서버가 뚫렸을 수 있을 때**: 1의 두 기록도 믿지 않는다. `timeCreated`가 침해 시점보다 앞선 백업만 쓴다. 서버 자격으로 `timeCreated`를 바꿀 수 없다는 것은 문서로만 확인했다(실제 버킷 미확인, 런북 4번).

- `scripts/restore-drill`은 이름 순으로 마지막 백업을 고른다(확인). 실제 복원에서는 그 선택을 그대로 쓰지 않고 `--file`로 위에서 고른 파일을 준다(security 의견).
- `meta.txt`의 `manifest=failed`인 백업, 마이그레이션이 원인일 때의 앱 버전은 런북 4번을 따른다.

## 5. 복원 훈련 (확인, `deploy/backup.md` '복원 훈련')

- 주기: 월 1회, 그리고 조각(1A, 1B, 1C)이 끝날 때(`docs/db/backup-restore.md` 9절). 첫 훈련은 첫 배포 뒤, owner가 실제 지출을 넣기 **전에** 통과해야 한다.
- 어디서: owner 맥. FileVault가 켜져 있어야 한다. 운영에 배포된 커밋의 체크아웃에서 돌린다.
- 명령(자리 표시는 owner가 채운다):

  ```
  git checkout <운영에 배포된 커밋>
  OCI_NAMESPACE=<네임스페이스> OCI_BUCKET=<버킷> OCI_CONFIG_DIR=~/.oci-akkimpyo-drill \
    scripts/restore-drill --identity <개인키 파일> --keep-copy ~/akkimpyo-backup-copy
  ```

- 내려받는 계정은 버킷 읽기만 되는 전용 사용자 그룹 `akkimpyo-drill`의 사용자다(`deploy/backup.md`).
- 통과하면 출력된 줄을 `docs/db/backup-restore.md`의 훈련 기록에 넣는다.
- `--keep-copy`의 사본이 2절의 맥 사본이다. 앞 사본은 다음 훈련이 지운다.

## 6. 공개키 파일을 바꾸는 PR

- 레포의 `deploy/backup-recipients.txt`는 지금 자리만 있다(확인). 서버는 `/etc/akkimpyo/backup-recipients.txt`를 쓴다.
- 이 파일을 바꾸는 PR은 **owner가 자기 키의 지문과 대조한 뒤에만** 머지한다(#54 댓글). 다른 키가 들어가면 그 뒤의 백업을 owner가 열 수 없고, 키를 가진 사람이 열 수 있다.
- 키를 바꾸면 앞의 백업은 옛 개인키로만 열린다. 옛 개인키는 35일 동안 지우지 않는다(추정).
