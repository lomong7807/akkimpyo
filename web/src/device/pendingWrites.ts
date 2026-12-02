import { resultOf, transact } from './deviceDb'
import {
  isSameRow,
  pendingChanged,
  pendingOfRow,
  type PendingBody,
  type PendingState,
  type PendingTransaction,
  type Rejection,
} from './pendingQueue'

/*
 * 보내지 않은 새 거래의 대기열(pendingQueue.ts)을 바꾸는 쓰기: 쌓기(#234 B), 보낸 결과(#235), 고쳐서 보내기(#237), 버리기(#236)와
 * 바꾸기 직전의 다시 읽기. 첫 화면 JS를 줄이려고 읽기와 나눴다(#692). 거래 입력, 한 줄 입력, 고치기, 보내기 조각이 함께 받는다.
 * 이 파일은 정적 import로만 부르고 import()로 부르지 않는다(architect #102). 정적 import면 부르는 조각을 실행하기 전에 이 파일을
 * 이미 받아 두므로 입력 폼이 보일 때 쌓는 코드도 기기에 있다. import()로 부르면 연결이 끊긴 그 순간에 받아야 해 쌓기가 실패한다.
 * 줄의 모양과 검사, 같은 줄 비교, 바뀜 알림은 pendingQueue.ts의 것만 쓴다.
 */

export interface NewPending {
  userId: string
  ledgerId: string
  body: PendingBody
  queuedAt: number
}

/** 대기로 쌓는다. 같은 거래 id면 한 줄로 덮어쓴다. 디스크에 닿은 뒤 끝난다. 저장소를 쓸 수 없으면 DeviceUnavailable을 던진다. */
export async function queueTransaction({ userId, ledgerId, body, queuedAt }: NewPending): Promise<void> {
  const row: PendingTransaction = { schema: 1, userId, id: body.id, ledgerId, queuedAt, state: { kind: 'waiting' }, body }
  await transact(['queue'], 'readwrite', (transaction) => void transaction.objectStore('queue').put(row), {
    durability: 'strict',
  })
  pendingChanged()
}

/** 그 사용자의 그 항목. 보내기 직전에 다시 읽는다(그사이 버렸거나 다른 탭이 바꿨을 수 있다). 없거나 모양이 틀리면 없다. */
export async function readPending(userId: string, id: string): Promise<PendingTransaction | undefined> {
  const row: unknown = await transact(['queue'], 'readonly', (transaction) =>
    resultOf(transaction.objectStore('queue').get([userId, id])),
  )
  const pending = pendingOfRow(row)
  return pending?.userId === userId ? pending : undefined
}

/** 보낸 결과. sent는 서버가 받았다(201, 200), rejected는 서버가 이유를 붙여 거부했다 */
export type Outcome = { kind: 'sent' } | ({ kind: 'rejected' } & Rejection)

/**
 * 보낸 결과로 그 항목을 지우거나(sent) 보낼 수 없음으로 바꾼다(rejected)(#235). 한 트랜잭션에서 다시 읽어, 보내기 직전에 본
 * 줄(`seen`)과 모든 칸이 같을 때만 바꾼다. 그사이 다른 탭이 고쳐 쌓았거나, 보낼 수 없음으로 바꿨거나, 버렸으면 그대로 두고
 * false다(#234 B 검토, architect #235 C).
 */
export async function settlePending(seen: PendingTransaction, outcome: Outcome): Promise<boolean> {
  const settled = await transact(
    ['queue'],
    'readwrite',
    async (transaction) => {
      const store = transaction.objectStore('queue')
      const row = pendingOfRow(await resultOf(store.get([seen.userId, seen.id])))
      if (!row || !isSameRow(row, seen)) return false
      if (outcome.kind === 'sent') store.delete([seen.userId, seen.id])
      else store.put({ ...row, state: outcome })
      return true
    },
    { durability: 'strict' },
  )
  if (settled) pendingChanged()
  return settled
}

/**
 * 고쳐서 보내기(F-108, #237): 보낼 수 없음인 줄을 고친 본문의 대기로 바꾼다. 한 트랜잭션에서 다시 읽어, 고치는 화면을 연 때 본
 * 줄(`seen`)과 모든 칸이 같을 때만 바꾼다. 그사이 버려졌거나 다른 탭이 먼저 고쳐 보냈으면 그대로 두고 false다.
 * 쌓은 시각은 그대로 둬 원래 순서 자리에서 보낸다. 거래 id가 바뀌면(current 없는 409, ADR 006 결정 3) 옛 줄을 지우고 새 id의 줄을
 * 같은 트랜잭션에서 넣는다(둘 다 있거나 둘 다 없는 때가 없게, architect #237). 탭 사이 잠금은 잡지 않는다. 보낼 수 없음 줄은
 * 어느 탭의 보내기도 건드리지 않고, 버리기·다른 탭의 고치기와 겹치는 것은 위 비교가 막는다(architect #237).
 * B-05의 "새 거래로 저장"(#280)은 새 id의 줄을 서버가 거부한 그 이유의 보낼 수 없음(`state`)으로 넣기도 한다.
 * 다른 장부로 바꿔 보내기(F-108, #623)는 `ledgerId`를 바꾸고 늘 새 id다. 그 장부로 보낸다.
 */
export async function refilePending(
  seen: PendingTransaction,
  body: PendingBody,
  state: PendingState = { kind: 'waiting' },
  ledgerId = seen.ledgerId,
): Promise<boolean> {
  const refiled = await transact(
    ['queue'],
    'readwrite',
    async (transaction) => {
      const store = transaction.objectStore('queue')
      const row = pendingOfRow(await resultOf(store.get([seen.userId, seen.id])))
      if (!row || !isSameRow(row, seen)) return false
      if (body.id !== seen.id) store.delete([seen.userId, seen.id])
      const next: PendingTransaction = { ...row, id: body.id, ledgerId, state, body }
      store.put(next)
      return true
    },
    { durability: 'strict' },
  )
  if (refiled) pendingChanged()
  return refiled
}

/** 그 항목을 지운다(버리기 #236). 보내기 결과로 지울 때는 settlePending을 쓴다. */
export async function removePending(userId: string, id: string): Promise<void> {
  await transact(['queue'], 'readwrite', (transaction) => void transaction.objectStore('queue').delete([userId, id]), {
    durability: 'strict',
  })
  pendingChanged()
}
