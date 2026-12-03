/**
 * 초대 링크와 코드의 "복사"(L-06 (6)(8), L-07 (6)(7)). 클립보드에 넣고, 쓸 수 없는 기기(API 없음, 권한 거부)면 보이는 글자
 * `shown`을 모두 선택해 두어 길게 눌러 복사하게 한다. 그때만 펼치는 글자(L-07의 링크)는 펼치고 돌려주는 함수로 준다.
 * 돌려주는 것은 띄울 토스트의 글자다.
 */
export async function copyText(text: string, shown: HTMLElement | (() => HTMLElement)): Promise<string> {
  try {
    await navigator.clipboard.writeText(text)
    return '복사했어요'
  } catch {
    window.getSelection()?.selectAllChildren(typeof shown === 'function' ? shown() : shown)
    return '길게 눌러 복사해 주세요'
  }
}
