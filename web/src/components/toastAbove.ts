import { useLayoutEffect, type RefObject } from 'react'

/**
 * 토스트(app/ToastProvider)를 화면 맨 아래에 고정한 영역(버튼, 글자 링크)의 윗선 위 16px에 두는 값.
 * 휴대폰 배치에서 그런 영역이 있는 화면은 모두 같다. 전체 화면 입력의 저장 자리도 이것이다(00-common 5.7, designer 결정 2026-12-02 #714).
 * 토스트는 화면 밖에 있으므로 고정 영역의 윗선을 화면 아래에서 잰 거리를 문서의 맨 위 요소에 알린다. 넓은 화면은 토스트가 읽지 않는다.
 */
const TOAST_ABOVE = '--toast-above'

/** 고정 영역의 높이에 그 아래의 틈(화면 키보드 등)을 더해 알린다. */
export function placeToastAbove(area: HTMLElement, gapBelow = 0) {
  document.documentElement.style.setProperty(TOAST_ABOVE, `${area.offsetHeight + gapBelow}px`)
}

/** 화면을 떠나면 지운다. 토스트는 제자리(하단 탭이나 아래 안전 영역 위)로 돌아간다. */
export function clearToastAbove() {
  document.documentElement.style.removeProperty(TOAST_ABOVE)
}

/** 화면 맨 아래에 고정한 이 영역 위로 토스트를 올린다. 높이는 오류 문구와 글자 크기에 따라 바뀌므로 바뀔 때마다 다시 잰다. */
export function useToastAbove(area: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const element = area.current!
    const fit = () => placeToastAbove(element)
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(element)
    return () => {
      observer.disconnect()
      clearToastAbove()
    }
  }, [area])
}
