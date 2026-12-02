import { announce } from './changes'
import { isInstantMs, isUserId, otherUsersRanges, resultOf, transact, userRange } from './deviceDb'

/*
 * 읽기용 사본(ADR 006 결정 1, P-902, #234). 서버에서 받을 때마다 통째로 바꾸고 받은 시각을 남긴다.
 * 바뀐 것만 받는 동기화는 하지 않는다. 사본은 암호화하지 않는다(ADR 006 결정 7).
 *
 * 사용자마다 메타 줄 하나에 마지막으로 확인한 로그인 시각(confirmedAt)을 둔다. 갱신이 401이면 로그인 기록은 지워져도 사본은
 * 남으므로, 사본을 지우는 "로그인이 풀린 채 30일"(confirmedAt부터)을 이 줄로 센다.
 * 이 저장소에는 사본이 아닌 줄(meta, gone, 보낸 시각 sent #235)도 있다. 사본을 여럿 읽는 곳은 copiesOf만 쓴다(architect #235 F).
 */

/**
 * 사본의 종류. 내 정보(me)와 장부 목록(ledgers, 구성원 수가 있다)은 사용자 단위라 장부 자리가 빈 글자다. transactions는 장부의 최근 한 달 내역(P-902, #238)이다.
 * 종류가 늘어도 지우는 길(로그아웃, 다른 사용자의 로그인, 30일, 장부를 볼 수 없게 됨)은 키 범위로 지우므로 그대로 닿는다.
 */
export type CopyKind = UserCopyKind | 'accounts' | 'categories' | 'transactions'

type UserCopyKind = 'me' | 'ledgers'

const COPY_KINDS: readonly CopyKind[] = ['me', 'ledgers', 'accounts', 'categories', 'transactions']

/** 사용자 단위 사본의 장부 자리 */
export const USER_SCOPE = ''

/** 마지막으로 확인한 로그인부터 이만큼 지나면 사본을 지운다(security #72 권고, #234 결정 댓글). */
export const KEEP_COPIES_MS = 30 * 24 * 60 * 60 * 1000

interface CopyRow {
  userId: string
  scope: string
  kind: CopyKind
  receivedAt: number
  data: unknown
}

interface MetaRow {
  userId: string
  scope: typeof USER_SCOPE
  kind: 'meta'
  confirmedAt: number
}

/**
 * 그 장부의 사본을 지운 때(장부를 볼 수 없게 됨). 그때보다 앞에 시작한 요청의 응답으로는 그 장부의 사본을 다시 만들지
 * 않는다. 지우기 전에 보내 늦게 도착한 계좌·카테고리 응답이 지운 사본을 되살리는 경쟁을 막는다(#251 worker가 찾음, security Q4).
 * 저장소에 두므로 다른 탭이 지운 것도 막는다. 로그아웃과 30일 지우기가 사용자의 다른 줄과 함께 지운다.
 */
interface GoneRow {
  userId: string
  scope: string
  kind: 'gone'
  goneAt: number
}

export interface Copy {
  data: unknown
  /** 서버에서 받은 시각(밀리초) */
  receivedAt: number
}

/** 사본 하나와 그 자리 */
export interface ScopedCopy extends Copy {
  /** 장부 id. 사용자 단위 사본(내 정보)은 빈 글자다 */
  scope: string
  kind: CopyKind
}

/**
 * 받은 사본으로 통째로 바꾼다. 장부 사본은 그 응답을 받은 요청을 보낸 때(`startedAt`)를 반드시 넘긴다. 그 장부를 지운 때와
 * 같거나 그보다 앞에 보낸 요청의 것이면 남기지 않는다(GoneRow). 넘기지 않는 호출이 생겨 경쟁이 조용히 되살아나지 않게
 * 타입으로 막는다(architect #255). 사용자 단위 사본(내 정보, 장부 목록)은 지운 때를 보지 않는다.
 */
export function saveCopy(
  userId: string,
  scope: typeof USER_SCOPE,
  kind: UserCopyKind,
  data: unknown,
  receivedAt: number,
): Promise<void>
export function saveCopy(
  userId: string,
  ledgerId: string,
  kind: Exclude<CopyKind, UserCopyKind>,
  data: unknown,
  receivedAt: number,
  startedAt: number,
): Promise<void>
export function saveCopy(
  userId: string,
  scope: string,
  kind: CopyKind,
  data: unknown,
  receivedAt: number,
  startedAt?: number,
): Promise<void> {
  const row: CopyRow = { userId, scope, kind, receivedAt, data }
  const saved = transact(['copies'], 'readwrite', async (transaction) => {
    const store = transaction.objectStore('copies')
    if (scope !== USER_SCOPE) {
      const gone = goneAtOf(await resultOf(store.get([userId, scope, 'gone'])))
      // 보낸 때를 모르면 막는 쪽이다
      if (gone !== undefined && (startedAt === undefined || startedAt <= gone)) return false
    }
    store.put(row)
    return true
  })
  // 사본을 새로 받은 때는 마지막으로 맞춘 시각이다(B-04 (2-3), #235)
  return saved.then((stored) => {
    if (stored) announce('synced')
  })
}

