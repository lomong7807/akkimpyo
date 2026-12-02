import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Button } from '../src/components/Button'
import StatusChip from '../src/components/StatusChip'
import { accountOf, startAccounts, type Accounts } from './support/accounts'
import { delayed, ledgerIdOf, meOf, startBackend, type Backend } from './support/backend'
import { categoryOf, defaultExpenses, defaultIncomes, startCategories, type Categories } from './support/categories'
import { setDeviceClock } from './support/clock'
import { goOffline, goOnline } from './support/connection'
import { startInvites, type Invites } from './support/invites'
import { readCssRule } from './support/cssRule'
import { holdClock, passTime, releaseClock } from './support/testClock'
import { readWebFile } from './support/webFile'
import { shield, untilOpened, untilUnshielded } from './support/dialog'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { problem } from './support/problem'
import { recordDom } from './support/recordDom'
import { untilShown } from './support/shownScreen'
import { installMatchMedia, resetViewport, setViewportWidth } from './support/viewport'
import { createFakeLocks, installLocks, removeLocks } from './support/webLocks'

const CSS = 'src/features/welcome/Welcome.module.css'
const firstTitle = '기본 카테고리를 넣어 두었어요'
const secondTitle = '첫 계좌를 만들어 주세요'
const note = '카테고리는 나중에 카테고리 관리에서 고칠 수 있어요'
const description = '자주 쓰는 통장이나 카드 하나면 돼요. 나머지는 나중에 더할 수 있어요.'
const skipNote = '"현금" 계좌를 만들고 시작해요'
const loading = '불러오고 있어요.'
const loadFailed = '불러오지 못했어요.'
const failed = '문제가 생겨 계좌를 만들지 못했어요. 잠시 후 다시 시도해 주세요.'
const lost = '연결이 끊겨 계좌를 만들지 못했어요. 연결되면 다시 시도해 주세요.'
const offlineReason = '연결되면 계좌를 만들 수 있어요'
const typeNotice = '종류를 바꾸면 금액의 뜻이 바뀌어요. 금액을 다시 확인해 주세요.'

// C-02의 입력값 오류(#84). 계좌 추가(G-02)와 다른 문구가 있다
const nameRequired = '계좌 이름을 입력해 주세요'
const nameTooLong = '50자까지 쓸 수 있어요'
const nameUnusable = '쓸 수 없는 글자가 있어요. 모두 지우고 다시 써 주세요.'
const nameDuplicate = '같은 이름의 계좌가 있어요'
const typeRequired = '종류를 골라 주세요'
const amountRequired = '금액을 입력해 주세요. 없으면 0을 적어요.'
const amountTooLarge = '9,999,999,999원까지 입력할 수 있어요'
const dateRequired = '기준일을 골라 주세요'
const dateOutOfRange = '2000년 1월 1일부터 2027년 11월 26일까지 고를 수 있어요'

const server = startMockServer()
let backend: Backend
let accounts: Accounts
let categories: Categories
let invites: Invites

/** 기기의 지금(서울) */
const NOW = '2026-11-26T12:00:00+09:00'

beforeEach(() => {
  setDeviceClock(NOW)
  vi.stubGlobal('scrollTo', vi.fn())
  installMatchMedia(390)
  installLocks(createFakeLocks())
  backend = startBackend(server)
  backend.cookieUser = 'user-1'
  accounts = startAccounts(server, backend)
  categories = startCategories(server, backend)
  invites = startInvites(server, backend)
  // 기본은 편집 가능이라 두 장으로 끝난다. 소유자의 셋째 장(초대)은 '셋째 장' 묶음이 본다(C-02 권한별 차이, #714)
  playAs('MEMBER')
  localStorage.clear()
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
})

