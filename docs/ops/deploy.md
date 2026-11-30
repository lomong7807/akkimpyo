# 배포와 되돌리기

- 상태: 안(2026-11-30, devops). 표기(확인·추정·미확인·아직 없음)는 [README](README.md)를 따른다.
- 원본: [`deploy/deploy.md`](../../deploy/deploy.md)(서버 쪽 동작과 명령), 배포 PR 양식 [`.github/PULL_REQUEST_TEMPLATE/deploy.md`](../../.github/PULL_REQUEST_TEMPLATE/deploy.md). 이 문서는 흐름과 판단 기준을 적는다.
- 첫 배포는 아직 하지 않았다. 첫 배포는 [server-setup.md](server-setup.md) 7절을 따른다.

## 1. 한 줄 규칙

**배포는 `deploy/production.env`를 바꾸는 PR을 owner가 머지하는 것이다.** 서버가 main을 가져가 교체한다. 되돌리기도 같은 파일을 되돌리는 PR이다. 서버에서 손으로 이미지를 바꾸지 않는다. 손으로 바꾸면 main의 배포 파일, 서버의 `history`, 직전 백업이 서로 맞지 않게 된다(추정). compose 명령은 이미지 변수 없이는 멈추므로 상태는 `docker ps`로 본다(확인, `deploy/deploy.md` '운영').

## 2. 배포 PR 만들기

1. 배포할 이미지를 고른다. main에서 성공한 Image 실행의 서버·웹 digest를 쓴다(양식의 명령, 확인).

   ```
   gh run list --workflow image.yml --branch main --limit 20 --json databaseId,headSha,conclusion,url
   ```

2. `deploy/production.env`를 정확히 네 줄로 쓴다. 다른 줄이 있으면 서버가 받지 않는다(확인, `deploy/bin/deploy`).

   ```
   SERVER_IMAGE=ghcr.io/lomong7807/akkimpyo-server@sha256:<64자>
   WEB_IMAGE=ghcr.io/lomong7807/akkimpyo-web@sha256:<64자>
   ROLLBACK_SAFE=<yes|no>
   SW_DISABLE=<no|yes>
   ```

3. 마이그레이션이 들었는지 본다. 운영 커밋은 서버의 `history`나 배포 알림에서 본다.

   ```
   git diff --no-renames --name-status <운영 커밋> <대상 커밋> -- server/src/main/resources/db/migration
   ```

4. 양식으로 PR을 연다. 주소 끝에 `?expand=1&template=deploy.md`를 붙인다. 이 PR은 `deploy/production.env` 하나만 바꾼다.
5. CI의 배포 PR 검사(`.github/workflows/deploy-pr.yml`, `deploy/bin/deploy --check`)가 통과해야 한다.

### `ROLLBACK_SAFE`

| 값 | 언제 | 상태 확인이 실패하면 |
|---|---|---|
| `yes` | 앞 판 앱이 새 스키마에서도 돈다(마이그레이션이 없거나 더하기만 했다) | 앞 판 이미지로 스스로 되돌린다 |
| `no` | 앞 판 앱이 새 스키마에서 돌지 않는다, 또는 판단이 안 선다 | 되돌리지 않고 멈춘다. PR 본문의 "되돌리는 방법"을 따른다 |

첫 배포는 값과 상관없이 되돌리지 않는다(확인, `deploy/deploy.md` 알림 표).

## 3. 머지 뒤에 일어나는 일 (확인, `deploy/deploy.md`)

| 시각(머지 뒤) | 일 |
|---|---|
| 최대 약 5분 | `akkimpyo-deploy.timer`(5분마다)가 main을 가져와 바뀐 것을 본다. 텔레그램 "배포 파일이 바뀌었다. N분 뒤 교체한다" |
| 그 뒤 10분 | 기다린다(`WAIT_SECONDS=600`). **내가 머지한 배포가 아니면** 이때 막는다(5절) |
| 그 뒤 | env 파일 검사 → 이미지 받기 → 직전 백업 → 서버 교체 → 상태 확인(최대 약 2분) → 프록시 교체 |
| 끝 | 텔레그램 "배포가 끝났다"(직전 백업 객체 이름, 걸린 시간) 또는 실패 알림([monitoring.md](monitoring.md)) |

- 순서는 백업 → 마이그레이션 → 앱이다. 마이그레이션은 서버가 뜰 때 Flyway가 돌린다. 따로 도는 마이그레이션 단계는 아직 없다(확인, `docs/db/migration-standards.md`).
- 실패한 배포 파일은 `/var/lib/akkimpyo-deploy/failed`에 남아 다시 시도하지 않는다. 원인을 고친 뒤 owner가 그 파일을 지우면 다시 알리고 10분 뒤 교체한다.

## 4. 되돌리기

