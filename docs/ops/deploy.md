# 배포와 되돌리기

- 상태: 안(2026-11-30, devops). 2026-12-01 owner 결정으로 배포 방식을 바꿨다(#52, #55). 표기(확인·추정·미확인·아직 없음)는 [README](README.md)를 따른다.
- 원본: [`deploy/deploy.md`](../../deploy/deploy.md)(서버 쪽 동작과 명령). 이 문서는 흐름과 판단 기준을 적는다.
- 첫 배포는 아직 하지 않았다. 첫 배포는 [server-setup.md](server-setup.md) 7절을 따른다.

## 1. 한 줄 규칙

**배포는 owner가 서버에서 버전을 골라 `sudo akkimpyo-deploy <버전>`을 실행하는 것이다.** main 머지는 이미지를 빌드해 ghcr.io에 올리기까지만 한다(확인, `.github/workflows/image.yml`). 서버에 배포 타이머가 없고 GitHub가 서버에 신호를 보내지 않는다(확인, `deploy/systemd/`, `deploy/tests/deploy-suite` '단위 파일'). 되돌리기도 같은 명령에 앞 버전을 준다.

```
머지(main) ──> Image 실행: 서버·웹 이미지 빌드, ghcr.io에 커밋 SHA 태그로 올림, 두 digest에 빌드 증명 ──> 끝(서버는 그대로)

owner가 서버에 SSH ──> sudo akkimpyo-deploy <SHA|digest>
   ├─ main 받기(읽기 전용 배포 키) → 커밋이 main에 있나, 두 이미지가 있나, 이미지 안의 커밋 표시가 같은가
   ├─ 빌드 증명 확인(cosign): main의 Image 워크플로가 그 커밋에서 만든 이미지인가. 아니면 알리고 멈춤
   ├─ digest, 마이그레이션, ROLLBACK_SAFE를 보여 줌 → owner가 yes
   ├─ 텔레그램 미리 알림(보내지 못하면 멈춤)
   └─ akkimpyo-deploy.service 시작 ──> 10분 기다림(--cancel로 취소 가능)
                                       ──> env 검사 → 이미지 받기 → 직전 백업 → 서버 교체 → 상태 확인 → 프록시 교체
                                       ──> 완료 알림 / 실패면 되돌림 또는 멈춤 알림
```

서버에서 compose로 손수 이미지를 바꾸지 않는다. 손으로 바꾸면 서버의 `history`, 직전 백업, 알림이 서로 맞지 않게 된다(추정). compose 명령은 이미지 변수 없이는 멈추므로 상태는 `sudo akkimpyo-deploy`나 `docker ps`로 본다(확인, `deploy/deploy.md` '운영').

### 왜 GitHub가 아니라 서버인가

봇들의 `gh`가 owner 계정으로 돈다. `workflow_dispatch`의 실행자 확인, environment의 required reviewers, 브랜치 ruleset, 배포 파일 PR 머지는 모두 봇이 owner로서 통과할 수 있다(확인, #55 본문 '왜'). 봇이 못 하는 것은 서버 접속뿐이다. 그래서 버전을 고르고 승인하는 일은 서버에서만 한다. 서버 접속 키는 GitHub에 두지 않는다.

- environment의 required reviewers는 무료 플랜에서 공개 레포에만 있다(확인, GitHub 문서 "Managing environments for deployment"). 이 레포는 공개라 쓸 수는 있지만, 승인자가 owner 계정이면 같은 계정의 봇도 승인할 수 있어 막지 못한다(추정, 2026-12-01 #55 논의). 그래서 쓰지 않는다.
- GitHub Pro는 쓰지 않는다(owner 결정 2026-12-01).

## 2. 배포할 버전 고르기

1. main에서 성공한 Image 실행을 고른다. 문서만 바뀐 커밋은 이미지를 만들지 않으므로 고를 수 없다(확인, `image.yml`의 `paths-ignore`).

   ```
   gh run list --workflow image.yml --branch main --status success --limit 20 --json headSha,displayTitle,url
   ```

   배포할 커밋의 `main-commit-from-pr` 검사가 통과했는지 Actions에서 먼저 본다(Security 워크플로의 그 커밋 push 실행, `gh run list --workflow security.yml --commit <커밋 SHA> --event push`). 빌드 증명은 main의 Image 워크플로가 만든 이미지인지만 보여 주고, 그 커밋이 PR을 거쳐 main에 들어왔는지는 이 검사가 본다(security, #477 댓글).

2. 그 실행의 요약(Summary)에서 서버·웹 digest를 적어 둔다. 서버의 명령이 보여 주는 digest와 견준다.
3. 마이그레이션이 들었는지 본다. 운영 커밋은 `sudo akkimpyo-deploy`나 완료 알림에서 본다. 명령도 같은 것을 보여 준다.

   ```
   git diff --no-renames --name-status <운영 커밋> <대상 커밋> -- server/src/main/resources/db/migration
   ```

4. 서버에서 실행한다. 커밋 SHA(앞 7자 이상)나 digest 하나를 준다.

   ```
   sudo akkimpyo-deploy <커밋 SHA>                         # 마이그레이션 변경이 없을 때
   sudo akkimpyo-deploy <커밋 SHA> --rollback-safe yes     # 마이그레이션이 있고 앞 판 앱이 새 스키마에서도 돌 때
   sudo akkimpyo-deploy <커밋 SHA> --rollback-safe no      # 마이그레이션이 있고 앞 판 앱이 새 스키마에서 돌지 않을 때
   ```

5. 보여 준 digest가 2번과 같고 커밋 제목과 PR 번호가 맞으면 `yes`를 입력한다. 다르면 다른 값을 입력해 멈춘다(배포하지 않는다).

### `ROLLBACK_SAFE`

| 값 | 언제 | 상태 확인이 실패하면 |
|---|---|---|
| `yes` | 앞 판 앱이 새 스키마에서도 돈다(마이그레이션이 없거나 더하기만 했다). 마이그레이션 변경이 없으면 생략해도 이 값이다 | 앞 판 이미지로 스스로 되돌린다 |
| `no` | 앞 판 앱이 새 스키마에서 돌지 않는다, 또는 판단이 안 선다 | 되돌리지 않고 멈춘다. 4절을 따른다 |

마이그레이션이 바뀌었거나 알 수 없으면 명령이 이 값을 꼭 달라고 하고 멈춘다(확인, `deploy/tests/deploy-suite`). 첫 배포는 값과 상관없이 되돌리지 않는다(확인).

## 3. 명령 뒤에 일어나는 일 (확인, `deploy/deploy.md`, `deploy/tests/deploy-suite`)

| 시각(yes 뒤) | 일 |
|---|---|
| 곧바로 | 텔레그램 "서버에서 배포 명령을 받았다. 10분 뒤(HH:MM) 교체한다". 보내지 못하면 배포하지 않고 명령이 멈춘다 |
| 그 뒤 10분 | `akkimpyo-deploy.service`가 기다린다(`WAIT_SECONDS=600`). **내가 실행한 것이 아니면** 이때 막는다(5절). SSH가 끊겨도 서비스는 이어 간다 |
| 그 뒤 | env 파일 검사 → 이미지 받기 → 직전 백업 → 서버 교체 → 상태 확인(최대 약 2분) → 프록시 교체 |
| 끝 | 텔레그램 "배포가 끝났다"(직전 백업 객체 이름, 걸린 시간) 또는 실패 알림([monitoring.md](monitoring.md)) |

- 순서는 백업 → 마이그레이션 → 앱이다. 마이그레이션은 서버가 뜰 때 Flyway가 돌린다. 따로 도는 마이그레이션 단계는 아직 없다(확인, `docs/db/migration-standards.md`).
- 실패한 배포는 다시 시도하지 않는다. 원인을 고친 뒤 owner가 같은 명령을 다시 실행한다(다시 알리고 10분 기다린다).
- 진행은 `journalctl -u akkimpyo-deploy -o cat -f`로 본다.

## 4. 되돌리기

되돌리기도 배포다. 같은 명령에 앞 버전을 준다. `sudo akkimpyo-deploy`(인자 없이)가 "앞 버전으로 되돌리기" 줄에 마지막으로 성공한 다른 서버 digest를 보여 준다(확인, `deploy/tests/deploy-suite`).

| 상황 | 할 일 |
|---|---|
| 스스로 되돌렸다는 알림 | 서버는 앞 판으로 돈다. 할 일은 원인 조사다. 레포에 맞출 배포 파일이 없다 |
| 배포는 성공했지만 새 판에 문제가 있다 | `sudo akkimpyo-deploy <앞 판 digest 또는 커밋>`. 같은 흐름(알림, 10분, 직전 백업)으로 앞 판이 된다. 이 판에 마이그레이션이 있었으면 앞 판 앱이 새 스키마에서 도는지 먼저 보고 `--rollback-safe`를 고른다 |
| `ROLLBACK_SAFE=no`로 멈췄다 | 앞 판 앱이 새 스키마에서 돌지 않는다는 뜻이다. 데이터를 되돌려야 하면 [backup-restore.md](backup-restore.md) |

- **마이그레이션은 되돌리지 않는다.** Flyway undo와 clean은 쓰지 않고, repair는 owner 승인 때만 쓴다. 머지된 V 파일은 고치지 않는다(확인, `docs/db/migration-standards.md`). 예외는 복원 뒤 그 V가 어디에도 적용돼 있지 않을 때뿐이다(`docs/db/restore-runbook.md` 4절).
- 앞 판 이미지는 서버에 남긴다(지금 판과 바로 앞 판). 서버에서 `docker image prune`을 돌리지 않는다. 지워졌어도 명령이 ghcr.io에서 다시 받는다.
- 되돌리면 회고를 쓴다([postmortem-template.md](postmortem-template.md)).

## 5. 내가 실행하지 않은 배포를 막는다

"서버에서 배포 명령을 받았다" 알림이 왔는데 owner가 실행한 것이 아니면, 10분 안에 서버에서 취소한다(확인, `deploy/tests/deploy-suite`).

```
sudo akkimpyo-deploy --cancel
sudo akkimpyo-deploy            # 대기 중인 배포: 없음
```

그 명령은 서버에 root로 들어온 사람만 실행할 수 있다. 내가 실행하지 않았다면 서버 접속 자격이 샌 것이다. [secrets.md](secrets.md) 3절 '서버 접속 키'로 키를 바꾼다.

## 6. 마이그레이션 규칙 (확인, `docs/db/migration-standards.md`)

- 더하는 것을 먼저 배포하고, 빼는 것은 다음 배포에서 한다(expand → contract). 그래야 앞 판 앱이 새 스키마에서 돌고 `ROLLBACK_SAFE=yes`를 쓸 수 있다.
- 머지된 V 파일은 고치지 않는다. 첫 배포 전의 예외는 첫 배포 뒤 끝난다.
- 마이그레이션이 든 배포가 끝난 **뒤에** 새 스키마에 맞춘 `integrity-checks.sql`을 서버에 설치한다(`deploy/deploy.md` '운영').

## 7. service worker 긴급 끄기

새 판이 열리지 않거나 옛 판이 계속 보이는데 앱을 되돌려도 풀리지 않을 때 쓴다(`server-setup.md` 9절).

1. 서버에서 지금 버전 그대로 `sudo akkimpyo-deploy <지금 서버 digest> --sw-disable yes`를 실행한다(지금 digest는 `sudo akkimpyo-deploy`가 보여 준다). 프록시만 다시 만든다.
2. 프록시가 `/sw.js` 요청에 `/sw-off.js`의 내용을 낸다(확인, `deploy/Caddyfile`). 기기에서 앱을 열면 그 판이 설치되어 이 출처의 캐시를 지우고, 등록을 풀고, 창을 새로 고친다. **IndexedDB(보내지 않은 입력, 읽기용 사본)는 지우지 않는다**(확인, `web/src/sw/turnOffApp.ts`). 아이폰 홈 화면 앱에서 실제로 그렇게 되는지는 미확인이다.
3. 고친 판을 `sudo akkimpyo-deploy <고친 판> --sw-disable no`로 배포한다. 생략하면 지금 값(`yes`)을 이어 쓴다.

## 8. 배포 뒤 확인

첫 배포 뒤의 전체 목록은 [server-setup.md](server-setup.md) 8절이다. 배포 때마다 볼 것은 아래다.

- [ ] "배포가 끝났다" 알림이 왔고 직전 백업 객체 이름이 있다.
- [ ] `/sw.js` 응답이 `Cache-Control: no-cache`다(`deploy/Caddyfile`, 확인). 맥에서 `curl -sI https://<주소>/sw.js`(추정).
- [ ] 아이폰에서 앱이 새 판으로 열리고 로그인된다.
- [ ] 로그인 한 번의 처리 시간이 0.5초 이하다. 재는 방법은 [server-setup.md](server-setup.md) 8절이다. 운영 VM의 실제 값은 미확인이다.
- [ ] 운영 DB에 시연용 계정이 없다. 확인하는 명령은 아직 없음(#54). 시연용 데이터를 운영 DB에 넣는 경로가 있는지도 미확인이다.

## 9. 아직 없는 것

- 토큰이 든 주소(`/invite`, `/view`)를 access log에서 가리는 설정. `deploy/Caddyfile`에 자리 주석만 있다. 2단계·3단계 기능을 배포하기 **전에** 그 기능의 작업에서 더한다(아직 없음, ADR 005 결정 6. 그 기능의 이슈는 아직 없다). 지금 main에는 경로에 토큰이 든 주소가 없다. 비밀번호 재설정 링크는 토큰을 `#` 뒤에 둬 서버와 접근 로그로 가지 않는다(확인, `PasswordResetService`의 `LINK_PATH`).
- ghcr.io의 옛 이미지 정리. 안만 있다(`deploy/deploy.md` 'ghcr.io의 옛 이미지').