afterEach(() => {
  cleanup()
  resetViewport()
  removeLocks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

/** 내 정보의 현재 장부 권한을 바꾼다. 앱을 열기 전에 부른다 */
function playAs(role: 'OWNER' | 'MEMBER') {
  const me = meOf('user-1')
  backend.meResponse = () => HttpResponse.json({ ...me, ledgers: me.ledgers.map((ledger) => ({ ...ledger, role })) })
}

type Opened = Awaited<ReturnType<typeof openApp>>
type User = Opened['user']

const firstHeading = () => screen.findByRole('heading', { level: 1, name: firstTitle })
const secondHeading = () => screen.findByRole('heading', { level: 1, name: secondTitle })
const nextButton = () => screen.getByRole('button', { name: '다음' })
const name = () => screen.getByLabelText<HTMLInputElement>('계좌 이름')
const type = (label: string) => screen.getByRole('radio', { name: label })
const typeGroup = () => screen.getByRole('radiogroup', { name: '종류' })
const balance = () => screen.getByLabelText<HTMLInputElement>('시작 잔액')
const owed = () => screen.getByLabelText<HTMLInputElement>('지금 갚을 금액')
const sign = () => screen.getByRole('button', { name: '마이너스' })
const date = () => screen.getByRole<HTMLButtonElement>('button', { name: /^기준일/ })
const createButton = () => screen.getByRole('button', { name: '계좌 만들기' })
const skipButton = () => screen.getByRole('button', { name: '건너뛰기' })
const retryButton = () => screen.getByRole('button', { name: '다시 시도' })
const chipsOf = (kind: string) =>
  within(screen.getByRole('list', { name: kind }))
    .getAllByRole('listitem')
    .map((item) => item.textContent)
const settle = (ms = 50) => act(() => new Promise((resolve) => setTimeout(resolve, ms)))
const path = ({ router }: Opened) => router.state.location.pathname + router.state.location.search
const home = () => screen.findByRole('heading', { level: 1, name: '홈' })
const toast = () => screen.getAllByRole('status').find((region) => region.textContent !== '')?.textContent

/** 칸 아래에 이어진 오류 문구. 없으면 없다. */
function errorOf(control: HTMLElement): string | undefined {
  const ids = control.getAttribute('aria-describedby')?.split(' ') ?? []
  const message = ids.map((id) => document.getElementById(id)!).find((element) => element.querySelector('svg'))
  return message?.textContent
}

const controls = () => [name(), typeGroup(), screen.getByRole('textbox', { name: / 원$/ }), date()]
const errors = () => controls().map(errorOf)

/** 첫 장을 열고 카테고리를 받을 때까지 기다린다. */
async function openFirst(address = '/welcome') {
  const opened = await openApp(address)
  await firstHeading()
  await screen.findByRole('list', { name: '지출' })
  return opened
}

/** 첫 장에서 "다음"을 눌러 둘째 장을 연다. */
async function openSecond() {
  const opened = await openFirst()
  await opened.user.click(nextButton())
  await secondHeading()
  return opened
}

async function fill(user: User, { name: typed = '국민은행 통장', amount = '350000' } = {}) {
  await user.click(name())
  await user.paste(typed)
  await user.click(balance())
  await user.keyboard(amount)
}

const refuse =
  (...fieldErrors: [field: string, code: string][]) =>
  () =>
    problem(400, 'VALIDATION_FAILED', {
      fieldErrors: fieldErrors.map(([field, code]) => ({ field, code, message: '개발자가 읽는 글' })),
    })

const created = () => accounts.added.map(({ body }) => body)

describe('첫 장(1/2)', () => {
  it('공통 틀 없이 진행 표시, 제목, 지출과 수입의 기본 카테고리, 안내, "다음"이 위에서부터 놓인다', async () => {
    await openFirst()
    expect(screen.queryByRole('navigation')).toBeNull()
    expect(screen.queryByRole('banner')).toBeNull()
    expect(screen.getAllByRole('main')).toHaveLength(1)
    const all = [...document.querySelectorAll('*')]
    const parts = [
      screen.getByText('1/2'),
      screen.getByRole('heading', { level: 1 }),
      screen.getByRole('heading', { level: 2, name: '지출' }),
      screen.getByRole('list', { name: '지출' }),
      screen.getByRole('heading', { level: 2, name: '수입' }),
      screen.getByRole('list', { name: '수입' }),
      screen.getByText(note),
      nextButton(),
    ]
    const positions = parts.map((part) => all.indexOf(part))
    expect(positions).toEqual(positions.toSorted((a, b) => a - b))
  })

  it('진행 표시는 "1/2"이고 화면 읽기에는 "2장 중 1장"으로 읽힌다', async () => {
    await openFirst()
    expect(screen.getByText('1/2').getAttribute('aria-hidden')).toBe('true')
    const spoken = screen.getByText('2장 중 1장')
    expect(spoken.closest('[aria-hidden]')).toBeNull()
    const progress = spoken.parentElement!
    expect(progress).toBe(screen.getByText('1/2').parentElement)
    expect(getComputedStyle(progress).font).toBe('var(--text-caption)')
    expect(getComputedStyle(progress).color).toBe('var(--color-text-secondary)')
    expect(getComputedStyle(spoken).getPropertyValue('clip-path')).toBe('inset(50%)')
  })

  it('서버의 최상위 카테고리를 구분별로 서버 순서대로 칩으로 보인다. 미분류도 있다', async () => {
    await openFirst()
    expect(chipsOf('지출')).toEqual(defaultExpenses)
    expect(chipsOf('수입')).toEqual(defaultIncomes)
  })

  it('하위 카테고리는 보이지 않고, 서버가 준 순서를 다시 정렬하지 않는다', async () => {
    categories.items = [
      { ...categoryOf('EXPENSE', '식비'), children: [{ id: 'eat-out', name: '외식' }] },
      categoryOf('EXPENSE', '미분류', true),
      categoryOf('EXPENSE', '교통'),
      categoryOf('INCOME', '급여'),
    ]
    await openFirst()
    expect(chipsOf('지출')).toEqual(['식비', '미분류', '교통'])
    expect(chipsOf('수입')).toEqual(['급여'])
    expect(screen.queryByText('외식')).toBeNull()
  })

  it('긴 이름(사용자가 만든 20자)도 자르지 않고 칸 폭 안에서 줄을 바꾼다', async () => {
    const long = '가나다라마바사아자차카타파하거너더러머버'
    categories.items = [categoryOf('EXPENSE', long), categoryOf('EXPENSE', '미분류', true)]
    await openFirst()
    const chip = within(screen.getByRole('list', { name: '지출' })).getByText(long)
    expect(chip.textContent).toBe(long)
    expect(getComputedStyle(chip).whiteSpace).toBe('normal')
    expect(getComputedStyle(chip).maxWidth).toBe('100%')
  })

  it('다른 구성원이 지워 미분류만 남았으면 미분류 칩만 보인다', async () => {
    categories.items = [categoryOf('EXPENSE', '미분류', true), categoryOf('INCOME', '미분류', true)]
    await openFirst()
    expect(chipsOf('지출')).toEqual(['미분류'])
    expect(chipsOf('수입')).toEqual(['미분류'])
  })

  it('칩은 사용자가 고칠 수 있는 이름이라 길면 줄을 바꾸는 표시 칩(StatusChip wrap)이고 누를 수 없다', async () => {
    await openFirst()
    const chip = within(screen.getByRole('list', { name: '지출' })).getByText('식비')
    const { container } = render(<StatusChip wrap>식비</StatusChip>)
    expect(chip.className).toBe(container.firstElementChild!.className)
    expect(chip.tagName).toBe('SPAN')
    const lists = screen.getAllByRole('list')
    expect(lists.flatMap((list) => within(list).queryAllByRole('button'))).toEqual([])
    expect(lists.flatMap((list) => within(list).queryAllByRole('link'))).toEqual([])
    expect(chip.closest('[tabindex]')).toBeNull()
  })

  it('"다음"은 주 버튼이고 누르면 /welcome?step=2로 쌓아 간다', async () => {
    const opened = await openFirst()
    expect(nextButton().className).toBe(primaryClass())
    await opened.user.click(nextButton())
    await secondHeading()
    expect(path(opened)).toBe('/welcome?step=2')
    expect(opened.router.state.historyAction).toBe('PUSH')
  })

  it('카테고리를 다시 받지 않고 다음 장으로 간다', async () => {
    const opened = await openFirst()
    await opened.user.click(nextButton())
    await secondHeading()
    expect(categories.requests).toEqual([ledgerIdOf('user-1')])
  })
})

/** 주 버튼의 모양. 다른 화면의 주 버튼과 같다. */
function primaryClass(): string {
  const { container } = render(<Button kind="primary">주</Button>)
  const className = container.querySelector('button')!.className
  container.remove()
  return className
}

describe('첫 장을 불러오는 중', () => {
  const pass = passTime
  // 진행 표시의 "1/2"(span)도 화면 읽기에서 감춘 것이라 뼈대 자리(div)만 고른다
  const skeletons = () => [...document.querySelectorAll('main div[aria-hidden="true"]')]

  /** 둘째 장에서 시계를 멈추고 첫 장으로 간다. 카테고리 요청은 답을 기다린다. */
  async function openLoading() {
    const answer = delayed()
    categories.response = answer.respond
    const opened = await openApp('/welcome?step=2')
    await secondHeading()
    holdClock()
    await act(() => opened.router.navigate('/welcome'))
    return { ...opened, answer }
  }

  it('소제목과 안내, "다음"은 바로 보이고 칩 자리는 300ms까지 비어 있다가 뼈대를 보인다', async () => {
    await openLoading()
    expect(screen.getByRole('heading', { level: 1, name: firstTitle })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: '지출' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: '수입' })).toBeTruthy()
    expect(screen.getByText(note)).toBeTruthy()
    expect(nextButton()).toBeTruthy()
    await pass(299)
    expect(skeletons()).toHaveLength(2)
    expect(skeletons().every((part) => getComputedStyle(part).visibility === 'hidden')).toBe(true)
    expect(screen.queryByText(loading)).toBeNull()
    await pass(1)
    expect(skeletons().every((part) => getComputedStyle(part).visibility !== 'hidden')).toBe(true)
    expect(screen.getByText(loading)).toBeTruthy()
  })

  it('뼈대는 묶음마다 64x24 완전히 둥근 막대 다섯 개씩 두 줄이고, 300ms 전에도 같은 자리를 차지해 밀리지 않는다', async () => {
    const { answer } = await openLoading()
    const hidden = skeletons().map((part) => part.innerHTML)
    expect(hidden).toHaveLength(2)
    await pass(300)
    const shown = skeletons()
    expect(shown.map((part) => part.innerHTML)).toEqual(hidden)
    for (const part of shown) {
      const bars = part.querySelectorAll('span')
      expect(bars).toHaveLength(10)
      const grid = getComputedStyle(bars[0].parentElement!)
      expect(grid.display).toBe('grid')
      expect(grid.gridTemplateColumns).toBe('repeat(5, minmax(0, calc(2 * var(--space-32))))')
      expect(grid.gap).toBe('var(--space-8)')
      const bar = getComputedStyle(bars[0])
      expect(bar.height).toBe('var(--size-chip)')
      expect(bar.borderRadius).toBe('var(--radius-full)')
      // 강조 바탕 카드 밖이라 기본 막대 색이다(#486)
      expect(bar.backgroundColor).toBe('var(--skeleton-color, var(--color-border))')
    }
    answer.answer(HttpResponse.json({ items: [] }))
  })

  it('"불러오고 있어요."는 화면 읽기에 한 번만 알리고 뼈대는 읽히지 않는다', async () => {
    await openLoading()
    await pass(300)
    const statuses = screen.getAllByRole('status').filter((region) => region.textContent === loading)
    expect(statuses).toHaveLength(1)
    expect(within(screen.getByRole('main')).queryAllByRole('listitem')).toEqual([])
  })

  it('받으면 뼈대와 알림을 지우고 칩을 보인다', async () => {
    const { answer } = await openLoading()
    await pass(300)
    answer.answer(HttpResponse.json({ items: [categoryOf('EXPENSE', '식비'), categoryOf('INCOME', '급여')] }))
    releaseClock()
    await screen.findByText('식비')
    expect(skeletons()).toEqual([])
    expect(screen.queryByText(loading)).toBeNull()
  })

  it('300ms 안에 받으면 뼈대를 보이지 않는다', async () => {
    const { answer } = await openLoading()
    const dom = recordDom()
    answer.answer(HttpResponse.json({ items: [categoryOf('EXPENSE', '식비')] }))
    releaseClock()
    await screen.findByText('식비')
    expect(dom.sawText(loading)).toBe(false)
  })
})

