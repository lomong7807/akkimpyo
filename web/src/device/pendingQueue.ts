import { isUuid } from '../lib/isUuid'
import { announce, onDeviceChange } from './changes'
import { isInstantMs, isUserId, resultOf, transact } from './deviceDb'

/*
 * 보내지 않은 새 거래의 대기열(ADR 006 결정 6, #234 B). 연결이 없을 때 저장한 새 거래만 쌓는다(수정·삭제는 쌓지 않는다).
 * 보내기(#235)와 목록·버리기(#236)도 이 대기열을 쓴다. 지우는 때는 보내기 성공, 버리기, 확인을 받은 로그아웃뿐이다.
 * 이 파일은 줄의 모양과 검사, 읽기(B-04의 건수, 목록), 같은 줄 비교, 바뀜 알림이고 첫 화면 묶음에 든다(#355 기준 가).
 * 대기열을 바꾸는 쓰기(쌓기, 보낸 결과, 고치기, 버리기)는 pendingWrites.ts에 있고, 그것을 부르는 화면 조각과 함께 받는다
 * (#692, architect #102).
 */

const TYPES = ['EXPENSE', 'INCOME', 'TRANSFER'] as const

/** 보낼 요청 내용(거래 만들기의 본문, #14). 화면이 만들어 넣고, 읽을 때는 화면이 다시 확인한다. */
export interface PendingBody {
  id: string
  type: (typeof TYPES)[number]
  [field: string]: unknown
}

/** 서버가 거부한 까닭. 보낼 수 없음인 항목에 남긴다(#235가 채운다). */
export interface Rejection {
  status: number
  code: string
  fieldErrors: { field: string; code: string }[]
  /** 409 ID_CONFLICT의 current. 선택 화면(#239)이 쓴다 */
  current?: unknown
  /** 거부를 받은 시각(밀리초) */
  at: number
}

export type PendingState = { kind: 'waiting' } | ({ kind: 'rejected' } & Rejection)

export interface PendingTransaction {
  schema: 1
  /** 입력한 사용자 */
  userId: string
  /** 거래 id(기기가 만든 UUID v7). 본문의 id와 같다 */
  id: string
  ledgerId: string
  /** 쌓은 시각(밀리초) */
  queuedAt: number
  state: PendingState
  body: PendingBody
}

/** 그 사용자의 항목. 오래된 것부터이고 같은 시각이면 거래 id 순서다. 모양이 틀린 줄은 없는 것으로 본다. */
export async function pendingOf(userId: string): Promise<PendingTransaction[]> {
  const rows: unknown[] = await transact(['queue'], 'readonly', (transaction) =>
    resultOf(
      transaction
        .objectStore('queue')
        .index('byQueuedAt')
        .getAll(IDBKeyRange.bound([userId], [userId, []])),
    ),
  )
  return rows.flatMap((row) => {
    const pending = pendingOfRow(row)
    return pending && pending.userId === userId ? [pending] : []
  })
}

/** 그 사용자의 대기와 보낼 수 없음 건수(B-04, 로그아웃 확인 창) */
export async function countPending(userId: string): Promise<{ waiting: number; rejected: number }> {
  const rows = await pendingOf(userId)
  const rejected = rows.filter(({ state }) => state.kind === 'rejected').length
  return { waiting: rows.length - rejected, rejected }
}

/** 대기열이 바뀔 때마다 부른다(이 탭과 다른 탭, device/changes). 돌려받은 함수로 끊는다. */
export function onPendingChanged(listener: () => void): () => void {
  return onDeviceChange('queue', listener)
}

/** 이 탭에서 대기열을 바꿨다. 이 탭에 알리고 다른 탭에 보낸다. 내용은 싣지 않는다. 바꾼 쓰기(pendingWrites.ts)가 부른다 */
export function pendingChanged(): void {
  announce('queue')
}

/**
 * 읽은 두 줄이 같은지. 둘 다 pendingOfRow로 읽어 칸의 순서가 같다. 줄은 JSON으로 만든 값만 담는다. B-05의 비교해서 고르기(#280)가
 * 서버에 보내기 전에 판을 연 때 본 줄이 그대로인지 본다
 */
export function isSameRow(a: PendingTransaction, b: PendingTransaction): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/** 기기에서 읽은 줄. 모양이 틀리면 없다. 읽기와 쓰기(pendingWrites.ts)가 모두 이것으로 읽는다 */
export function pendingOfRow(value: unknown): PendingTransaction | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { schema, userId, id, ledgerId, queuedAt, state, body } = value as Partial<Record<keyof PendingTransaction, unknown>>
  if (schema !== 1 || !isUserId(userId) || !isUuid(id) || !isUuid(ledgerId) || !isInstantMs(queuedAt)) return undefined
  const parsedState = stateOf(state)
  if (!parsedState || !isBody(body, id)) return undefined
  return { schema, userId, id, ledgerId, queuedAt, state: parsedState, body }
}

function stateOf(value: unknown): PendingState | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const state = value as Record<string, unknown>
  if (state.kind === 'waiting') return { kind: 'waiting' }
  if (state.kind !== 'rejected' || !Number.isSafeInteger(state.status) || typeof state.code !== 'string') return undefined
  if (!Array.isArray(state.fieldErrors) || !isInstantMs(state.at)) return undefined
  return state as PendingState
}

function isBody(value: unknown, id: string): value is PendingBody {
  if (typeof value !== 'object' || value === null) return false
  const body = value as Record<string, unknown>
  return body.id === id && TYPES.some((type) => type === body.type)
}
