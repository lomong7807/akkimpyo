# DB 백업과 복원 훈련

설계 기준은 [docs/db/backup-restore.md](../docs/db/backup-restore.md)(dba)다. 이 문서는 설치와 운영 방법이다.

매일 03:30(한국 시각)에 DB 전체를 `pg_dump -Fc`로 덤프하고, age 공개키로 암호화해 OCI Object Storage에 올린다.
배포 스크립트(#52)도 교체 직전에 같은 스크립트를 부른다.

**한계.** 시점 복구는 기본으로 꺼져 있다. 꺼져 있는 동안에는 마지막 백업 뒤의 입력, 최대 24시간치를 잃을 수 있다. 1단계에서 owner가 받아들인 위험이다.
시점 복구(#141)의 스크립트와 켜는 순서는 아래 [시점 복구](#시점-복구-141-기본은-꺼져-있다)에 있다. owner가 2단계 전에 켠다.

## 파일

| 파일 | 서버에서의 위치 | 역할 |
|---|---|---|
| `bin/backup` | `/opt/akkimpyo/bin/` | 덤프, 확인, 암호화, 올리기. 실패하면 알린다 |
| `bin/backup-check` | `/opt/akkimpyo/bin/` | 성공한 백업이 26시간 넘게 없거나, 메타데이터 차단 규칙이 없거나(같은 폴더의 `block-metadata --check`, #477), 보안 감사 기록 행 수나 DB 디스크 사용률이 한도를 넘으면(#598) 알린다. 못 보낸 알림을 다시 보낸다 |
| `bin/notify-telegram` | `/opt/akkimpyo/bin/` | 표준 입력의 글을 텔레그램으로 보낸다 |
| `bin/backup-lib.sh` | `/opt/akkimpyo/bin/` | 위 스크립트와 `scripts/restore-drill`이 같이 쓰는 함수 |
| `systemd/akkimpyo-backup*` | `/etc/systemd/system/` | 매일 03:30 백업, 매시간 점검 |
| `backup.env.example` | `/etc/akkimpyo/backup.env` | 설정. 비밀값은 없다 |
| `backup-recipients.txt` | `/etc/akkimpyo/backup-recipients.txt` | 암호화에 쓸 age 공개키. **지금은 자리만 있고 owner가 넣는다** |
| `docs/db/integrity-checks.sql` | `/opt/akkimpyo/share/` | 명세표 쿼리(dba) |
| `scripts/restore-drill` | 서버에 두지 않는다 | 복원 훈련. owner 맥에서 돌린다 |
| `bin/basebackup`, `bin/wal-ship` | `/opt/akkimpyo/bin/` | 시점 복구의 기본 백업과 WAL 올리기. 켤 때만 설치한다([시점 복구](#시점-복구-141-기본은-꺼져-있다)) |
| `systemd/akkimpyo-basebackup*`, `systemd/akkimpyo-wal-ship*` | `/etc/systemd/system/` | 매일 04:00 기본 백업, 1분마다 WAL 올리기. 켤 때만 설치한다 |
| `scripts/pitr-restore` | 서버에 두지 않는다 | 정한 시점으로 되돌린다. owner 맥에서 돌린다 |

서버의 파일은 모두 root 소유다. 레포의 내용으로 자동으로 바뀌지 않는다. 바꾸려면 owner가 다시 설치한다.

## 올라가는 것

`akkimpyo-<한국 시각>KST.tar.age` 하나와 그 sha256 파일이다. `daily/`에 올리고, 그 주(일요일 시작)의 첫 성공 백업은 `weekly/`에도 올린다.
평소에는 일요일 백업이고, 일요일 백업이 실패했으면 그 주의 다음 성공 백업이 대신한다.

| 안에 든 파일 | 내용 |
|---|---|
| `db.dump` | `pg_dump -Fc` 전체 DB |
| `globals.sql` | `pg_dumpall --globals-only`(역할) |
| `manifest.txt` | 명세표. 덤프와 같은 스냅샷에서 만든다 |
| `meta.txt` | 덤프 시각, DB 이름, PostgreSQL 버전, 덤프 크기 |
| `integrity-checks.sql` | 명세표를 만들 때 쓴 쿼리 |
| `SHA256SUMS` | 위 파일들의 sha256 |

`pg_restore --list`는 목차만 읽어 뒤가 잘린 덤프도 통과한다(확인함). 그래서 `pg_restore --file=/dev/null`로 전체를 한 번 더 읽는다.

## Object Storage 설정 (owner, 콘솔)

`<구획>`, `<버킷>` 같은 값은 owner가 정한다. 문장은 Oracle 문서를 옮긴 것이고 **콘솔에 넣어 보지는 않았다.** 넣은 뒤 아래 [권한 확인](#권한-확인)을 한다.

1. **구획과 버킷.** 백업 전용 구획에 버킷을 하나 만든다. Standard 등급, 비공개, **버전 관리는 켜지 않는다**(이유는 아래).
2. **동적 그룹** `akkimpyo-backup-vm`. 규칙은 이 VM 하나만 가리킨다.

   ```
   instance.id = '<VM의 OCID>'
   ```
3. **정책: 서버는 새 객체를 만들기만 한다.** 덮어쓰기, 읽기, 목록 보기, 삭제 권한을 주지 않는다.

   ```
   Allow dynamic-group akkimpyo-backup-vm to manage objects in compartment <구획> where all {target.bucket.name='<버킷>', target.object.name='daily/*', any {request.permission='OBJECT_CREATE'}}
   Allow dynamic-group akkimpyo-backup-vm to manage objects in compartment <구획> where all {target.bucket.name='<버킷>', target.object.name='weekly/*', any {request.permission='OBJECT_CREATE'}}
   ```

   IAM 정책은 더해진다. 이 VM이 속한 다른 동적 그룹이나 `any-user` 정책이 이 구획에 더 넓은 권한을 주고 있지 않은지 본다.
4. **정책: 수명 주기 규칙이 지울 수 있게 한다.** 루트 구획에 만든다.

   ```
   Allow service objectstorage-ap-chuncheon-1 to manage object-family in compartment <구획> where any {request.permission='BUCKET_INSPECT', request.permission='BUCKET_READ', request.permission='OBJECT_INSPECT', request.permission='OBJECT_UPDATE_TIER', request.permission='OBJECT_DELETE', request.permission='OBJECT_VERSION_DELETE'}
   ```
5. **수명 주기 규칙 두 개.** 대상 Objects, 동작 Delete.

   | 이름 | 접두어 필터(inclusion prefix) | 일수 |
   |---|---|---|
   | delete-daily | `daily/` | 7 |
   | delete-weekly | `weekly/` | 33 |
6. **보존 규칙(retention rule), 권장.** 기간 7일, **잠그지 않는다.** 올린 뒤 7일 동안은 owner의 실수나 잘못된 수명 주기 설정으로도 지워지거나 덮어써지지 않는다.
   7일 안에 지우려면 규칙부터 지워야 한다. 잠그면 누구도 풀 수 없으므로 잠그지 않는다.
7. **용량 한도(quota), 권장.** VM이 침해되면 공격자도 객체를 만들 수 있다. 구획에 한도를 두면 무료 한도를 넘겨 채우지 못한다. 예: 5GB.

   ```
   Set object-storage quota storage-bytes to 5000000000 in compartment <구획>
   ```

### 보관 일수의 근거

조건은 "매일 7개, 매주 4개, 가장 오래된 것이 35일"이다. 35일은 탈퇴한 사람의 데이터가 백업에 남는 최장 기간이라 넘으면 안 되는 값으로 본다.
수명 주기는 올린 시각을 다음 UTC 자정으로 올린 뒤 일수를 세고, 하루에 한 번 돈다. 그래서 실제로 지워지는 나이는 일수보다 최대 2일 길다(올림 1일 + 실행 간격 1일).

| 규칙 | 지워지는 나이(03:30 백업) | 남아 있는 개수 | 판단 |
|---|---|---|---|
| daily 6일 | 6.2~7.2일 | 6~8 | 7개에 못 미치는 때가 있다 |
| **daily 7일** | 7.2~8.2일 | 7~9 | 채택 |
| weekly 27일 | 27.2~28.2일 | 3~5 | 4개에 못 미치는 때가 있다 |
| weekly 28일 | 28.2~29.2일 | 4~5 | 된다. 여유가 없다 |
| **weekly 33일** | 33.2~34.2일, 아무 때나 올려도 최대 35일 | 4~5 | 채택. 35일을 넘지 않는 가장 큰 값 |
| weekly 35일 | 35.2~36.2일, 최대 37일 | 5~6 | 35일을 넘는다 |

개수는 백업이 매번 성공했을 때다. 배포 직전 백업은 `daily/`에 더해진다.
Oracle은 수명 주기 실행이 "best-effort"라 더 걸릴 수 있다고 적는다. 그래서 35일은 문서에 적힌 정상 동작 기준이다.

### 버전 관리를 켜지 않는 이유

- 보존 규칙과 같이 쓸 수 없다.
- 버전 관리를 켠 버킷에서는 수명 주기의 삭제가 이전 버전을 남긴다. 실제로 지우려면 "이전 버전 삭제" 규칙이 더 필요하고 그만큼 보관이 길어진다.
- 서버에는 덮어쓰기와 삭제 권한이 없어, 버전 관리가 서버로부터 더 막아 주는 것이 없다.

### 올리는 도구로 OCI CLI 컨테이너를 쓰는 이유

| 방법 | 판단 |
|---|---|
| **공식 OCI CLI 이미지, digest 고정** | 채택. 호스트에 설치하는 것이 없고, 객체 생성 권한만으로 올라간다(대역 서버로 요청을 확인). 이미지가 크다(arm64 받기 약 200MB) |
| OCI CLI를 호스트에 설치 | Python과 의존성을 호스트에 깔고 갱신해야 한다 |
| rclone | instance principal은 되지만 올린 뒤 HEAD를 보낸다(소스 확인). 읽기 권한이 필요하다 |
| 사전 인증 URL과 curl | 만들려면 덮어쓰기 권한까지 필요하고, URL이 서버에 오래 가는 비밀값이 된다 |

CLI를 `--force`로 부르는 것은 올리기 전 HEAD(읽기 권한이 필요)를 건너뛰려는 것이다. 덮어쓰기는 IAM이 막는다.
여러 조각 올리기는 덮어쓰기와 읽기 권한이 필요해 `--no-multipart`로 한 번에 올린다(최대 50GiB).

## 키 쌍 만들기 (owner, 맥)

```
brew install age
age-keygen -o akkimpyo-backup.key
```

- 화면에 나온 공개키(`age1...`)를 `deploy/backup-recipients.txt`에 넣는 PR을 올리고, 서버의 `/etc/akkimpyo/backup-recipients.txt`에 복사한다.
- 개인키 파일은 owner만 오프라인으로 가진다. 레포, 서버, CI에 두지 않는다.
- **개인키를 잃으면 백업을 아무도 풀 수 없다.** 서로 다른 곳에 두 벌 두거나, 키 쌍을 하나 더 만들어 공개키를 두 줄 넣는다.

## owner가 할 일: 서버 설치 전 조건

security 검토(PR #129)의 조건이다. 서버에 설치하기 전에 둘 다 끝낸다.

### 1. 다른 컨테이너가 이 VM의 자격을 얻지 못하게 막는다

instance principal 자격은 VM에서 메타데이터 주소(`http://169.254.169.254`)에 닿는 모든 프로세스가 얻을 수 있다.
같은 VM의 다른 컨테이너가 뚫리면 공개키로 암호화한 가짜 백업을 더 늦은 이름으로 올릴 수 있다. age는 누가 암호화했는지 증명하지 않는다.
그래서 Docker 브리지에서 메타데이터로 가는 요청을 `DOCKER-USER` 체인으로 막는다. 규칙 예시는 이렇다.

```
iptables -I DOCKER-USER -d 169.254.169.254/32 -p tcp --dport 80 -j REJECT
```

- **서버 방화벽을 바꾸는 일이라 owner가 한다.** 여기 있는 것은 예시다. 넣는 방법과 재부팅 뒤에도 남게 하는 방법은 #52가 정했다: [`bin/block-metadata`](bin/block-metadata)와 [`systemd/akkimpyo-block-metadata.service`](systemd/akkimpyo-block-metadata.service)(IPv6 주소 포함). 설치와 확인은 `docs/ops/server-setup.md` 3절.
- **TCP 80만 막는다.** OCI에서는 같은 주소가 [DNS 리졸버](https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/dns.htm)와 [NTP(UDP 123)](https://docs.oracle.com/en-us/iaas/Content/Compute/Tasks/configuringntpservice.htm)로도 쓰인다. 주소 전체를 막으면 컨테이너의 DNS가 끊길 수 있다.
- **owner의 다른 컨테이너가 메타데이터를 쓰는지 먼저 확인한다.** 쓰고 있으면 막는 순간 그 기능이 멈춘다. 동작이 없는 규칙을 먼저 넣어 며칠 세어 보면 된다. `pkts`가 늘면 쓰는 컨테이너가 있는 것이다.

  ```
  iptables -I DOCKER-USER -d 169.254.169.254/32 -p tcp --dport 80   # 세기만 한다
  iptables -L DOCKER-USER -v -n
  iptables -D DOCKER-USER -d 169.254.169.254/32 -p tcp --dport 80   # 다 세었으면 지운다
  ```
- **백업의 OCI CLI 컨테이너는 영향이 없다.** `--network host`라 `DOCKER-USER`를 지나지 않는다. 격리된 Docker 29.9.2와 대역 메타데이터 서버로 확인했다(2026-11-25).

  | | 규칙 없음 | TCP 80만 막음 | 주소 전체를 막음 |
  |---|---|---|---|
  | 브리지(기본, 사용자 정의)에서 메타데이터 | 됨 | **막힘** | 막힘 |
  | 브리지에서 DNS(53), NTP(123) | 됨 | **됨** | 끊김 |
  | `--network host`에서 메타데이터, DNS, NTP | 됨 | **됨** | 됨 |
  | 백업과 같은 옵션의 OCI CLI가 메타데이터에 닿는가 | - | **닿음** | - |

  실제 VM에서는 확인하지 않았다.
- 막은 뒤에는 서버에서 확인한다. `Connection refused`가 나와야 하고, 막기 전에는 `200`이 나온다.

  ```
  docker run --rm --entrypoint python3 "$(sed -n 's/^DEFAULT_OCI_CLI_IMAGE=//p' deploy/bin/backup-lib.sh)" -c \
    "import urllib.request as u; print(u.urlopen(u.Request('http://169.254.169.254/opc/v2/instance/', headers={'Authorization': 'Bearer Oracle'}), timeout=5).status)"
  ```
- Docker가 nftables 방화벽을 쓰면 `DOCKER-USER` 체인이 [없다](https://docs.docker.com/engine/network/firewall-nftables/). `docker info`의 `Firewall Backend`가 `iptables`인지 본다.
- VM의 프로세스와 `--network host`로 도는 다른 컨테이너는 막히지 않는다.

### 2. 복원 훈련에는 버킷 읽기만 되는 전용 사용자를 쓴다

훈련은 OCI 설정 폴더를 OCI CLI 컨테이너에 읽기 전용으로 넘긴다. owner의 `~/.oci`에 계정 관리자 키가 있으면 훈련에 필요한 것(버킷 하나 읽기)보다 훨씬 넓다.
그래서 전용 사용자와 API 키를 쓰기를 권한다. 계정을 만드는 일이라 owner가 정한다.

1. 콘솔에서 사용자와 그룹(예: `akkimpyo-drill`)을 만들고 그룹에 이 정책만 준다.

   ```
   Allow group akkimpyo-drill to read objects in compartment <구획> where target.bucket.name='<버킷>'
   ```

   [Common Policies](https://docs.oracle.com/en-us/iaas/Content/Identity/Concepts/commonpolicies.htm)의 "Let users download objects" 문장이다. 같은 예시의 `read buckets`는 버킷 목록을 보는 권한이라 뺐다. 콘솔에 넣어 보지는 않았다.
2. 그 사용자의 API 키를 만들어 `config`와 키를 따로 둔 폴더(예: `~/.oci-akkimpyo-drill`, 권한 700)에 둔다. `key_file`은 그 폴더 안의 절대 경로로 적는다.
3. 훈련할 때 `OCI_CONFIG_DIR`로 그 폴더를 준다. 그러면 그 폴더만 컨테이너에 넘어간다.

## 서버 설치 (owner가 따로 OK한 뒤)

위의 조건 둘을 끝낸 뒤에 한다.

레포를 받은 폴더에서 root로 실행한다.

```
install -d -m 755 /opt/akkimpyo/bin /opt/akkimpyo/share
install -d -m 700 /etc/akkimpyo

# age 1.3.2 (arm64)
curl -fsSLo /tmp/age.tar.gz https://github.com/FiloSottile/age/releases/download/v1.3.2/age-v1.3.2-linux-arm64.tar.gz
echo '6b8dc4333c53a5a57c9e5834e3a48f92605d7154014cd07269ff3327db5d37f4  /tmp/age.tar.gz' | sha256sum -c -
tar -xzf /tmp/age.tar.gz -C /opt/akkimpyo/bin --no-same-owner --strip-components=1 age/age
rm /tmp/age.tar.gz

install -m 755 deploy/bin/backup deploy/bin/backup-check deploy/bin/notify-telegram /opt/akkimpyo/bin/
install -m 644 deploy/bin/backup-lib.sh /opt/akkimpyo/bin/
install -m 644 docs/db/integrity-checks.sql /opt/akkimpyo/share/
install -m 644 deploy/systemd/akkimpyo-backup* /etc/systemd/system/
install -m 644 deploy/backup-recipients.txt /etc/akkimpyo/
install -m 600 deploy/backup.env.example /etc/akkimpyo/backup.env   # 값을 채운다
# 텔레그램 토큰 파일은 없을 때만 만든다. 이미 있으면 값이 지워지지 않게 그대로 둔다.
# 새로 만들었으면 TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID 두 줄을 넣는다(docs/ops/server-setup.md 4.4).
[ -e /etc/akkimpyo/telegram.env ] || install -m 600 /dev/null /etc/akkimpyo/telegram.env

systemctl daemon-reload
echo '알림 시험' | /opt/akkimpyo/bin/notify-telegram   # 텔레그램에 '알림 시험'이 와야 한다
```

호스트에 필요한 것은 docker, openssl, tzdata, util-linux(flock), curl이다. Ubuntu 서버에는 보통 있다.

평문은 메모리(`/run`, tmpfs)에만 잠깐 있다. 스왑이 켜져 있으면 스왑으로 나갈 수 있으므로 `swapon --show`로 확인한다.

### 첫 배포 뒤: 첫 백업과 타이머

첫 배포로 DB 컨테이너가 뜬 뒤에 한다. 그 전에 돌리면 "돌고 있는 DB 컨테이너가 하나가 아니다"로 실패하고 알린다.

```
systemctl start akkimpyo-backup.service      # 첫 백업. 올리기 이미지를 받느라 몇 분 걸릴 수 있다
journalctl -u akkimpyo-backup -o cat         # '올렸다: daily/akkimpyo-…KST.tar.age' 줄이 있다
systemctl enable --now akkimpyo-backup.timer akkimpyo-backup-check.timer
systemctl list-timers 'akkimpyo*'
```

### 권한 확인

정책을 넣은 뒤 서버에서 한 번 한다. 진짜 백업이 아니라 시험 객체(`daily/permission-check`)로 확인한다. 이 객체는 수명 주기 규칙이 지운다.

```
image=$(sed -n 's/^DEFAULT_OCI_CLI_IMAGE=//p' /opt/akkimpyo/bin/backup-lib.sh)
oci() { docker run --rm --network host --volume /etc/hostname:/upload:ro "$image" --auth instance_principal os object "$@" -ns <네임스페이스> -bn <버킷>; }

oci put --name daily/permission-check --file /upload --force --no-multipart   # 성공해야 한다
oci put --name daily/permission-check --file /upload --force --no-multipart   # 덮어쓰기. 거부돼야 한다
oci put --name other/permission-check --file /upload --force --no-multipart   # 다른 접두어. 거부돼야 한다
oci list                                                                      # 거부돼야 한다
oci get --name daily/permission-check --file -                                # 거부돼야 한다
oci delete --name daily/permission-check --force                              # 거부돼야 한다
```

VM이 침해되면 공격자는 백업 버킷에 객체를 **만들 수는** 있다(읽기, 덮어쓰기, 삭제는 못 한다).

## 알림

| 조건 | 보내는 것 |
|---|---|
| 백업 실패(어느 단계든) | `backup` |
| 덤프 크기가 직전보다 20% 넘게 줄었다(백업은 올라간다) | `backup` |
| 성공한 백업이 26시간 넘게 없다 | `backup-check`(매시간 점검, 같은 문제는 6시간마다) |
| 메타데이터 차단 규칙을 확인하지 못했다(규칙이 없다, 체인이 없다, `block-metadata`가 없다) | `backup-check`(매시간 점검, 같은 문제는 6시간마다. 규칙을 넣지는 않는다) |
| `security_audit_event`가 200000행을 넘었거나 DB 데이터가 있는 디스크의 사용률이 80%를 넘었다(재지 못한 경우도). 한도의 근거와 할 일은 [monitoring.md](../docs/ops/monitoring.md) 2절 | `backup-check`(매시간 점검, 같은 문제는 6시간마다. DB 컨테이너가 없으면 건너뛴다) |

토큰 파일이 root 소유, 권한 600이 아니면 보내지 않고 실패로 끝난다.
보내지 못한 알림은 `/var/lib/akkimpyo-backup/unsent-alerts`에 남고 `backup-check`가 다시 보낸다.
서버가 통째로 죽으면 두 알림 모두 나가지 않는다. 서버 밖의 감시가 따로 필요하다.

## 배포 스크립트에서 부르기

```
object=$(/opt/akkimpyo/bin/backup | tail -n 1) || 중단
```

- 종료 코드 0이면 성공이고 표준 출력 마지막 줄이 올린 객체 이름이다. 파이프로 받을 때는 `set -o pipefail`이 필요하다.
- 다른 백업이 돌고 있으면 최대 10분 기다렸다가 새로 백업한다.
- 새 스키마에 맞춘 `integrity-checks.sql`은 마이그레이션이 끝난 **뒤에** 설치한다. 먼저 설치하면 직전 백업의 명세표가 실패해 배포가 막힌다.
  명세표 쿼리가 스키마와 맞지 않으면 덤프는 올리고 실패로 끝낸다.

## 복원 훈련 (owner, 맥)

매월 한 번, 그리고 조각이 끝날 때. Docker, age, JDK 21이 필요하다.

- **운영에 배포된 버전의 체크아웃에서 돌린다.** 점검 쿼리와 서버는 체크아웃의 것을 쓴다. 레포가 운영보다 앞서 있으면(머지됐지만 배포 전인 마이그레이션) 점검이 쿼리 오류로 실패할 수 있다.
- **FileVault가 켜진 owner 맥을 전제로 한다.** 복호화한 덤프가 맥 디스크(`$TMPDIR`)에 잠깐 놓인다. 끝나면 지우지만 덮어써 지우는 것은 아니다. 꺼져 있으면 스크립트가 경고하고 계속한다.

```
git checkout <운영에 배포된 커밋>
OCI_NAMESPACE=<네임스페이스> OCI_BUCKET=<버킷> OCI_CONFIG_DIR=~/.oci-akkimpyo-drill \
  scripts/restore-drill --identity <개인키 파일> --keep-copy ~/akkimpyo-backup-copy
```

- `OCI_CONFIG_DIR`의 계정으로 내려받는다. 정하지 않으면 `~/.oci`를 쓴다([전용 사용자를 권한다](#2-복원-훈련에는-버킷-읽기만-되는-전용-사용자를-쓴다)). 콘솔에서 받은 파일로 하려면 `--file <파일>.tar.age`를 준다(`.sha256`도 같은 폴더에 둔다).
- 통과하면 0으로 끝나고, `docs/db/backup-restore.md`의 훈련 기록에 넣을 줄을 출력한다.
- 명세표와 점검을 통과하면 체크아웃의 `docs/db/restore-step7.sql`(실제 복원의 7번, refresh token을 지우고 모든 거래의 `version`을 올린다)을 복원 DB에 돌린다. 돌린 뒤 명세표가 백업 때와 같고 `version`이 바뀐 거래 수가 거래 수와 같아야 통과다. 서버는 그다음에 붙인다.
- 백업 안의 `integrity-checks.sql`(서버에 설치된 것)이 체크아웃의 파일과 다르면 결과에 "쿼리 파일: 다름"이 나온다. 실패는 아니다. 체크아웃이 배포된 버전이 맞으면 서버의 파일을 다시 설치한다.
- `--keep-copy`는 암호화된 파일 하나만 남긴다. 이 사본도 덤프 시각부터 35일 안에 지워야 한다. 다음 훈련이 옛 사본을 지운다. 훈련을 거르면 직접 지운다.
- 실제 복구 절차는 [docs/db/backup-restore.md](../docs/db/backup-restore.md) 10절이다. 파일을 푸는 명령은 이렇다.

  ```
  age --decrypt --identity <개인키 파일> akkimpyo-....tar.age | tar -xf -
  ```

## 시점 복구 (#141, 기본은 꺼져 있다)

설계 기준은 [docs/db/backup-restore.md](../docs/db/backup-restore.md) 2절이다. 켜는 순서는 [docs/ops/server-setup.md](../docs/ops/server-setup.md) 6.2에 있다.
**켜기 전에는 아무것도 바뀌지 않는다.** `PG_ARCHIVE_MODE`가 비어 있으면 PostgreSQL은 WAL을 보관하지 않고, 아래 스크립트와 타이머는 설치하지 않는다.
1단계 배포(`deploy/bin/deploy`)는 이 값 없이 그대로 돈다.

### 어떻게 도는가

1. PostgreSQL이 다 쓴 WAL 파일(16MB)을 `archive_command`로 DB 컨테이너의 `wal-spool` 볼륨(`/var/lib/postgresql/wal-spool`)에 복사한다.
   `archive_timeout=60`이라 쓰기가 있으면 1분 안에 파일이 닫힌다. 볼륨은 컨테이너 밖으로 나가지 않는다.
2. `wal-ship`(1분마다)이 볼륨의 파일을 이름 순서로 꺼내 압축하고 age 공개키로 암호화해 `wal/<시스템 식별자>/<WAL 이름>.gz.age`로 올리고, 올린 것은 볼륨에서 지운다.
   평문은 `docker exec`에서 age까지 파이프로만 지난다. 하나를 못 올리면 거기서 멈추고 다음 실행이 그 파일부터 다시 한다.
3. `basebackup`(매일 04:00)이 `pg_basebackup`으로 클러스터 전체를 받아 같은 방식으로 `base/akkimpyo-base-<한국 시각>KST.tar.gz.age`와 sha256을 올린다.
   백업 동안의 WAL이 같이 들어 있어(`--wal-method=fetch`) wal/ 없이도 그 백업이 끝난 시점으로는 돌아갈 수 있다.
4. 되돌릴 때는 owner 맥에서 `scripts/pitr-restore`가 기본 백업 하나와 그 뒤의 WAL을 받아 빈 PostgreSQL 17에서 정한 시각까지 적용한다.

시스템 식별자는 `initdb` 때 정해지는 클러스터 번호다(`SELECT system_identifier FROM pg_control_system()`).
실제 복원(덤프를 새 클러스터에 넣는다) 뒤에는 WAL 이름이 처음부터 다시 시작하는데, 접두어가 달라 옛 WAL과 이름이 겹치지 않는다.
기본 백업에서 되돌린 클러스터는 같은 식별자에 새 타임라인이라 역시 겹치지 않는다.

### 고른 도구

| 방법 | 판단 |
|---|---|
| **PostgreSQL 기본 기능(archive_command, pg_basebackup) + 지금 백업의 age·OCI CLI 올리기** | 채택. 올리기 권한(OBJECT_CREATE), 암호화, 알림, 시험 방식을 매일 백업과 같이 쓴다. 새로 설치하는 것이 없다 |
| pgBackRest | 보관 곳의 정보 파일을 읽고 만료된 백업을 스스로 지운다. 서버에 읽기·삭제 권한이 든다. 암호화가 저장소 비밀번호(대칭키)라 서버가 그 값을 가진다. OCI에는 S3 호환 API로 붙어 고객 비밀 키(오래 가는 비밀값)를 서버에 둔다 |
| WAL-G | OCI에는 S3 호환 API로 붙어 고객 비밀 키를 서버에 둔다. instance principal을 쓰지 못한다 |

### Object Storage 설정 (켤 때 더한다)

1. **정책.** [Object Storage 설정](#object-storage-설정-owner-콘솔) 3번에 두 줄을 더한다. 마찬가지로 만들기만 된다.

   ```
   Allow dynamic-group akkimpyo-backup-vm to manage objects in compartment <구획> where all {target.bucket.name='<버킷>', target.object.name='base/*', any {request.permission='OBJECT_CREATE'}}
   Allow dynamic-group akkimpyo-backup-vm to manage objects in compartment <구획> where all {target.bucket.name='<버킷>', target.object.name='wal/*', any {request.permission='OBJECT_CREATE'}}
   ```
2. **수명 주기 규칙 두 개를 더한다.** 대상 Objects, 동작 Delete.

   | 이름 | 접두어 필터(inclusion prefix) | 일수 |
   |---|---|---|
   | delete-base | `base/` | 7 |
   | delete-wal | `wal/` | 8 |
3. **용량 한도.** 아래 [용량](#용량)을 보고 정한다.
4. 복원에 쓰는 읽기 전용 사용자(`read objects`)는 목록과 읽기가 되므로 그대로 쓴다.

### 보관 일수의 근거

"탈퇴 뒤 백업 35일"(ADR 008 결정 4)을 넘지 않고, 남아 있는 가장 오래된 기본 백업에서 지금까지 되돌릴 수 있어야 한다.
수명 주기는 올린 시각을 다음 UTC 자정으로 올린 뒤 일수를 센다(위 [보관 일수의 근거](#보관-일수의-근거)).

| 규칙 | 지워지는 나이 | 판단 |
|---|---|---|
| base 7일 | 04:00 KST(19:00 UTC) 백업이라 7.2~8.2일. 남는 개수 7~9 | 매일 백업과 같은 기간 |
| wal 8일 | 아무 때나 올리므로 8~10일 | 같은 때 올린 base보다 꼭 하루 늦게 지워진다. 남아 있는 가장 오래된 base의 WAL이 모두 남는다 |

둘 다 35일보다 훨씬 짧다. 되돌릴 수 있는 기간은 약 7일이다. 일주일보다 오래된 시점은 `weekly/`(덤프)로만 돌아갈 수 있다.

### 용량

기본 백업은 클러스터 전체를 압축한 것이 7~9개다. WAL은 쓰기가 있는 1분마다 16MB 파일이 하나 닫힌다. 남은 자리가 0으로 채워져 압축하면 작다.
시험에서 몇 줄만 쓰고 일찍 닫은 파일 하나가 압축·암호화 뒤 약 17KB였다(`deploy/tests/run`, 2026-12-02). 매분 쓰기가 있어도 하루 약 25MB, 10일 약 250MB다.
쓴 양이 많으면 그만큼 커진다. 아무 쓰기가 없는 동안에는 파일이 닫히지 않는다. 지금 데이터 크기에서는 5GB 한도 안이라고 보지만 운영에서 재 보지 않았다.
켠 뒤 일주일 동안 콘솔에서 버킷 크기를 본다.

### 알림

| 조건 | 보내는 것 |
|---|---|
| 기본 백업 실패(WAL 보관이 꺼져 있을 때도) | `basebackup` |
| WAL을 올리지 못했다, PostgreSQL이 볼륨에 복사하지 못한다, 보관이 꺼졌다 | `wal-ship`(1분마다 점검, 같은 문제는 6시간마다, 문제가 바뀌면 바로). 풀리면 "다시 돈다"를 보낸다 |
| 성공한 기본 백업이 26시간 넘게 없다, 올리지 못한 WAL이 10분 넘게 볼륨에 남아 있다(`wal-ship` 타이머가 멈췄을 때도) | `backup-check`(첫 기본 백업이 성공한 뒤부터) |

### 이미 있는 이름이라 올리지 못할 때

서버가 갑자기 꺼지면 PostgreSQL이 이미 올린 WAL을 다시 보관할 수 있다. 서버에는 덮어쓰기 권한이 없어 `wal-ship`이 그 파일에서 멈추고 알린다.
owner가 맥에서 읽기 전용 사용자로 객체를 받아 풀고, 서버 볼륨의 파일과 sha256이 같으면 서버의 파일을 지운다. 그러면 다음 실행이 이어서 올린다.

```
# 맥
oci os object get -ns <네임스페이스> -bn <버킷> --name wal/<식별자>/<WAL 이름>.gz.age --file - | age --decrypt --identity <개인키 파일> | gunzip -c | shasum -a 256
# 서버
docker exec <DB 컨테이너> sha256sum /var/lib/postgresql/wal-spool/<WAL 이름>
docker exec <DB 컨테이너> rm /var/lib/postgresql/wal-spool/<WAL 이름>   # 같을 때만
```

다르면 지우지 않고 멈춘다. 같은 식별자와 타임라인에서 다른 내용이 나온 것이라 원인을 먼저 찾는다. 서버가 뚫려 누가 먼저 그 이름으로 올렸을 수도 있다.

### 되돌리기 (owner, 맥)

Docker와 age가 필요하다. 운영 DB와 서버에는 접속하지 않는다. 복원 훈련과 같은 읽기 전용 사용자로 받는다.

```
OCI_NAMESPACE=<네임스페이스> OCI_BUCKET=<버킷> OCI_CONFIG_DIR=~/.oci-akkimpyo-drill \
  scripts/pitr-restore --identity <개인키 파일> --target-time '2026-12-01 21:30:00' --out ~/akkimpyo-pitr
```

- `--target-time`은 한국 시각이다. 그 시각까지 커밋된 것을 남긴다. 서버를 잃었으면 `--latest`로 받은 WAL의 끝까지 되돌린다.
- 그 시각보다 앞선 가장 새 기본 백업을 고르고(`--base`로 정할 수 있다) sha256과 `pg_verifybackup`으로 확인한 뒤 WAL을 적용한다.
  점검 쿼리(`docs/db/integrity-checks.sql`)가 모두 0건이어야 통과다.
- `--out`에 되돌린 DB의 `db.dump`, `globals.sql`, 명세표를 남긴다. 평문이다. 이것을 [실제 복원](../docs/ops/backup-restore.md) 3절 5번의 덤프 대신 넣고, 넣은 뒤 지운다.
- 결과에 마지막으로 적용한 커밋 시각과 받은 WAL의 범위가 나온다. `--latest`는 중간에 빠진 WAL이 있으면 거기서 멈추므로 이 시각이 기대와 맞는지 본다.
- **서비스를 열기 전에 삭제 기록을 다시 적용한다.** 되돌린 DB에는 목표 시각 뒤에 한 거래 완전 삭제와 탈퇴 영구 삭제가 되살아나 있다. 되돌린 DB를 넣고 점검한 뒤, 서비스를 열기 전에 서버 jar의 관리 명령 `replay-deletion-log`(#140)를 돌린다. 서버와 같은 설정(삭제 기록 환경 변수, 복원한 DB를 가리키는 `DB_*`)으로, 앱 서버를 멈춘 채 서버 VM에서 `java -jar app.jar replay-deletion-log --since=<값>`처럼 돌리고 `yes`를 입력해 적용한다. 환경 변수, 읽을 것, 건너뜀 사유는 [복원 런북 8](../docs/db/restore-runbook.md)을 따른다.
  - `--since`는 **목표 시각(`--target-time`)에서 1시간을 뺀 값**이다(시간대 포함, 예: 목표가 `2026-12-01 21:30:00`이면 `--since=2026-12-01T20:30:00+09:00`). `--latest`면 마지막으로 적용한 커밋 시각에서 1시간을 뺀다.
  - 1시간 앞에서 시작하는 이유: 삭제 기록 줄의 시각은 DB 커밋 전에 잡혀 경계 즈음의 삭제가 빠질 수 있다. 겹쳐 적용해도 결과가 같아 안전하다.
- 그 시각 뒤에 커밋이 하나도 없으면(WAL의 끝보다 뒤) 실패한다. 그때는 `--latest`를 쓴다.
- **서버가 뚫렸을 수 있으면 시점 복구를 쓰지 않는다.** 서버 자격으로 `base/`와 `wal/`에 새 객체를 만들 수 있으므로, 침해 뒤에 올라간 기본 백업과 WAL은 공격자가 만든 것일 수 있다. `pitr-restore`는 올린 시각(`timeCreated`)으로 거르지 않고, 정한 시각에 멈추려고 그 뒤의 WAL 파일도 읽는다. 그때는 [실제 복원](../docs/ops/backup-restore.md) 4절 3처럼 덤프로 돌아간다.

### 한계

- **유실.** 서버를 통째로 잃으면 아직 올리지 못한 WAL만큼(정상이면 2분 안쪽) 잃는다. 볼륨과 PostgreSQL의 `pg_wal`이 같은 디스크에 있다.
- **복구 시간.** 기본 백업 하나와 하루치 WAL 적용 시간이다. 지금 데이터 크기로 재 본 값은 시험(`deploy/tests/run`)의 "걸린 시간"이다. 운영 크기로는 훈련에서 잰다.
- 목표는 유실 5분, 복구 1시간(2026-12-06 owner 확정). 복구 1시간은 첫 복구 훈련에서 재서 확인한다.

## 시험

```
deploy/tests/run
```

Docker와 서버 빌드용 JDK만 있으면 된다. 자기가 띄운 컨테이너와 볼륨만 지운다. CI에서는 관련 파일이 바뀐 PR에서만 돈다(`.github/workflows/backup-test.yml`).