describe('첫 장을 불러오지 못하면', () => {
  const failure = () => screen.findByRole('heading', { level: 2, name: loadFailed })

  it.each([
    ['서버 오류', () => problem(500, 'INTERNAL_ERROR')],
    ['모양이 다른 응답', () => HttpResponse.json([categoryOf('EXPENSE', '식비')])],
  ])('%s: 칩 자리에 오류와 "다시 시도"를 h2로 보이고 "다음"은 그대로다', async (_, respond) => {
    categories.response = respond
    const opened = await openApp('/welcome')
    await failure()
    expect(screen.queryByRole('list')).toBeNull()
    expect(screen.queryByRole('heading', { level: 2, name: '지출' })).toBeNull()
    expect(screen.getByText('잠시 후 다시 시도해 주세요.')).toBeTruthy()
    expect(screen.getByText(note)).toBeTruthy()
    await opened.user.click(nextButton())
    expect(await secondHeading()).toBeTruthy()
  })

  it('연결 오류면 칩 자리에 "연결되면 자동으로 불러올게요."(버튼 없음)이고, 연결이 돌아오면 저절로 받는다(#238)', async () => {
    categories.response = () => HttpResponse.error()
    await openApp('/welcome')
    await failure()
    expect(screen.getByText('연결되면 자동으로 불러올게요.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull()
    categories.response = undefined
    act(() => goOnline())
    expect(await screen.findByRole('list', { name: '지출' })).toBeTruthy()
  })

  it('"다시 시도"를 누르면 그 버튼만 처리 중이고, 받으면 칩을 보인다', async () => {
    categories.response = () => problem(500, 'INTERNAL_ERROR')
    const { user } = await openApp('/welcome')
    await failure()
    const answer = delayed()
    categories.response = answer.respond
    await user.click(retryButton())
    await answer.arrived
    await waitFor(() => expect(retryButton().getAttribute('aria-busy')).toBe('true'))
    answer.answer(HttpResponse.json({ items: [categoryOf('EXPENSE', '식비')] }))
    expect(await screen.findByText('식비')).toBeTruthy()
    expect(screen.queryByText(loadFailed)).toBeNull()
  })
})

describe('장 사이의 이동', () => {
  it('둘째 장에서 뒤로 가면 첫 장이다. 쓴 값이 있어도 묻지 않는다', async () => {
    const opened = await openSecond()
    await fill(opened.user)
    await act(() => opened.router.navigate(-1))
    expect(await firstHeading()).toBeTruthy()
    expect(path(opened)).toBe('/welcome')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(created()).toEqual([])
  })

  it('앞으로 다시 가면 쓰던 값이 남아 있다', async () => {
    const opened = await openSecond()
    await fill(opened.user)
    await act(() => opened.router.navigate(-1))
    await firstHeading()
    await act(() => opened.router.navigate(1))
    await secondHeading()
    expect(name().value).toBe('국민은행 통장')
    expect(balance().value).toBe('350,000')
  })

  it('둘째 장의 주소로 새로 열어도 둘째 장이다', async () => {
    await openApp('/welcome?step=2')
    expect(await secondHeading()).toBeTruthy()
    expect(name().value).toBe('')
  })

  it.each(['/welcome?step=3', '/welcome?step=abc', '/welcome?step='])('모르는 장 %s는 첫 장이다', async (address) => {
    await openFirst(address)
    expect(screen.getByRole('heading', { level: 1, name: firstTitle })).toBeTruthy()
  })

  it('장을 옮기면 새 장의 제목에 초점이 가고, 처음 열 때는 초점을 두지 않는다', async () => {
    const opened = await openFirst()
    expect(document.activeElement).toBe(document.body)
    await opened.user.click(nextButton())
    const second = await secondHeading()
    await waitFor(() => expect(document.activeElement).toBe(second))
    await act(() => opened.router.navigate(-1))
    const first = await firstHeading()
    await waitFor(() => expect(document.activeElement).toBe(first))
  })
})

describe('둘째 장(2/2)의 요소와 처음 값', () => {
  it('진행 표시 "2/2"("2장 중 2장"), 제목, 설명, 칸 넷, 계좌 만들기, 건너뛰기와 그 설명이 위에서부터 놓인다', async () => {
    await openSecond()
    expect(screen.getByText('2/2').getAttribute('aria-hidden')).toBe('true')
    expect(screen.getByText('2장 중 2장')).toBeTruthy()
    const all = [...document.querySelectorAll('*')]
    const parts = [
      screen.getByText('2/2'),
      screen.getByRole('heading', { level: 1 }),
      screen.getByText(description),
      name(),
      typeGroup(),
      sign(),
      balance(),
      date(),
      createButton(),
      skipButton(),
      screen.getByText(skipNote),
    ]
    const positions = parts.map((part) => all.indexOf(part))
    expect(positions).toEqual(positions.toSorted((a, b) => a - b))
    expect(screen.queryByRole('navigation')).toBeNull()
  })

  it('설명은 보조 글자색의 본문이다', async () => {
    await openSecond()
    const style = getComputedStyle(screen.getByText(description))
    expect(style.font).toBe('var(--text-body)')
    expect(style.color).toBe('var(--color-text-secondary)')
  })

  it('계좌 이름은 비어 있고 흐린 예시가 있으며 도움말이 없다', async () => {
    await openSecond()
    expect(name().value).toBe('')
    expect(name().placeholder).toBe('예: 국민은행 통장')
    expect(name().getAttribute('aria-describedby')).toBeNull()
    expect(screen.queryByText('1~50자')).toBeNull()
    expect(name().autocomplete).toBe('off')
  })

  it('종류는 은행, 카드, 현금이고 처음에는 은행이다', async () => {
    await openSecond()
    expect(within(typeGroup()).getAllByRole('radio').map((radio) => radio.textContent)).toEqual(['은행', '카드', '현금'])
    expect(type('은행').getAttribute('aria-checked')).toBe('true')
  })

  it('시작 잔액은 계좌 추가와 같은 금액 칸과 +/- 버튼이고 0, +다', async () => {
    await openSecond()
    expect(balance().value).toBe('0')
    expect(sign().getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByText('마이너스 통장이면 -로 바꿔 적어요')).toBeTruthy()
  })

  it('카드를 고르면 갚을 금액을 묻고 부호 버튼이 없으며, 금액의 뜻이 바뀌었다고 알린다', async () => {
    const { user } = await openSecond()
    await user.click(balance())
    await user.keyboard('350000')
    await user.click(type('카드'))
    expect(owed().value).toBe('350,000')
    expect(screen.getByText('카드는 지금 갚을 금액을 적어요')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '마이너스' })).toBeNull()
    expect(screen.getByText(typeNotice)).toBeTruthy()
  })

  it('은행과 현금 사이에서는 금액의 뜻이 그대로라 알리지 않는다', async () => {
    const { user } = await openSecond()
    await user.click(type('현금'))
    expect(screen.queryByText(typeNotice)).toBeNull()
  })

  it('기준일은 기기의 오늘이고 도움말은 계좌 추가(G-02)와 같다', async () => {
    const { user } = await openSecond()
    expect(date().textContent).toBe('11월 26일 (목)')
    expect(screen.getByText('이날부터의 거래가 잔액에 들어가요')).toBeTruthy()
    await user.click(date())
    await untilOpened()
    await user.click(screen.getByRole('gridcell', { name: '2026년 11월 3일 화요일' }))
    expect(date().textContent).toBe('11월 3일 (화)')
  })

  it('"건너뛰기"는 글자 버튼이고 바로 아래 설명이 그 버튼의 설명으로 읽힌다', async () => {
    await openSecond()
    const described = skipButton().getAttribute('aria-describedby')!
    expect(document.getElementById(described)!.textContent).toBe(skipNote)
    const style = getComputedStyle(screen.getByText(skipNote))
    expect(style.font).toBe('var(--text-caption)')
    expect(style.color).toBe('var(--color-text-secondary)')
    expect(style.textAlign).toBe('center')
    expect(skipButton().nextElementSibling).toBe(screen.getByText(skipNote))
  })

  it('여는 때 오류와 알림이 없다', async () => {
    await openSecond()
    expect(errors()).toEqual([undefined, undefined, undefined, undefined])
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText(typeNotice)).toBeNull()
  })
})

