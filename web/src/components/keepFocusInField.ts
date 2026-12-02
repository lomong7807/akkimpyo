import type { MouseEvent } from 'react'

/**
 * 버튼을 누르는 순간 칸을 벗어난 검사로 오류 문구가 나오면 버튼이 밀려 눌리지 않는다.
 * 버튼, 링크, 확인란 줄(확인란과 그 글자)을 누르는 동안에는 초점을 칸에 남긴다. 확인란은 떼면 그대로 켜지고 꺼진다.
 */
export function keepFocusInField(event: MouseEvent) {
  if (!(event.target instanceof Element)) return
  const checkboxRow = event.target.closest('label')?.querySelector('input[type="checkbox"]')
  if (event.target.closest('button, a') || checkboxRow) event.preventDefault()
}
