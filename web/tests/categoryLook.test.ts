import { describe, expect, it } from 'vitest'
import type { CategoryKind } from '../src/features/categories/categories'
import { categoryLookOf, transferLook, uncategorizedLook } from '../src/features/categories/categoryLook'
import { defaultExpenses, defaultIncomes } from './support/categories'
import { readWebFile } from './support/webFile'

/*
 * 기본 카테고리 이름 → 색 키와 아이콘(docs/design/plan-b.md 3절 표, B-5).
 * 이름은 가입할 때 서버가 넣는 기본 카테고리(P-223, tests/support/categories.ts)와 같다.
 */
const expenses = [
  ['식비', 'food', 'fork-knife'],
  ['카페·간식', 'cafe', 'coffee'],
  ['교통', 'transport', 'bus'],
  ['주거·통신', 'housing', 'house'],
  ['생활용품', 'household', 'basket'],
  ['의료·건강', 'health', 'first-aid'],
  ['문화·여가', 'culture', 'film-slate'],
  ['쇼핑', 'shopping', 'shopping-bag'],
  ['경조사·선물', 'gift', 'gift'],
  ['교육', 'education', 'book-open'],
  ['기타', 'neutral', 'dots-three-circle'],
  ['미분류', 'neutral', 'tag'],
] as const

const incomes = [
  ['급여', 'salary', 'money'],
  ['부수입', 'side-income', 'coins'],
  ['용돈', 'allowance', 'hand-coins'],
  ['기타', 'neutral', 'dots-three-circle'],
  ['미분류', 'neutral', 'tag'],
] as const

/** 레포에 둔 Phosphor Fill SVG 파일의 글 */
const fill = (name: string) => readWebFile(`src/assets/icons/phosphor/${name}-fill.svg`)

describe('기본 카테고리의 색과 아이콘', () => {
  it('표의 이름은 서버가 넣는 기본 카테고리와 같다', () => {
    expect(expenses.map(([name]) => name)).toEqual(defaultExpenses)
    expect(incomes.map(([name]) => name)).toEqual(defaultIncomes)
  })

  it.each([
    ...expenses.map((row) => ['EXPENSE', ...row] as const),
    ...incomes.map((row) => ['INCOME', ...row] as const),
  ])('%s %s는 %s 색과 %s 아이콘이다', (kind, name, color, icon) => {
    const look = categoryLookOf(kind, name)
    expect(look.color).toBe(color)
    expect(look.icon).toBe(fill(icon))
  })

  it('미분류는 중립 색과 tag 아이콘이다', () => {
    expect(uncategorizedLook).toEqual({ color: 'neutral', icon: fill('tag') })
  })

  it('이체는 중립 색과 arrows-left-right 아이콘이다', () => {
    expect(transferLook).toEqual({ color: 'neutral', icon: fill('arrows-left-right') })
  })
})

describe('기본이 아닌 이름', () => {
  it.each<[CategoryKind, string]>([
    ['EXPENSE', '반려동물'],
    ['EXPENSE', '식비 '],
    ['EXPENSE', '외식비'],
    ['EXPENSE', '급여'],
    ['INCOME', '식비'],
    ['INCOME', '이자'],
  ])('%s %s는 사용자가 만든(이름을 바꾼) 카테고리로 보고 중립 색과 tag 아이콘이다', (kind, name) => {
    expect(categoryLookOf(kind, name)).toEqual(uncategorizedLook)
  })
})
