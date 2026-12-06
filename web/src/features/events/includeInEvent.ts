import { isConnectionLost } from '../connection/offlineAction'
import { staleVersionOf } from '../transactions/transactionWrites'
import { changeTransactionEvent, isEventTransaction, type EventTransaction } from './eventTransactions'

/*
 * 거래 넣기(F-408). 여러 건을 한 번에 넣는 경로가 없어 고른 거래마다 차례로 PUT .../event(직접 포함)를 부르고, 중간에 실패하면
 * 일부만 들어간 채로 남는다(계약 3절 만들지 않는 것). 연결이 끊기면 남은 것은 보내지 않는다.
 */

export interface IncludeResult {
  /** 넣은 거래 id */
  done: string[]
  /** 연결 끊김이나 서버 오류로 넣지 못한 거래 id */
  failed: string[]
  /** 넣지 못한 까닭에 연결 끊김이 있다 */
  lost: boolean
  /** 다른 기기에서 먼저 고친 거래(STALE_VERSION). 최신 거래가 없거나 휴지통이면 current가 없다 */
  stale: { id: string; current?: EventTransaction }[]
}

export async function includeAll(
  ledgerId: string,
  eventId: string,
  items: EventTransaction[],
  startedBy: string | undefined,
): Promise<IncludeResult> {
  const result: IncludeResult = { done: [], failed: [], lost: false, stale: [] }
  for (const item of items) {
    if (result.lost) {
      result.failed.push(item.id)
      continue
    }
    try {
      await changeTransactionEvent(ledgerId, item.id, item.version, { eventMode: 'INCLUDED', eventId }, startedBy)
      result.done.push(item.id)
    } catch (error) {
      const latest = staleVersionOf(error, item.id)
      if (latest) {
        const current = latest.current?.deletedAt === null && isEventTransaction(latest.current) ? latest.current : undefined
        // 응답만 잃은 요청을 다시 보냈으면 이미 이 이벤트에 들어가 있다. 넣은 것으로 센다(qa #630)
        if (current?.event?.id === eventId) result.done.push(item.id)
        else result.stale.push({ id: item.id, current })
      } else {
        result.failed.push(item.id)
        result.lost = isConnectionLost(error)
      }
    }
  }
  return result
}

/**
 * 결과 문구(designer #630 3부 7·8). 판을 닫을 때는 토스트, 열어 둘 때는 넣기 버튼 바로 위 한 곳에 원인을 넣어 쓴다. 하나도 못 넣었으면
 * 00-common 4.3 문구이고, 충돌한 것이 있으면 끝에 그 건수를 붙인다.
 */
export function resultTextOf({ done, failed, lost, stale }: IncludeResult): { toast: string } | { message: string } {
  const staleText = stale.length > 0 ? `${stale.length}건은 다른 기기에서 먼저 고쳐 넣지 못했어요.` : ''
  if (failed.length === 0 && done.length > 0) return { toast: staleText ? `${done.length}건을 넣었어요. ${staleText}` : `${done.length}건을 넣었어요` }
  if (failed.length === 0) return { message: staleText }
  const [cause, next] = lost ? ['연결이 끊겨', '연결되면 다시 시도해 주세요.'] : ['문제가 생겨', '잠시 후 다시 시도해 주세요.']
  const text = done.length > 0 ? `${done.length}건을 넣었어요. ${cause} ${failed.length}건은 넣지 못했어요. ${next}` : `${cause} 넣지 못했어요. ${next}`
  return { message: staleText ? `${text} ${staleText}` : text }
}