describe('계좌 만들기', () => {
  it('입력하고 누르면 계좌를 만들고 /home으로 replace하며 토스트 "계좌를 만들었어요"를 보인다', async () => {
    const opened = await openSecond()
    await fill(opened.user)
    await opened.user.click(date())
    await untilOpened()
    await opened.user.click(screen.getByRole('gridcell', { name: '2026년 11월 3일 화요일' }))
    await opened.user.click(createButton())
    await home()
    expect(path(opened)).toBe('/home')
    expect(opened.router.state.historyAction).toBe('REPLACE')
    expect(toast()).toBe('계좌를 만들었어요')
    expect(accounts.added).toEqual([
      {
        ledgerId: ledgerIdOf('user-1'),
        body: { name: '국민은행 통장', type: 'BANK', openingBalance: 350000, openingDate: '2026-11-03' },
      },
    ])
  })

  it.each([
    ['카드의 갚을 금액은 음수로', '카드', false, { type: 'CARD', openingBalance: -350000 }],
    ['마이너스 통장은 음수로', '은행', true, { type: 'BANK', openingBalance: -350000 }],
    ['현금', '현금', false, { type: 'CASH', openingBalance: 350000 }],
  ] as const)('%s 보낸다', async (_, label, negative, expected) => {
    const { user } = await openSecond()
    await fill(user)
    await user.click(type(label))
    if (negative) await user.click(sign())
    await user.click(createButton())
    await home()
    expect(created()[0]).toMatchObject(expected)
  })

  it('이름은 앞뒤 공백을 지우고 조합형으로 맞춰 보낸다', async () => {
    const { user } = await openSecond()
    await fill(user, { name: `  ${'통장'.normalize('NFD')}\u{A0}` })
    await user.click(createButton())
    await home()
    expect(created()[0].name).toBe('통장')
  })

  it('칸에서 엔터를 쳐도 만든다', async () => {
    const { user } = await openSecond()
    await fill(user)
    await user.type(name(), '{Enter}')
    await home()
    expect(created()).toHaveLength(1)
  })

  it('두 번 누르거나 엔터를 눌러도 한 번만 보낸다', async () => {
    accounts.addResponse = delayed().respond
    const { user } = await openSecond()
    await fill(user)
    await user.dblClick(createButton())
    await user.type(name(), '{Enter}')
    await user.click(skipButton())
    await settle()
    expect(accounts.added).toHaveLength(1)
  })

  it('만든 뒤 뒤로 가서 /welcome이 열려도 안내가 다시 나오지 않고 /home으로 replace한다', async () => {
    const opened = await openSecond()
    await fill(opened.user)
    await opened.user.click(createButton())
    await home()
    await act(() => opened.router.navigate(-1))
    await waitFor(() => expect(path(opened)).toBe('/home'))
    expect(opened.router.state.historyAction).toBe('REPLACE')
    // 없음을 보는 곳이다. 주소는 화면보다 먼저 바뀌므로 홈이 그려진 뒤에 본다(#291)
    await untilShown(opened.router)
    expect(screen.queryByRole('heading', { level: 1, name: firstTitle })).toBeNull()
  })

  it('입력값을 주소에 싣지 않는다', async () => {
    const opened = await openSecond()
    await fill(opened.user)
    await opened.user.click(createButton())
    await home()
    expect(opened.router.state.location.search).toBe('')
    expect(opened.router.state.location.state).toBeNull()
  })
})

describe('계좌 만들기 전의 검사', () => {
  it('모든 칸을 검사하고 위에서부터 첫 오류 칸으로 초점이 가며 보내지 않는다', async () => {
    const { user } = await openSecond()
    await user.click(balance())
    await user.keyboard('{Backspace}')
    await user.click(createButton())
    expect(errors()).toEqual([nameRequired, undefined, amountRequired, undefined])
    expect(document.activeElement).toBe(name())
    await user.type(name(), '통장')
    await user.click(createButton())
    expect(errors()).toEqual([undefined, undefined, amountRequired, undefined])
    expect(document.activeElement).toBe(balance())
    expect(created()).toEqual([])
  })

  it.each([
    ['공백류뿐', ' \u{A0}\u{3000}', nameRequired],
    ['51자', '가'.repeat(51), nameTooLong],
    ['보이지 않는 글자', '통장\u{200B}', nameUnusable],
    // 서버는 앞뒤의 공백류(Zs)만 지우고 탭은 거부한다(#220)
    ['앞뒤의 탭', '\t통장\t', nameUnusable],
  ])('이름이 %s이면 칸을 벗어날 때 알린다', async (_, value, message) => {
    const { user } = await openSecond()
    await user.click(name())
    await user.paste(value)
    await user.tab()
    expect(errorOf(name())).toBe(message)
  })

  it('41자부터 글자 수가 보인다', async () => {
    const { user } = await openSecond()
    await user.click(name())
    await user.paste('가'.repeat(41))
    expect(screen.getByText('41/50')).toBeTruthy()
  })

  it('금액의 11번째 숫자는 들어가지 않고 알린다', async () => {
    const { user } = await openSecond()
    await user.click(balance())
    await user.keyboard('99999999999')
    expect(balance().value).toBe('9,999,999,999')
    expect(errorOf(balance())).toBe(amountTooLarge)
  })

  it('버튼은 오류가 있어도 누를 수 있다', async () => {
    const { user } = await openSecond()
    await user.click(createButton())
    expect(createButton().hasAttribute('aria-disabled')).toBe(false)
    expect(skipButton().hasAttribute('aria-disabled')).toBe(false)
  })

  it.each([
    ['계좌 만들기', createButton],
    ['건너뛰기', skipButton],
  ])('"%s"를 누르는 사이에 오류 문구가 나와 밀리지 않는다', async (_, target) => {
    const { user } = await openSecond()
    await user.click(name())
    await user.pointer({ keys: '[MouseLeft>]', target: target() })
    expect(errors()).toEqual([undefined, undefined, undefined, undefined])
  })
})

describe('서버가 거부함', () => {
  it.each([
    ['name', 'REQUIRED', 0, nameRequired],
    ['name', 'TOO_LONG', 0, nameTooLong],
    ['name', 'INVALID_FORMAT', 0, nameUnusable],
    ['name', 'DUPLICATE', 0, nameDuplicate],
    ['type', 'REQUIRED', 1, typeRequired],
    ['type', 'INVALID_FORMAT', 1, typeRequired],
    ['openingBalance', 'REQUIRED', 2, amountRequired],
    ['openingBalance', 'OUT_OF_RANGE', 2, amountTooLarge],
    ['openingDate', 'REQUIRED', 3, dateRequired],
    ['openingDate', 'INVALID_FORMAT', 3, dateRequired],
    ['openingDate', 'OUT_OF_RANGE', 3, dateOutOfRange],
  ] as const)('%s %s는 그 칸 아래에 보이고 초점이 그 칸으로 간다', async (field, code, index, message) => {
    accounts.addResponse = refuse([field, code])
    const opened = await openSecond()
    await fill(opened.user)
    await opened.user.click(createButton())
    await waitFor(() => expect(errors()[index]).toBe(message))
    expect(errors().filter(Boolean)).toEqual([message])
    expect(document.activeElement).toBe(index === 1 ? type('은행') : controls()[index])
    expect(screen.queryByRole('alert')).toBeNull()
    expect(path(opened)).toBe('/welcome?step=2')
    expect(document.body.textContent).not.toContain('개발자가 읽는')
  })
})

