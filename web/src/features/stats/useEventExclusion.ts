import { useState } from 'react'
import { useEvents } from '../events/useEvents'
import { useStatsMemory } from './statsMemory'

/**
 * 통계의 "이벤트 지출 제외"(F-305, P-409, #631). E 공통: E-01, E-02, E-05에 두고 켠 상태가 세 화면 사이에서 이어지며 앱을 닫으면
 * 꺼진다. 그래서 켠 상태는 통계 기억(StatsMemory, 메모리에만 있다)에 둔다. 장부를 바꿔도 보기 선택은 둔다(0.11).
 *
 * 스위치는 장부에 이벤트가 하나 이상 있을 때만 보인다. 이벤트 목록을 아직 모르면(받는 중, 받지 못함) 켠 상태는 켠 대로 보이고
 * 보내며, 꺼진 스위치는 숨긴다. 이벤트가 없다고 알면 스위치를 숨기고 보내지 않는다(뺄 것이 없다). 기억한 값은 그대로 둔다.
 */
export function useEventExclusion() {
  const memory = useStatsMemory()
  const [remembered, setRemembered] = useState(() => memory.excludeEvents())
  const { data: events } = useEvents()
  const noEvents = events?.length === 0
  /** 지금 보내고 보이는 값 */
  const on = remembered && !noEvents
  return {
    /** 스위치를 보일지 */
    shown: on || (events !== undefined && !noEvents),
    on,
    change(next: boolean) {
      memory.rememberExcludeEvents(next)
      setRemembered(next)
    },
  }
}