/** 그 사용자의 사본 전부(내 정보, 장부마다 계좌·카테고리·최근 한 달 내역). 사본이 아닌 줄과 모양이 틀린 줄은 뺀다. */
export async function copiesOf(userId: string): Promise<ScopedCopy[]> {
  const rows: unknown[] = await transact(['copies'], 'readonly', (transaction) =>
    resultOf(transaction.objectStore('copies').getAll(userRange(userId))),
  )
  return rows.flatMap((row) => {
    if (typeof row !== 'object' || row === null) return []
    const { userId: owner, scope, kind, receivedAt, data } = row as Partial<CopyRow>
    const copyKind = COPY_KINDS.find((each) => each === kind)
    if (owner !== userId || typeof scope !== 'string' || !copyKind || !isInstantMs(receivedAt)) return []
    return [{ scope, kind: copyKind, receivedAt, data }]
  })
}

/** 그 사용자의 사본. 없거나 줄의 주인이 다르면 없다. 저장소를 쓸 수 없으면 DeviceUnavailable을 던진다. */
export async function readCopy(userId: string, scope: string, kind: CopyKind): Promise<Copy | undefined> {
  const row: unknown = await transact(['copies'], 'readonly', (transaction) =>
    resultOf(transaction.objectStore('copies').get([userId, scope, kind])),
  )
  if (typeof row !== 'object' || row === null) return undefined
  const { userId: owner, scope: rowScope, kind: rowKind, receivedAt, data } = row as Partial<CopyRow>
  if (owner !== userId || rowScope !== scope || rowKind !== kind || !isInstantMs(receivedAt)) return undefined
  return { data, receivedAt }
}

/**
 * 로그인 기록을 쓰는 트랜잭션 안에서 부른다(loginRecord). 그 사용자가 아닌 모든 사용자의 사본을 지우고(다른 사용자가 로그인함)
 * 그 사용자의 메타 줄을 고친다.
 */
export function keepOnlyUserCopies(store: IDBObjectStore, userId: string, confirmedAt: number): void {
  otherUsersRanges(userId).forEach((range) => store.delete(range))
  const meta: MetaRow = { userId, scope: USER_SCOPE, kind: 'meta', confirmedAt }
  store.put(meta)
}

/**
 * 마지막으로 확인한 로그인부터 30일이 지난 사용자의 사본을 모두 지운다. 메타 줄이 없거나 읽을 수 없는 사용자의 사본도 지운다.
 * 앱을 열 때 한 번 부른다.
 */
export function sweepExpiredCopies(at: number): Promise<void> {
  return transact(['copies'], 'readwrite', async (transaction) => {
    const store = transaction.objectStore('copies')
    const rows: unknown[] = await resultOf(store.getAll())
    const confirmedAt = new Map<string, number | undefined>()
    for (const row of rows) {
      const { userId, kind, confirmedAt: confirmed } = (row ?? {}) as Partial<MetaRow> & { kind?: string }
      if (!isUserId(userId)) continue
      if (!confirmedAt.has(userId)) confirmedAt.set(userId, undefined)
      if (kind === 'meta' && isInstantMs(confirmed)) confirmedAt.set(userId, confirmed)
    }
    for (const [userId, confirmed] of confirmedAt) {
      if (confirmed === undefined || at - confirmed >= KEEP_COPIES_MS) store.delete(userRange(userId))
    }
  })
}

/**
 * 그 사용자의 그 장부 사본(계좌, 카테고리)을 지운다(security Q4). 장부 경로 목록 조회의 404, 장부 경로의 403 NO_LONGER_MEMBER.
 * 대기열은 지우지 않는다(보낼 때 "보낼 수 없음"이 된다). 개인정보를 지우는 일이라 첫 화면 묶음에 둔다. 따로 싣는 조각이면
 * 받기가 실패할 때 조용히 건너뛴다(architect 2026-11-26).
 */
export function forgetLedgerCopies(userId: string, ledgerId: string, at: number): Promise<void> {
  return transact(['copies'], 'readwrite', (transaction) => forgetLedger(transaction.objectStore('copies'), userId, ledgerId, at))
}

/** 내 정보의 장부 목록에 없는 장부의 사본을 지운다. 사용자 단위 사본(내 정보, 메타)은 남긴다. */
export function keepCopiesOfLedgers(userId: string, ledgerIds: readonly string[], at: number): Promise<void> {
  return transact(['copies'], 'readwrite', async (transaction) => {
    const store = transaction.objectStore('copies')
    const keys = await resultOf(store.getAllKeys(userRange(userId)))
    const gone = new Set<string>()
    for (const key of keys) {
      const [, scope, kind] = Array.isArray(key) ? key : []
      if (typeof scope !== 'string' || scope === USER_SCOPE || ledgerIds.includes(scope) || kind === 'gone') continue
      gone.add(scope)
    }
    for (const ledgerId of gone) forgetLedger(store, userId, ledgerId, at)
  })
}

/** 그 장부의 사본을 지우고 지운 때를 남긴다. */
function forgetLedger(store: IDBObjectStore, userId: string, ledgerId: string, at: number) {
  store.delete(IDBKeyRange.bound([userId, ledgerId], [userId, ledgerId, []]))
  const gone: GoneRow = { userId, scope: ledgerId, kind: 'gone', goneAt: at }
  store.put(gone)
}

function goneAtOf(value: unknown): number | undefined {
  const goneAt = (value as Partial<GoneRow> | null | undefined)?.goneAt
  return isInstantMs(goneAt) ? goneAt : undefined
}
