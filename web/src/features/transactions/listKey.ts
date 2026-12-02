/* 내역(D-01) 조각만 쓴다. 로그인 영역이 만드는 listMemory.ts와 나눠 첫 화면 JS에 들지 않게 한다(#692). */

/**
 * 내역 항목이 넘겨받는 표시(`handOffMonth`의 `listKey`). 항목의 상태에 적힌 것이 있으면 그것, 없으면 그 항목의 location.key다.
 * 내역은 넘겨받은 달로 바꿔 갈 때(replace) key가 바뀌므로 이 표시를 상태로 이어 간다. 그래야 앞으로 가기로 다시 연 달력이 옮긴
 * 달도 같은 내역에 넘긴다(#342). 내역에서 달을 옮기면 잇지 않으므로 넘겨받았던 달로 되돌리지 않는다.
 */
export function listKeyOf(location: { key: string; state: unknown }): string {
  const { state } = location
  if (typeof state === 'object' && state !== null) {
    const { listKey } = state as Record<string, unknown>
    if (typeof listKey === 'string' && listKey !== '') return listKey
  }
  return location.key
}