describe('건너뛰기', () => {
  it('확인 없이 "현금" 계좌(현금, 0원, 오늘)를 만들고 /home으로 replace하며 토스트 "현금 계좌를 만들었어요"를 보인다', async () => {
    const opened = await openSecond()
    await opened.user.click(skipButton())
    await home()
    expect(created()).toEqual([{ name: '현금', type: 'CASH', openingBalance: 0, openingDate: '2026-11-26' }])
    expect(path(opened)).toBe('/home')
    expect(opened.router.state.historyAction).toBe('REPLACE')
    expect(toast()).toBe('현금 계좌를 만들었어요')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('이 장에 쓰던 값은 쓰지 않고, 틀린 칸이 있어도 검사하지 않는다', async () => {
    const { user } = await openSecond()
    await fill(user, { name: '가'.repeat(60), amount: '123' })
    await user.click(type('카드'))
    await user.click(date())
    await untilOpened()
    await user.click(screen.getByRole('gridcell', { name: '2026년 11월 3일 화요일' }))
    await user.click(skipButton())
    await home()
    expect(created()).toEqual([{ name: '현금', type: 'CASH', openingBalance: 0, openingDate: '2026-11-26' }])
  })

  it('같은 이름 "현금"이 이미 있다고 거부되면(다른 구성원이 먼저 만듦) 계좌가 생긴 것으로 보고 토스트 없이 /home으로 가며 목록을 다시 받는다', async () => {
    accounts.addResponse = refuse(['name', 'DUPLICATE'])
    const opened = await openSecond()
    const before = accounts.requests.length
    accounts.items = [accountOf('현금', 'CASH', 0)]
    await opened.user.click(skipButton())
    await home()
    expect(path(opened)).toBe('/home')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(toast()).toBeUndefined()
    // 안내가 다시 받는다. 도착한 홈의 계좌 잔액도 같은 목록을 받으므로 한 번 이상이다
    await waitFor(() => expect(accounts.requests.length).toBeGreaterThan(before))
    await act(() => opened.router.navigate(-1))
    await waitFor(() => expect(path(opened)).toBe('/home'))
  })

  it.each([
    ['이름의 다른 거부', refuse(['name', 'INVALID_FORMAT'])],
    ['다른 칸의 거부', refuse(['openingDate', 'OUT_OF_RANGE'])],
  ])('%s는 칸에 보이지 않고 실패 문구다', async (_, respond) => {
    accounts.addResponse = respond
    const { user } = await openSecond()
    await user.click(skipButton())
    expect((await screen.findByRole('alert')).textContent).toBe(failed)
    expect(errors()).toEqual([undefined, undefined, undefined, undefined])
  })

  describe.each([
    // 같은 순간도 기기의 시간대에 따라 오늘이 다르다. 서울 자정의 앞뒤
    ['Asia/Seoul', '2026-11-25T14:59:59.999Z', '2026-11-25', '11월 25일 (수)'],
    ['Asia/Seoul', '2026-11-25T15:00:00.000Z', '2026-11-26', '11월 26일 (목)'],
    ['UTC', '2026-11-25T23:59:59.999Z', '2026-11-25', '11월 25일 (수)'],
    ['UTC', '2026-11-26T00:00:00.000Z', '2026-11-26', '11월 26일 (목)'],
    ['America/Los_Angeles', '2026-11-26T07:59:59.999Z', '2026-11-25', '11월 25일 (수)'],
    ['America/Los_Angeles', '2026-11-26T08:00:00.000Z', '2026-11-26', '11월 26일 (목)'],
    ['Pacific/Kiritimati', '2026-11-25T09:59:59.999Z', '2026-11-25', '11월 25일 (수)'],
    ['Pacific/Kiritimati', '2026-11-25T10:00:00.000Z', '2026-11-26', '11월 26일 (목)'],
    ['Pacific/Pago_Pago', '2026-11-26T10:59:59.999Z', '2026-11-25', '11월 25일 (수)'],
    ['Pacific/Pago_Pago', '2026-11-26T11:00:00.000Z', '2026-11-26', '11월 26일 (목)'],
    ['Asia/Seoul', '2026-12-31T15:00:00.000Z', '2027-01-01', '1월 1일 (금)'],
  ])('기기의 시간대가 %s이고 지금이 %s이면', (timeZone, instant, today, shown) => {
    beforeEach(() => setDeviceClock(instant, timeZone))

    it(`기준일의 처음 값과 건너뛰기의 기준일은 기기의 오늘 ${today}이다`, async () => {
      const { user } = await openSecond()
      expect(date().textContent).toBe(shown)
      await user.click(skipButton())
      await home()
      expect(created()[0].openingDate).toBe(today)
    })
  })
})

describe('처리 중', () => {
  const both = () => [createButton(), skipButton()]

  async function start(press: () => HTMLElement) {
    const answer = delayed()
    accounts.addResponse = answer.respond
    const opened = await openSecond()
    await fill(opened.user)
    await opened.user.click(press())
    await answer.arrived
    return { ...opened, answer }
  }

  it.each([
    ['계좌 만들기', createButton, skipButton],
    ['건너뛰기', skipButton, createButton],
  ])('"%s"를 누르면 그 버튼만 돌아가는 원이고 두 버튼 모두 비활성, 칸은 읽기 전용이다', async (_, pressed, other) => {
    const { user, answer } = await start(pressed)
    await waitFor(() => expect(pressed().getAttribute('aria-busy')).toBe('true'))
    expect(pressed().querySelector('.status-motion')).toBeTruthy()
    expect(other().hasAttribute('aria-busy')).toBe(false)
    expect(other().querySelector('.status-motion')).toBeNull()
    expect(both().map((button) => button.getAttribute('aria-disabled'))).toEqual(['true', 'true'])
    expect([name().readOnly, balance().readOnly]).toEqual([true, true])
    expect(typeGroup().getAttribute('aria-readonly')).toBe('true')

    await user.click(createButton())
    await user.click(skipButton())
    await user.click(type('카드'))
    expect(type('은행').getAttribute('aria-checked')).toBe('true')
    await settle()
    expect(accounts.added).toHaveLength(1)

    answer.answer(problem(500, 'INTERNAL_ERROR'))
    await screen.findByRole('alert')
    expect(both().map((button) => button.hasAttribute('aria-disabled'))).toEqual([false, false])
    expect([name().readOnly, balance().readOnly]).toEqual([false, false])
  })

  it('성공해 /home으로 갈 때까지 버튼이 풀리지 않는다', async () => {
    const { answer } = await start(createButton)
    const changes: MutationRecord[] = []
    const observer = new MutationObserver((records) => void changes.push(...records))
    observer.observe(createButton(), { attributeFilter: ['aria-busy', 'aria-disabled'] })
    answer.answer(HttpResponse.json(accountOf('국민은행 통장', 'BANK', 350000), { status: 201 }))
    await home()
    expect([...changes, ...observer.takeRecords()].filter(({ target }) => target.isConnected)).toEqual([])
    observer.disconnect()
  })
})

describe('연결이 없을 때(C-02 네트워크 오류, 00-common 4.3, #238)', () => {
  it('들어올 때 연결이 없으면 안내 대신 화면 가운데에 "연결되면 시작할 수 있어요"만 보이고, 돌아오면 저절로 첫 장을 보인다', async () => {
    const opened = await openFirst()
    // 계좌 목록은 받아 둔 채 안내를 떠났다가 연결 없이 다시 들어온다
    await act(() => opened.router.navigate('/home'))
    await screen.findByRole('heading', { level: 1, name: '홈' })
    act(() => goOffline())
    await act(() => opened.router.navigate('/welcome'))
    expect(await screen.findByText('연결되면 시작할 수 있어요')).toBeTruthy()
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    act(() => goOnline())
    expect(await firstHeading()).toBeTruthy()
    expect(screen.queryByText('연결되면 시작할 수 있어요')).toBeNull()
  })

  it('둘째 장을 쓰는 중 끊기면 "계좌 만들기"와 "건너뛰기"가 비활성이고 "계좌 만들기" 바로 위에 까닭을 보인다. 칸은 쓸 수 있다', async () => {
    const opened = await openSecond()
    act(() => goOffline())
    expect([createButton(), skipButton()].map((button) => button.getAttribute('aria-disabled'))).toEqual(['true', 'true'])
    expect(createButton().previousElementSibling!.textContent).toBe(offlineReason)
    await fill(opened.user)
    await opened.user.click(createButton())
    await opened.user.click(skipButton())
    await opened.user.type(name(), '{Enter}')
    expect(accounts.added).toEqual([])
    expect(name().value).toBe('국민은행 통장')
    act(() => goOnline())
    expect(screen.queryByText(offlineReason)).toBeNull()
    expect([createButton(), skipButton()].map((button) => button.getAttribute('aria-disabled'))).toEqual([null, null])
  })

  it('요청 중에 끊기면 그 줄 대신 "연결이 끊겨 계좌를 만들지 못했어요."와 "다시 시도"(연결이 없는 동안 비활성)다', async () => {
    accounts.addResponse = () => HttpResponse.error()
    const opened = await openSecond()
    await fill(opened.user)
    await opened.user.click(createButton())
    expect((await screen.findByRole('alert')).textContent).toBe(lost)
    expect(screen.queryByText(offlineReason)).toBeNull()
    expect(retryButton().getAttribute('aria-disabled')).toBe('true')
    accounts.addResponse = undefined
    act(() => goOnline())
    expect(retryButton().getAttribute('aria-disabled')).toBeNull()
    await opened.user.click(retryButton())
    await screen.findByRole('heading', { level: 1, name: '홈' })
  })
})

describe('서버 오류와 지연', () => {
  it.each([
    ['500', () => problem(500, 'INTERNAL_ERROR')],
    ['읽을 수 없는 502', () => new HttpResponse('<html>', { status: 502 })],
    ['모르는 칸만 온 400', refuse(['memo', 'TOO_LONG'])],
    ['약속과 다른 201', () => HttpResponse.json({}, { status: 201 })],
  ])('%s이면 "계좌 만들기" 바로 위에 문구와 "다시 시도"를 보이고 입력값이 남는다', async (_, respond) => {
    accounts.addResponse = respond
    const opened = await openSecond()
    await fill(opened.user)
    await opened.user.click(createButton())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(failed)
    const notice = createButton().previousElementSibling as HTMLElement
    expect(notice.contains(alert)).toBe(true)
    expect(notice.contains(retryButton())).toBe(true)
    expect([name().value, balance().value]).toEqual(['국민은행 통장', '350,000'])
    expect(path(opened)).toBe('/welcome?step=2')
  })

  // 아래 고정 영역을 화면 키보드 위로 올리지 않으므로 가입(A-03)과 같이 "다시 시도"로 옮긴다(designer 결정 #102)
  it.each([
    ['서버 오류', '계좌 만들기', () => problem(500, 'INTERNAL_ERROR'), createButton],
    ['연결 오류', '계좌 만들기', () => HttpResponse.error(), createButton],
    ['서버 오류', '건너뛰기', () => problem(500, 'INTERNAL_ERROR'), skipButton],
    ['연결 오류', '건너뛰기', () => HttpResponse.error(), skipButton],
  ])('%s로 "%s"가 실패하면 초점이 "다시 시도"로 간다', async (_, __, respond, press) => {
    accounts.addResponse = respond
    const { user } = await openSecond()
    await fill(user)
    press().focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('alert')
    expect(document.activeElement).toBe(retryButton())
  })

  it('칸에서 엔터로 만들다 실패하면 초점이 "다시 시도"로 가서 화면 키보드가 내려간다', async () => {
    accounts.addResponse = () => problem(500, 'INTERNAL_ERROR')
    const { user } = await openSecond()
    await fill(user)
    await user.type(name(), '{Enter}')
    await screen.findByRole('alert')
    expect(document.activeElement).toBe(retryButton())
  })

  it('다시 실패해도 초점이 "다시 시도"로 간다', async () => {
    const answers = [() => problem(500, 'INTERNAL_ERROR'), () => problem(503, 'INTERNAL_ERROR')]
    accounts.addResponse = () => answers.shift()!()
    const { user } = await openSecond()
    await fill(user)
    await user.click(createButton())
    await screen.findByRole('alert')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(accounts.added).toHaveLength(2))
    await waitFor(() => expect(document.activeElement).toBe(retryButton()))
  })

  /* 다시 보내는 동안 문구를 남기고 누른 버튼만 도는 표시다(designer 규칙 #102, 계좌 추가·거래 입력과 같다) */
  it('"계좌 만들기"의 "다시 시도"는 지금 화면의 값으로 다시 만든다. 그동안 문구를 둔 채 "다시 시도"만 돌고, 만들면 /home으로 간다', async () => {
    const answer = delayed()
    const answers = [() => problem(500, 'INTERNAL_ERROR'), answer.respond]
    accounts.addResponse = () => answers.shift()!()
    const { user } = await openSecond()
    await fill(user)
    await user.click(createButton())
    await screen.findByRole('alert')
    await user.type(name(), '2')
    await user.click(retryButton())
    await answer.arrived
    expect(created()[1].name).toBe('국민은행 통장2')
    expect(screen.getByRole('alert').textContent).toBe(failed)
    expect(retryButton().getAttribute('aria-busy')).toBe('true')
    expect([createButton(), skipButton()].map((button) => button.hasAttribute('aria-busy'))).toEqual([false, false])
    expect([createButton(), skipButton()].map((button) => button.getAttribute('aria-disabled'))).toEqual(['true', 'true'])
    // 마우스로 누르면 쓰던 칸에 초점이 남는다
    expect(document.activeElement).toBe(name())

    answer.answer(HttpResponse.json(accountOf('국민은행 통장2', 'BANK', 350000), { status: 201 }))
    await home()
    await waitFor(() => expect(toast()).toBe('계좌를 만들었어요'))
  })

  it('"건너뛰기"의 "다시 시도"는 다시 건너뛴다. 그동안 문구를 둔 채 "다시 시도"만 돌고 초점이 남는다', async () => {
    const answer = delayed()
    const answers = [() => problem(500, 'INTERNAL_ERROR'), answer.respond]
    accounts.addResponse = () => answers.shift()!()
    const { user } = await openSecond()
    await fill(user)
    await user.click(skipButton())
    await screen.findByRole('alert')
    await user.click(retryButton())
    await answer.arrived
    expect(created()[1]).toEqual({ name: '현금', type: 'CASH', openingBalance: 0, openingDate: '2026-11-26' })
    expect(screen.getByRole('alert').textContent).toBe(failed)
    expect(retryButton().getAttribute('aria-busy')).toBe('true')
    expect(skipButton().hasAttribute('aria-busy')).toBe(false)
    expect(skipButton().getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(retryButton())
  })

  it.each([
    ['계좌 만들기', createButton, skipButton],
    ['건너뛰기', skipButton, createButton],
  ])('실패 뒤 "%s"를 누르면 문구를 둔 채 그 버튼만 돌고 "다시 시도"와 다른 버튼은 누를 수 없다', async (_, pressed, other) => {
    const answer = delayed()
    const answers = [() => problem(500, 'INTERNAL_ERROR'), answer.respond]
    accounts.addResponse = () => answers.shift()!()
    const { user } = await openSecond()
    await fill(user)
    await user.click(createButton())
    await screen.findByRole('alert')
    await user.click(pressed())
    await answer.arrived
    expect(screen.getByRole('alert').textContent).toBe(failed)
    expect(pressed().getAttribute('aria-busy')).toBe('true')
    expect([retryButton(), other()].map((button) => button.hasAttribute('aria-busy'))).toEqual([false, false])
    expect([retryButton(), other()].map((button) => button.getAttribute('aria-disabled'))).toEqual(['true', 'true'])
    await user.click(retryButton())
    expect(accounts.added).toHaveLength(2)
  })

  it('칸을 고치다 "다시 시도"를 눌러 또 실패하면 문구를 새로 그려 다시 읽히게 하고 초점이 "다시 시도"로 간다', async () => {
    const answers = [() => problem(500, 'INTERNAL_ERROR'), () => problem(503, 'INTERNAL_ERROR')]
    accounts.addResponse = () => answers.shift()!()
    const { user } = await openSecond()
    await fill(user)
    await user.click(createButton())
    const first = await screen.findByRole('alert')
    await user.type(name(), '2')
    await user.click(retryButton())
    await waitFor(() => expect(screen.getByRole('alert')).not.toBe(first))
    expect(accounts.added).toHaveLength(2)
    expect(screen.getByRole('alert').textContent).toBe(failed)
    expect(document.activeElement).toBe(retryButton())
  })

  it('다시 시도할 때 칸이 틀렸으면 보내지 않고 문구를 지운 뒤 칸의 오류를 보인다', async () => {
    accounts.addResponse = () => problem(500, 'INTERNAL_ERROR')
    const { user } = await openSecond()
    await fill(user)
    await user.click(createButton())
    await screen.findByRole('alert')
    await user.clear(name())
    await user.click(retryButton())
    expect(errorOf(name())).toBe(nameRequired)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(accounts.added).toHaveLength(1)
  })

  it('15초 동안 응답이 없으면 같은 문구를 보이고 초점이 "다시 시도"로 간다', async () => {
    accounts.addResponse = delayed().respond
    const { user } = await openSecond()
    await fill(user)
    holdClock()
    fireEvent.click(createButton())
    await passTime(14_900)
    expect(screen.queryByRole('alert')).toBeNull()
    await passTime(200)
    expect(screen.getByRole('alert').textContent).toBe(failed)
    expect(document.activeElement).toBe(retryButton())
  })

  it('저절로 다시 보내지 않는다', async () => {
    accounts.addResponse = () => problem(500, 'INTERNAL_ERROR')
    const { user } = await openSecond()
    await user.click(skipButton())
    await screen.findByRole('alert')
    await settle()
    expect(accounts.added).toHaveLength(1)
  })
})

/** 넓은 화면(@media)의 규칙에서 선택자가 `selector`인 첫 규칙의 선언. jsdom이 계산하지 못하는 값을 읽는다. */
function wideRule(selector: string): string {
  const css = readWebFile(CSS)
  const wide = css.slice(css.indexOf('@media (width >= 1024px)'))
  const start = wide.indexOf(`${selector} {`)
  return wide.slice(start, wide.indexOf('}', start)).replace(/\s+/g, ' ')
}

describe('이어서 두드린 것을 막는 덮개(G-02의 저장과 같다)', () => {
  it.each([
    ['계좌 만들기', async (user: User) => {
      await fill(user)
      await user.click(createButton())
    }],
    ['건너뛰기', (user: User) => user.click(skipButton())],
  ])('"%s"로 안내를 떠나면 둘째 두드림이 다음 화면(하단 탭)에 닿지 않게 잠깐 덮는다', async (_, leave) => {
    const { user } = await openSecond()
    await untilUnshielded()
    await leave(user)
    await home()
    expect(fireEvent.mouseDown(shield()!)).toBe(false)
    expect(fireEvent.touchStart(shield()!)).toBe(false)
    await untilUnshielded()
  })

  it('"다음"으로 장을 넘기면 둘째 두드림이 같은 자리의 "계좌 만들기"에 닿지 않게 잠깐 덮는다', async () => {
    const { user } = await openFirst()
    expect(shield()).toBeNull()
    await user.click(nextButton())
    await secondHeading()
    expect(fireEvent.mouseDown(shield()!)).toBe(false)
    expect(fireEvent.touchStart(shield()!)).toBe(false)
    await untilUnshielded()
  })

  it('안내에 머무는 실패에는 덮지 않는다', async () => {
    accounts.addResponse = () => problem(500, 'INTERNAL_ERROR')
    const { user } = await openSecond()
    await untilUnshielded()
    await user.click(skipButton())
    await screen.findByRole('alert')
    expect(shield()).toBeNull()
  })
})

describe('셋째 장: 사람 초대하기(소유자, C-02 (14)~(16), #714)', () => {
  const thirdTitle = '함께 쓸 사람을 초대해 보세요'
  const thirdDescription = '배우자나 모임 사람을 초대하면 같은 장부를 함께 써요'
  const thirdHeading = () => screen.findByRole('heading', { level: 1, name: thirdTitle })
  const inviteLink = () => screen.getByRole('link', { name: '사람 초대하기' })
  const laterLink = () => screen.getByRole('link', { name: '나중에' })
  const inviteNew = `/ledgers/${ledgerIdOf('user-1')}/invites/new`
  /** L-06이 열렸다. 칸이 그려질 때까지 기다린다 */
  async function untilInviteNew() {
    await screen.findByRole('heading', { level: 1, name: '초대 만들기' })
    await screen.findByRole('radiogroup', { name: '권한' })
  }

  beforeEach(() => playAs('OWNER'))

  /** 둘째 장에서 계좌를 만들어 셋째 장을 연다 */
  async function openThird(leave: (user: User) => Promise<void> = (user) => user.click(skipButton())) {
    const opened = await openSecond()
    await leave(opened.user)
    await thirdHeading()
    return opened
  }

  it('소유자는 세 장이다. 진행 표시는 "1/3", "2/3"이고 화면 읽기에는 "3장 중 1장", "3장 중 2장"이다', async () => {
    const { user } = await openFirst()
    expect(screen.getByText('1/3').getAttribute('aria-hidden')).toBe('true')
    expect(screen.getByText('3장 중 1장')).toBeTruthy()
    await user.click(nextButton())
    await secondHeading()
    expect(screen.getByText('2/3')).toBeTruthy()
    expect(screen.getByText('3장 중 2장')).toBeTruthy()
  })

  it('"계좌 만들기"로 만들면 /welcome?step=3으로 replace하고 셋째 장에서 토스트 "계좌를 만들었어요"를 보인다', async () => {
    const opened = await openThird(async (user) => {
      await fill(user)
      await user.click(createButton())
    })
    expect(path(opened)).toBe('/welcome?step=3')
    expect(opened.router.state.historyAction).toBe('REPLACE')
    expect(toast()).toBe('계좌를 만들었어요')
    expect(created()).toHaveLength(1)
  })

  it('"건너뛰기"도 셋째 장으로 가고 토스트 "현금 계좌를 만들었어요"를 보인다', async () => {
    const opened = await openThird()
    expect(path(opened)).toBe('/welcome?step=3')
    expect(toast()).toBe('현금 계좌를 만들었어요')
  })

  it('"현금"이 이미 있다고 거부돼도(다른 구성원이 먼저 만듦) 셋째 장으로 가고 토스트는 없다', async () => {
    accounts.addResponse = refuse(['name', 'DUPLICATE'])
    const opened = await openThird()
    expect(path(opened)).toBe('/welcome?step=3')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(toast()).toBeUndefined()
  })

  it('진행 표시 "3/3"("3장 중 3장"), 제목, 설명, "사람 초대하기", "나중에"가 위에서부터 놓이고 제목에 초점이 간다', async () => {
    await openThird()
    expect(screen.getByText('3/3').getAttribute('aria-hidden')).toBe('true')
    expect(screen.getByText('3장 중 3장')).toBeTruthy()
    const all = [...document.querySelectorAll('*')]
    const title = screen.getByRole('heading', { level: 1 })
    const parts = [screen.getByText('3/3'), title, screen.getByText(thirdDescription), inviteLink(), laterLink()]
    const positions = parts.map((part) => all.indexOf(part))
    expect(positions).toEqual(positions.toSorted((a, b) => a - b))
    expect(title.textContent).toBe(thirdTitle)
    await waitFor(() => expect(document.activeElement).toBe(title))
    expect(screen.queryByRole('navigation')).toBeNull()
  })

  it('"사람 초대하기"는 주 버튼 모양이고 "나중에"는 글자 버튼 모양의 링크다. 둘 다 맨 아래 고정한 영역에 있다', async () => {
    await openThird()
    expect(inviteLink().className).toBe(primaryClass())
    expect(laterLink().className).toBe(textClass())
    const bottom = inviteLink().closest('[class*="bottom"]')!
    expect(bottom.contains(laterLink())).toBe(true)
    expect(getComputedStyle(laterLink().parentElement!).alignItems).toBe('center')
  })

  it('"사람 초대하기"를 누르면 이 장부의 초대 만들기(L-06)를 전체 화면으로 연다', async () => {
    const opened = await openThird()
    await opened.user.click(inviteLink())
    await untilInviteNew()
    expect(path(opened)).toBe(inviteNew)
    expect(opened.router.state.historyAction).toBe('PUSH')
    expect(screen.queryByRole('navigation', { name: '주 메뉴' })).toBeNull()
  })

  it('키보드로: 셋째 장의 제목에서 Tab 한 번이면 "사람 초대하기"이고 엔터로 L-06을 연다', async () => {
    const opened = await openThird()
    const title = screen.getByRole('heading', { level: 1, name: thirdTitle })
    await waitFor(() => expect(document.activeElement).toBe(title))
    await opened.user.tab()
    expect(document.activeElement).toBe(inviteLink())
    await opened.user.keyboard('{Enter}')
    await untilInviteNew()
    expect(path(opened)).toBe(inviteNew)
  })

  it('L-06에서 만들지 않고 닫으면 홈(C-01)으로 간다', async () => {
    const opened = await openThird()
    await opened.user.click(inviteLink())
    await untilInviteNew()
    await opened.user.click(screen.getByRole('button', { name: '닫기' }))
    await home()
    expect(path(opened)).toBe('/home')
    expect(opened.router.state.historyAction).toBe('REPLACE')
    expect(invites.created).toEqual([])
  })

  it('L-06에서 초대를 만든 뒤 닫아도 홈(C-01)으로 간다', async () => {
    const opened = await openThird()
    await opened.user.click(inviteLink())
    await untilInviteNew()
    await opened.user.click(screen.getByRole('button', { name: '초대 만들기' }))
    await screen.findByText('초대 코드')
    expect(invites.created).toEqual([[ledgerIdOf('user-1'), { role: 'MEMBER', expiresInDays: 7 }]])
    await opened.user.click(screen.getByRole('button', { name: '닫기' }))
    await home()
    expect(path(opened)).toBe('/home')
  })

  it('L-06에서 브라우저의 뒤로를 눌러도 안내로 돌아가지 않고 홈이다', async () => {
    const opened = await openThird()
    await opened.user.click(inviteLink())
    await untilInviteNew()
    await act(() => opened.router.navigate(-1))
    await home()
    await waitFor(() => expect(path(opened)).toBe('/home'))
    expect(screen.queryByRole('heading', { level: 1, name: thirdTitle })).toBeNull()
  })

  it('"나중에"를 누르면 토스트 없이 /home으로 replace한다', async () => {
    const opened = await openThird()
    // 셋째 장의 토스트("현금 계좌를 만들었어요")와 섞이지 않게, 셋째 장에서 새로 뜬 토스트가 없는지 본다
    const before = toast()
    await opened.user.click(laterLink())
    await home()
    expect(path(opened)).toBe('/home')
    expect(opened.router.state.historyAction).toBe('REPLACE')
    expect([undefined, before]).toContain(toast())
  })

  it('토스트는 휴대폰 배치에서 맨 아래 고정 영역의 윗선 위 16px에 놓여 "나중에"를 덮지 않는다. 안내를 떠나면 제자리다(designer 결정 2026-12-02)', async () => {
    // 맨 아래 고정 영역만 높이가 있다. 토스트의 자리(ToastProvider)는 이 값을 읽는다(Toast.test)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.className.includes('bottom') ? 124 : 0
    })
    const toastAbove = () => document.documentElement.style.getPropertyValue('--toast-above')
    const opened = await openThird()
    expect(toast()).toBe('현금 계좌를 만들었어요')
    expect(toastAbove()).toBe('124px')
    await opened.user.click(laterLink())
    await home()
    expect(toastAbove()).toBe('')
  })

  it('셋째 장에서 뒤로 가면 안내를 다시 보이지 않고 /home으로 replace한다(계좌가 생겼다)', async () => {
    const opened = await openThird()
    await act(() => opened.router.navigate(-1))
    await home()
    await waitFor(() => expect(path(opened)).toBe('/home'))
    expect(opened.router.state.historyAction).toBe('REPLACE')
    expect(screen.queryByRole('heading', { level: 1, name: firstTitle })).toBeNull()
    expect(created()).toHaveLength(1)
  })

  it('계좌를 만들기 전에 /welcome?step=3 주소로 열면 첫 장이다', async () => {
    await openFirst('/welcome?step=3')
    expect(screen.getByText('1/3')).toBeTruthy()
    expect(screen.queryByRole('heading', { level: 1, name: thirdTitle })).toBeNull()
  })

  it('"계좌 만들기"로 셋째 장에 가면 둘째 두드림이 같은 자리의 "사람 초대하기"에 닿지 않게 잠깐 덮는다', async () => {
    const { user } = await openSecond()
    await untilUnshielded()
    await fill(user)
    await user.click(createButton())
    await thirdHeading()
    expect(fireEvent.mouseDown(shield()!)).toBe(false)
    expect(fireEvent.touchStart(shield()!)).toBe(false)
    await untilUnshielded()
  })

  it('"나중에"로 안내를 떠나면 둘째 두드림이 홈의 하단 탭에 닿지 않게 잠깐 덮는다', async () => {
    const { user } = await openThird()
    await untilUnshielded()
    await user.click(laterLink())
    await home()
    expect(fireEvent.mouseDown(shield()!)).toBe(false)
    await untilUnshielded()
  })
})

