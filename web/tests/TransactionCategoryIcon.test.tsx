import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setDeviceClock } from './support/clock'
import { untilOpened, untilUnshielded } from './support/dialog'
import { startMockServer } from './support/mockServer'
import { categoryField, openForm, pick, resetGlobals, startServer, typeRadio, type User } from './support/transactionScreen'
import { installMatchMedia, resetViewport } from './support/viewport'

/* 거래 입력(D-04)의 카테고리 고르기 판(plan-b 6.5)과 카테고리 칸(plan-b 5.2)의 카테고리 아이콘(#422) */

const server = startMockServer()

beforeEach(() => {
  setDeviceClock('2026-11-26T12:30:00+09:00')
  vi.stubGlobal('scrollTo', vi.fn())
  startServer(server)
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  resetViewport()
  resetGlobals()
})

const sizes: Record<string, string> = { 'var(--size-category-icon)': 'large', 'var(--size-category-icon-small)': 'small' }

/** 안에 있는 카테고리 아이콘(원). 원의 배경은 색 키가 준 -weak 토큰이다. */
function iconElementsIn(element: HTMLElement): HTMLElement[] {
  return [...element.querySelectorAll<HTMLElement>('*')].filter((each) => {
    const style = getComputedStyle(each)
    return style.backgroundColor === 'var(--category-bg)' && style.getPropertyValue('--category-bg').startsWith('var(--color-category-')
  })
}

/** 안에 있는 카테고리 아이콘마다 "색 키 원 크기 안의 svg 수". 아이콘은 장식이라 화면 낭독기가 읽지 않는다. */
function iconsIn(element: HTMLElement): string[] {
  return iconElementsIn(element).map((icon) => {
    const style = getComputedStyle(icon)
    const color = /^var\(--color-category-([\w-]+)\)$/.exec(style.getPropertyValue('--category-fg'))?.[1]
    expect(icon.getAttribute('aria-hidden')).toBe('true')
    return `${color} ${sizes[style.width] ?? style.width} ${icon.querySelectorAll('svg').length}`
  })
}

/** 열린 판의 줄마다 [이름, 그 줄의 아이콘들]. 아이콘은 줄의 맨 앞(이름 앞)이다. */
function rows(): [string | null, string[]][] {
  return within(screen.getByRole('listbox')).getAllByRole('option').map((option) => {
    expect(option.firstElementChild).toBe(iconElementsIn(option)[0])
    return [option.textContent, iconsIn(option)]
  })
}

async function openPicker(user: User) {
  await user.click(categoryField())
  await untilOpened()
  return rows()
}

async function closePicker(user: User) {
  await user.keyboard('{Escape}')
  await untilUnshielded()
}

const expenseRows = [
  ['식비', ['food large 1']],
  ['외식', ['food large 1']],
  ['장보기', ['food large 1']],
  ['교통', ['transport large 1']],
  ['미분류', ['neutral large 1']],
]

const incomeRows = [
  ['급여', ['salary large 1']],
  ['상여', ['salary large 1']],
  ['미분류', ['neutral large 1']],
]

describe('카테고리 고르기 판', () => {
  it('줄마다 이름 앞에 40px 아이콘이 하나 있고, 하위 줄은 상위의 색과 아이콘을 따른다', async () => {
    const { user } = await openForm()
    expect(await openPicker(user)).toEqual(expenseRows)
  })

  it('지출과 수입을 바꿔 가며 열어도 줄마다 아이콘은 하나다', async () => {
    const { user } = await openForm()
    expect(await openPicker(user)).toEqual(expenseRows)
    await closePicker(user)
    await user.click(typeRadio('수입'))
    expect(await openPicker(user)).toEqual(incomeRows)
    await closePicker(user)
    await user.click(typeRadio('지출'))
    expect(await openPicker(user)).toEqual(expenseRows)
  })

  it('넓은 화면의 펼친 판도 줄마다 아이콘이 하나다', async () => {
    installMatchMedia(1280)
    const { user } = await openForm()
    expect(await openPicker(user)).toEqual(expenseRows)
  })

  it('줄의 이름은 아이콘 없이 글자 그대로 읽힌다', async () => {
    const { user } = await openForm()
    await openPicker(user)
    for (const name of ['식비', '외식', '교통', '미분류']) {
      expect(within(screen.getByRole('listbox')).getByRole('option', { name })).toBeTruthy()
    }
  })
})

describe('카테고리 칸', () => {
  it('값 앞에 28px 아이콘이 하나 있고, 고른 카테고리의 색을 따른다', async () => {
    const { user } = await openForm()
    expect(iconsIn(categoryField())).toEqual(['neutral small 1'])
    expect(categoryField().firstElementChild).toBe(iconElementsIn(categoryField())[0])
    await pick(user, categoryField(), '외식')
    await untilUnshielded()
    expect(iconsIn(categoryField())).toEqual(['food small 1'])
    await pick(user, categoryField(), '교통')
    await untilUnshielded()
    expect(iconsIn(categoryField())).toEqual(['transport small 1'])
    expect(categoryField().textContent).toBe('교통')
  })

  it('지출과 수입을 바꿔도 칸의 아이콘은 하나다', async () => {
    const { user } = await openForm()
    await pick(user, categoryField(), '식비')
    await untilUnshielded()
    await user.click(typeRadio('수입'))
    expect(iconsIn(categoryField())).toEqual(['neutral small 1'])
    await pick(user, categoryField(), '급여')
    await untilUnshielded()
    expect(iconsIn(categoryField())).toEqual(['salary small 1'])
    await user.click(typeRadio('지출'))
    expect(iconsIn(categoryField())).toEqual(['neutral small 1'])
    expect(categoryField().textContent).toBe('미분류')
  })
})
