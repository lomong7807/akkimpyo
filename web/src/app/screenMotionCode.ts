// 화면 전환(ScreenMotion.tsx)의 코드를 받는 곳. 첫 화면 JS 밖의 조각이다(#806). ScreenMotionLoader가 첫 그림 뒤에 받아 탭이 닫힐
// 때까지 둔다. 받지 못하면 남기지 않고 다음 이동 때 다시 받는다.
export type ScreenMotionCode = typeof import('./ScreenMotion')

let loaded: ScreenMotionCode | undefined
let loading: Promise<ScreenMotionCode> | undefined

export const loadedScreenMotion = (): ScreenMotionCode | undefined => loaded

export function loadScreenMotion(): Promise<ScreenMotionCode> {
  loading ??= import('./ScreenMotion').then(
    (chunk) => (loaded = chunk),
    (error: unknown) => {
      loading = undefined
      throw error
    },
  )
  return loading
}