describe('셋째 장이 없는 권한(C-02 권한별 차이: 초대는 소유자만, F-813)', () => {
  it('편집 가능은 "1/2", "2/2"로 두 장이고 계좌를 만들면 셋째 장 없이 홈이다', async () => {
    const opened = await openFirst()
    expect(screen.getByText('1/2')).toBeTruthy()
    await opened.user.click(nextButton())
    await secondHeading()
    expect(screen.getByText('2/2')).toBeTruthy()
    await opened.user.click(skipButton())
    await home()
    expect(path(opened)).toBe('/home')
    expect(screen.queryByRole('link', { name: '사람 초대하기' })).toBeNull()
  })

  it('편집 가능이 /welcome?step=3 주소로 열어도 첫 장이다', async () => {
    await openFirst('/welcome?step=3')
    expect(screen.getByText('1/2')).toBeTruthy()
  })
})

/** 글자 버튼의 모양. 다른 화면의 글자 버튼과 같다. */
function textClass(): string {
  const { container } = render(<Button kind="text">글자</Button>)
  const className = container.querySelector('button')!.className
  container.remove()
  return className
}

describe('배치', () => {
  const bottomOf = (button: HTMLElement) => button.closest('[class*="bottom"]')!
  const scroller = (button: HTMLElement) => bottomOf(button).previousElementSibling!

  it.each([
    ['첫 장', openFirst, nextButton],
    ['둘째 장', openSecond, createButton],
  ])('%s: 휴대폰 배치는 내용만 스크롤하고 버튼을 화면 맨 아래 면과 선이 있는 영역에 고정한다', async (_, open, button) => {
    await open()
    setViewportWidth(390)
    const bottom = getComputedStyle(bottomOf(button()))
    expect(bottom.backgroundColor).toBe('var(--color-surface)')
    expect(readCssRule(CSS, '.bottom')).toContain('border-top: 1px solid var(--color-border);')
    expect(readCssRule(CSS, '.bottom')).toContain(
      'padding-block: var(--space-12) calc(var(--space-12) + env(safe-area-inset-bottom));',
    )
    expect(getComputedStyle(scroller(button())).overflowY).toBe('auto')
    expect(getComputedStyle(bottomOf(button()).parentElement!).height).toBe('100dvh')
  })

  it('위 여백은 24px에 위 안전 영역을 더하고, 진행 표시와 제목 사이는 8px, 제목과 첫 소제목 사이는 24px이다', async () => {
    await openFirst()
    setViewportWidth(390)
    expect(readCssRule(CSS, '.content')).toContain(
      'padding-block: calc(var(--space-24) + env(safe-area-inset-top)) var(--space-24);',
    )
    expect(getComputedStyle(screen.getByRole('heading', { level: 1 })).marginTop).toBe('var(--space-8)')
    const group = screen.getByRole('heading', { level: 2, name: '지출' }).parentElement!
    expect(getComputedStyle(group).marginTop).toBe('var(--space-24)')
    expect(getComputedStyle(screen.getByRole('heading', { level: 2, name: '지출' })).font).toBe('var(--text-label)')
    expect(getComputedStyle(screen.getByRole('heading', { level: 2, name: '지출' })).marginBottom).toBe('var(--space-8)')
    const chips = getComputedStyle(screen.getByRole('list', { name: '지출' }))
    expect(chips.display).toBe('flex')
    expect(chips.flexWrap).toBe('wrap')
    expect(chips.gap).toBe('var(--space-8)')
    const noteStyle = getComputedStyle(screen.getByText(note))
    expect(noteStyle.marginTop).toBe('var(--space-24)')
    expect(noteStyle.font).toBe('var(--text-body)')
    expect(noteStyle.color).toBe('var(--color-text-secondary)')
  })

  it('둘째 장의 설명은 제목 아래 8px, 첫 칸은 설명 아래 24px이고 칸 사이는 16px이다', async () => {
    await openSecond()
    setViewportWidth(390)
    expect(getComputedStyle(screen.getByText(description)).marginTop).toBe('var(--space-8)')
    const fields = getComputedStyle(name().closest('[class*="fields"]')!)
    expect(fields.marginTop).toBe('var(--space-24)')
    expect(fields.gap).toBe('var(--space-16)')
  })

  it('"계좌 만들기"와 "건너뛰기" 사이는 8px이고 "건너뛰기"와 설명은 가운데에 붙어 있다', async () => {
    await openSecond()
    setViewportWidth(390)
    expect(getComputedStyle(bottomOf(createButton())).gap).toBe('var(--space-8)')
    const skip = getComputedStyle(skipButton().parentElement!)
    expect(skip.flexDirection).toBe('column')
    expect(skip.alignItems).toBe('center')
    expect(getComputedStyle(screen.getByText(skipNote)).marginTop).toBe('0px')
  })

  it('서버 오류 문구와 "다시 시도"는 고정한 영역 안에 있다', async () => {
    accounts.addResponse = () => problem(500, 'INTERNAL_ERROR')
    const { user } = await openSecond()
    await user.click(skipButton())
    expect(bottomOf(createButton()).contains(await screen.findByRole('alert'))).toBe(true)
  })

  it.each([
    ['첫 장', openFirst, nextButton],
    ['둘째 장', openSecond, createButton],
  ])('%s: 넓은 화면은 폭 480px로 가운데에 두고 위 40px, 버튼은 내용 아래 24px에 면과 선 없이 둔다', async (_, open, button) => {
    await open()
    setViewportWidth(1280)
    const bottom = getComputedStyle(bottomOf(button()))
    expect(bottom.backgroundColor).toBe('rgba(0, 0, 0, 0)')
    expect(bottom.borderTopWidth).toBe('0px')
    expect(wideRule('.bottom')).toContain('padding-top: var(--space-24);')
    expect(getComputedStyle(scroller(button())).overflowY).toBe('visible')
    expect(getComputedStyle(bottomOf(button()).parentElement!).height).toBe('auto')
    const page = getComputedStyle(screen.getByRole('main'))
    expect(page.maxWidth).toBe('calc(var(--width-welcome) + 2 * var(--space-24))')
    expect(page.getPropertyValue('margin-inline')).toBe('auto')
    expect(wideRule('.page')).toContain('calc(var(--space-40) + env(safe-area-inset-top))')
  })

  it('휴대폰 배치는 폭을 줄이지 않는다', async () => {
    await openFirst()
    setViewportWidth(390)
    expect(getComputedStyle(screen.getByRole('main')).maxWidth).not.toContain('var(--width-welcome)')
  })
})
