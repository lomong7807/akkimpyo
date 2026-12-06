import { QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import type { SetupServer } from 'msw/node'
import { setTimeout as wait } from 'node:timers/promises'
import { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { expect, vi } from 'vitest'
import { accountOf, startAccounts } from './accounts'
import { ledgerIdOf, startBackend } from './backend'
import { categoryWithChildren, startCategories, startCategorySuggestions } from './categories'
import { loadDeviceHelpers } from './device'
import { startMembers } from './members'
import { untilOpened } from './dialog'
import { preloadLoginScreen, preloadScreenMotion } from './openApp'
import { fetchScreenCodeFirst } from './screenCode'
import { withShownLocation } from './shownScreen'
import { enableTestClock, setupUser } from './testClock'
import { startDuplicates, startTransactions } from './transactions'
import { installLocks, createFakeLocks } from './webLocks'
import { installMatchMedia } from './viewport'

/* 거래 입력(D-04) 화면 테스트가 함께 쓰는 가짜 서버, 찾기, 동작 */

// 앱을 그리는 테스트는 공용 시계 하나로 돈다(docs/qa/test-strategy.md 8절 1)
enableTestClock()
// 파일의 첫 테스트가 화면 코드를 받는 시간을 테스트 밖에서 먼저 쓴다(#291)
fetchScreenCodeFirst()

export const id = {
  salary: '11111111-1111-4111-8111-111111111111',
  saving: '22222222-2222-4222-8222-222222222222',
  card: '33333333-3333-4333-8333-333333333333',
  wallet: '44444444-4444-4444-8444-444444444444',
  food: 'aaaaaaaa-0000-4000-8000-000000000001',
  dining: 'aaaaaaaa-0000-4000-8000-000000000002',
  grocery: 'aaaaaaaa-0000-4000-8000-000000000003',
  traffic: 'aaaaaaaa-0000-4000-8000-000000000004',
  expenseNone: 'aaaaaaaa-0000-4000-8000-000000000005',
  pay: 'bbbbbbbb-0000-4000-8000-000000000001',
  bonus: 'bbbbbbbb-0000-4000-8000-000000000002',
  incomeNone: 'bbbbbbbb-0000-4000-8000-000000000003',
}

/** 서버는 만든 순서로 준다. 계좌 목록(G-01)의 첫 계좌는 첫 은행 계좌인 급여통장이다 */
export const accountItems = [
  { ...accountOf('신한카드', 'CARD', -120000), id: id.card },
  { ...accountOf('급여통장', 'BANK', 1500000), id: id.salary },
  { ...accountOf('비상금', 'BANK', 300000), id: id.saving },
  { ...accountOf('지갑', 'CASH', 20000), id: id.wallet },
]

export const categoryItems = [
  categoryWithChildren(id.food, 'EXPENSE', '식비', [
    [id.dining, '외식'],
    [id.grocery, '장보기'],
  ]),
  categoryWithChildren(id.traffic, 'EXPENSE', '교통'),
  categoryWithChildren(id.expenseNone, 'EXPENSE', '미분류', [], true),
  categoryWithChildren(id.pay, 'INCOME', '급여', [[id.bonus, '상여']]),
  categoryWithChildren(id.incomeNone, 'INCOME', '미분류', [], true),
]

export const LEDGER = ledgerIdOf('user-1')
export const LAST_ACCOUNT_KEY = 'akkimpyo-last-account'

/**
 * 로그인한 user-1의 장부에 계좌, 카테고리, 거래 만들기, 중복 경고 조회, 구성원 목록이 되는 가짜 서버. 구성원은 처음에 나 혼자라
 * 결제한 사람 칸(D-04 (11))이 없다
 */
export function startServer(server: SetupServer) {
  installMatchMedia(390)
  installLocks(createFakeLocks())
  const backend = startBackend(server)
  backend.cookieUser = 'user-1'
  const accounts = startAccounts(server, backend)
  accounts.items = [...accountItems]
  const categories = startCategories(server, backend)
  categories.items = [...categoryItems]
  const transactions = startTransactions(server, backend)
  const suggestions = startCategorySuggestions(server, backend)
  const duplicates = startDuplicates(server, backend)
  const members = startMembers(server, backend)
  return { backend, accounts, categories, transactions, suggestions, duplicates, members }
}

/**
 * 주소 `path`로 앱을 새로 연다. 닫으면 앞 화면으로 갈지 정하는 "뒤로"가 브라우저 방문 기록을 보므로(useGoBack) 실제 history를
 * 쓰는 라우터로 연다.
 */
export async function openApp(path: string) {
  // 앱이 열린 뒤 기기 도우미가 모듈을 새로 불러오지 않게 먼저 불러 둔다(#292)
  await loadDeviceHelpers()
  vi.resetModules()
  window.history.replaceState(null, '', path)
  const { routes } = await import('../../src/app/routes')
  const { createQueryClient } = await import('../../src/app/queryClient')
  await preloadLoginScreen()
  await preloadScreenMotion()
  const router = withShownLocation(routes, createBrowserRouter)
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { router, user: setupUser() }
}

export type Opened = Awaited<ReturnType<typeof openApp>>
export type User = Opened['user']

export const heading = () => screen.getByRole('heading', { level: 1, name: '거래 입력' })
export const typeRadio = (label: string) => screen.getByRole('radio', { name: label })
export const amount = () => screen.getByRole<HTMLInputElement>('textbox', { name: /^금액/ })
export const payee = () => screen.getByLabelText<HTMLInputElement>('가맹점/내용 (선택)')
export const categoryField = () => screen.getByRole<HTMLButtonElement>('button', { name: /^카테고리 \(선택\)/ })
export const accountField = (label = '계좌') =>
  screen.getByRole<HTMLButtonElement>('button', { name: new RegExp(`^${label}( |$)`) })
export const dateField = () => screen.getByRole<HTMLButtonElement>('button', { name: /^날짜/ })
export const moreButton = () => screen.getByRole('button', { name: '더 보기' })
export const time = () => screen.getByLabelText<HTMLInputElement>('시각 (선택)')
export const memo = () => screen.getByLabelText<HTMLTextAreaElement>('메모 (선택)')
export const saveButton = () => screen.getByRole('button', { name: '저장' })
export const closeButton = () => screen.getByRole('button', { name: '닫기' })
export const discardQuestion = () => screen.queryByRole('dialog', { name: '쓰던 내용을 버릴까요?' })
/**
 * 응답이 다 오고 화면이 바뀔 만큼 실제로 기다린다. "일어나지 않음"을 볼 때 쓴다. 공용 시계는 그동안 따라 흐르고, 멈췄으면
 * (holdClock) 멈춘 채다. 앱의 시계를 기다리는 곳에는 passTime을 쓴다.
 */
export const settle = (ms = 50) => act(() => wait(ms))
export const path = ({ router }: Opened) => router.state.location.pathname

/** 칸 묶음을 담은 흰 카드(plan-b 4절, 6.3). 카드 모서리(--radius-16)를 가진 가장 가까운 조상이다. 없으면 null. */
export function cardOf(element: Element): HTMLElement | null {
  let node = element.parentElement
  while (node && getComputedStyle(node).borderRadius !== 'var(--radius-16)') node = node.parentElement
  return node
}

/**
 * 칸 이름의 글자색. 칸 이름은 둘레가 정한 --field-label-color를 쓰고 없으면 물려받는다(Field). jsdom은 var()를 풀지 않으므로
 * 브라우저처럼 그 변수를 정한 가장 가까운 조상의 값을 돌려준다. 정한 조상이 없으면 'inherit'이다.
 */
export function labelColorOf(label: Element): string {
  const declared = getComputedStyle(label).color
  const hook = /^var\((--[\w-]+), inherit\)$/.exec(declared)
  if (!hook) return declared
  for (let node = label.parentElement; node; node = node.parentElement) {
    const value = getComputedStyle(node).getPropertyValue(hook[1]).trim()
    if (value) return value
  }
  return 'inherit'
}

/** 칸 아래에 이어진 오류 문구. 없으면 없다. */
export function errorOf(control: HTMLElement): string | undefined {
  const ids = control.getAttribute('aria-describedby')?.split(' ') ?? []
  const message = ids.map((each) => document.getElementById(each)!).find((element) => element.querySelector('svg'))
  return message?.textContent
}

/** 주소로 바로 연다. 계좌 목록을 받아 기본 계좌가 들어갈 때까지 기다린다. */
export async function openForm(path = '/transactions/new') {
  const opened = await openApp(path)
  await untilDefaultAccount()
  return opened
}

/** 다른 화면(더보기)에서 연다. */
export async function openFromMore() {
  const opened = await openApp('/more')
  await screen.findByRole('main')
  await act(() => opened.router.navigate('/transactions/new'))
  await untilDefaultAccount()
  return opened
}

/**
 * 거래 입력이 열리고 기본 계좌가 들어갈 때까지 기다린다. 화면 코드를 받는 동안의 틀에도 같은 제목이 있으므로 칸이 나오기를 기다린다(#251).
 * 칸은 한 번만 찾아 그 글자를 지켜본다. 바뀔 때마다 역할로 다시 찾으면 화면 전체의 이름을 매번 다시 계산한다.
 */
export async function untilDefaultAccount() {
  await screen.findByRole('heading', { level: 1, name: '거래 입력' })
  const field = await waitFor(accountField)
  await waitFor(() => expect(field.textContent).not.toBe(''))
  // 지켜본 칸이 바뀌지 않고 화면에 그대로 있다
  expect(field.isConnected).toBe(true)
}

/** 고르기 판을 열어 이름이 `name`인 줄을 고른다. */
export async function pick(user: User, field: HTMLElement, name: string) {
  await user.click(field)
  await untilOpened()
  await user.click(within(screen.getByRole('listbox')).getByRole('option', { name }))
  await act(async () => {})
}

/** 금액을 넣고 저장한다. */
export async function saveAmount(user: User, typed = '12000') {
  // 화면 코드를 받는 동안의 틀(#251)에는 칸이 없다
  await user.click(await waitFor(amount))
  if (typed !== '') await user.keyboard(typed)
  await user.click(saveButton())
}

/** 화면을 다 쓴 뒤 저장소를 되돌린다. 시계와 화면에서 빠진 뒤의 덮개는 공용 시계(testClock)가 정리한다. */
export function resetGlobals() {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
}

/** 카테고리 칸 아래의 제안 도움말(P-219) */
export const SUGGESTED = '지난번 같은 가맹점에 쓴 카테고리예요'

/** 카테고리 칸에 제안 도움말이 이어져 있다 */
export function hasSuggestedHelp(): boolean {
  const ids = categoryField().getAttribute('aria-describedby')?.split(' ') ?? []
  return ids.some((each) => document.getElementById(each)?.textContent === SUGGESTED)
}