| 상황 | 할 일 |
|---|---|
| 스스로 되돌렸다는 알림 | 서버는 앞 판으로 돌지만 main의 배포 파일은 새 값이다. **배포 PR을 Revert하는 PR**을 머지해 둘을 맞춘다. 맞추지 않으면 `failed`를 지우는 순간 같은 배포를 다시 시도한다(추정) |
| 배포는 성공했지만 새 판에 문제가 있다 | 배포 PR을 Revert하는 PR을 머지한다. 같은 흐름(알림, 10분, 직전 백업)으로 앞 판이 된다. 이 판에 마이그레이션이 있었으면 앞 판 앱이 새 스키마에서 도는지 먼저 본다 |
| `ROLLBACK_SAFE=no`로 멈췄다 | 배포 PR 본문의 "되돌리는 방법"을 따른다. 데이터를 되돌려야 하면 [backup-restore.md](backup-restore.md) |

- **마이그레이션은 되돌리지 않는다.** Flyway undo와 clean은 쓰지 않고, repair는 owner 승인 때만 쓴다. 머지된 V 파일은 고치지 않는다(확인, `docs/db/migration-standards.md`). 예외는 복원 뒤 그 V가 어디에도 적용돼 있지 않을 때뿐이다(`docs/db/restore-runbook.md` 4절).
- 앞 판 이미지는 서버에 이름표 없는 이미지로 남는다. 서버에서 `docker image prune`을 돌리지 않는다.
- 되돌리면 회고를 쓴다([postmortem-template.md](postmortem-template.md)).

## 5. 내가 머지하지 않은 배포를 막는다

"배포 파일이 바뀌었다" 알림이 왔는데 owner가 머지한 것이 아니면, 10분 안에 둘 중 하나를 한다(확인, `deploy/deploy.md`).

- main의 배포 파일을 지금 도는 값으로 되돌리는 PR을 머지한다. 서버가 "대기 중이던 배포를 취소했다"를 보낸다.
- 서버에서 타이머를 멈춘다. 돌고 있는 배포가 끝났는지도 본다.

  ```
  systemctl stop akkimpyo-deploy.timer
  flock --nonblock /var/lib/akkimpyo-deploy/lock true && echo '돌고 있는 배포가 없다'
  ```

PR 번호가 없다거나 이미지의 커밋이 main에 없다는 줄이 알림에 있어도 같은 신호다.

## 6. 마이그레이션 규칙 (확인, `docs/db/migration-standards.md`)

- 더하는 것을 먼저 배포하고, 빼는 것은 다음 배포에서 한다(expand → contract). 그래야 앞 판 앱이 새 스키마에서 돌고 `ROLLBACK_SAFE=yes`를 쓸 수 있다.
- 머지된 V 파일은 고치지 않는다. 첫 배포 전의 예외는 첫 배포 뒤 끝난다.
- 마이그레이션이 든 배포가 끝난 **뒤에** 새 스키마에 맞춘 `integrity-checks.sql`을 서버에 설치한다(`deploy/deploy.md` '운영').

## 7. service worker 긴급 끄기

새 판이 열리지 않거나 옛 판이 계속 보이는데 앱을 되돌려도 풀리지 않을 때 쓴다(`server-setup.md` 9절).

1. `SW_DISABLE=yes`로만 바꾸는 배포 PR을 머지한다. 이미지 digest는 그대로 둔다.
2. 프록시가 `/sw.js` 요청에 `/sw-off.js`의 내용을 낸다(확인, `deploy/Caddyfile`). 기기에서 앱을 열면 그 판이 설치되어 이 출처의 캐시를 지우고, 등록을 풀고, 창을 새로 고친다. **IndexedDB(보내지 않은 입력, 읽기용 사본)는 지우지 않는다**(확인, `web/src/sw/turnOffApp.ts`). 아이폰 홈 화면 앱에서 실제로 그렇게 되는지는 미확인이다.
3. 고친 판을 배포한 뒤 `SW_DISABLE=no` 배포 PR을 낸다.

## 8. 배포 뒤 확인

첫 배포 뒤의 전체 목록은 [server-setup.md](server-setup.md) 8절이다. 배포 때마다 볼 것은 아래다.

- [ ] "배포가 끝났다" 알림이 왔고 직전 백업 객체 이름이 있다.
- [ ] `/sw.js` 응답이 `Cache-Control: no-cache`다(`deploy/Caddyfile`, 확인). 맥에서 `curl -sI https://<주소>/sw.js`(추정).
- [ ] 아이폰에서 앱이 새 판으로 열리고 로그인된다.
- [ ] 로그인 한 번의 처리 시간이 0.5초 이하다. 재는 방법은 [server-setup.md](server-setup.md) 8절이다. 운영 VM의 실제 값은 미확인이다.
- [ ] 운영 DB에 시연용 계정이 없다. 확인하는 명령은 아직 없음(#54). 시연용 데이터를 운영 DB에 넣는 경로가 있는지도 미확인이다.

## 9. 아직 없는 것

- 토큰이 든 주소(`/invite`, `/view`)를 access log에서 가리는 설정. `deploy/Caddyfile`에 자리 주석만 있다. 2단계·3단계 기능을 배포하기 **전에** 더한다(아직 없음, #52).
- ghcr.io의 옛 이미지 정리. 안만 있다(`deploy/deploy.md` 'ghcr.io의 옛 이미지').
