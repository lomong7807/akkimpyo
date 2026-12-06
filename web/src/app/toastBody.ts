// 토스트 본체(Toast.tsx)를 받는 곳. 본체는 첫 화면 JS 밖의 조각이다(#805). 공급자(ToastProvider)가 그린 뒤 받아 탭이 닫힐
// 때까지 둔다. 받지 못하면 남기지 않고 다음 토스트 때 다시 받는다.
export type ToastBody = typeof import('./Toast')

let loaded: ToastBody | undefined
let loading: Promise<ToastBody> | undefined

export const loadedToastBody = (): ToastBody | undefined => loaded

export function loadToastBody(): Promise<ToastBody> {
  loading ??= import('./Toast').then(
    (chunk) => (loaded = chunk),
    (error: unknown) => {
      loading = undefined
      throw error
    },
  )
  return loading
}
