import { useState } from 'react'
import { useLocation, useNavigationType } from 'react-router'
import type { NavigationItem } from './navigation'

/** 방문 기록의 항목(location.key)마다 사이드바가 고른 것으로 보인 항목 */
interface ItemTrail {
  key?: string
  item?: NavigationItem
  itemByKey: ReadonlyMap<string, NavigationItem | undefined>
}

/**
 * 넓은 화면 사이드바가 고른 것으로 보일 항목. 보통은 화면이 속한 항목이다.
 * 연 화면을 따르는 화면(전체 화면의 거래 입력·수정)은 그 화면을 연 화면의 항목이고, 연 화면을 모르면(주소로 바로 열거나
 * 새로고침) 화면이 속한 항목이다(designer #415). 뒤로·앞으로 다시 온 기록은 그때 보인 항목이다.
 */
export function useSidebarItem(screenItem?: NavigationItem, followsOpener = false): NavigationItem | undefined {
  const { key } = useLocation()
  const navigationType = useNavigationType()
  const [trail, setTrail] = useState<ItemTrail>({ itemByKey: new Map() })

  if (trail.key === key) return trail.item

  function enteredItem() {
    if (!followsOpener) return screenItem
    if (navigationType === 'POP') return trail.itemByKey.has(key) ? trail.itemByKey.get(key) : screenItem
    return trail.key === undefined ? screenItem : trail.item
  }

  const item = enteredItem()
  setTrail({ key, item, itemByKey: new Map(trail.itemByKey).set(key, item) })
  return item
}
