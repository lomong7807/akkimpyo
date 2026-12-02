import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { watchConnection } from '../src/api/connection'
import NewPasswordRoute from '../src/app/NewPasswordRoute'
import ResetLinkAddress from '../src/app/ResetLinkAddress'
import { delayed } from './support/backend'
import { goOffline, goOnline } from './support/connection'
import { startMockServer } from './support/mockServer'
import { problem } from './support/problem'
import { renderRoutes } from './support/renderRoutes'
import { holdClock, passTime, setupUser } from './support/testClock'
import { resetViewport, setViewportWidth } from './support/viewport'

vi.stubGlobal('scrollTo', vi.fn())

const server = startMockServer()

afterEach(() => {
  cleanup()
  resetViewport()
  localStorage.clear()
  sessionStorage.clear()
})

/** 메일 링크에 붙는 값(가짜). 테스트 이름에 쓰지 않는다 */
const linkValue = 'fake-link-value-for-test'
const unusable = '이 링크는 쓸 수 없어요. 30분이 지났거나 이미 쓴 링크예요.'
const changed = '비밀번호를 바꿨어요. 모든 기기에서 로그아웃됐어요. 새 비밀번호로 다시 로그인해 주세요.'

const password = () => screen.getByLabelText<HTMLInputElement>('새 비밀번호')
const confirm = () => screen.getByLabelText<HTMLInputElement>('새 비밀번호 확인')
const changeButton = () => screen.getByRole('button', { name: '비밀번호 바꾸기' })
const retryButton = () => screen.getByRole('button', { name: '다시 시도' })
const errorOf = (input: HTMLInputElement) =>
  input.hasAttribute('aria-invalid')
    ? document.getElementById(input.getAttribute('aria-describedby')!.split(' ').at(-1)!)!.textContent
    : undefined

function openLink(address = `/password-reset/new#token=${linkValue}`) {
  const router = renderRoutes(
    [
      {
        path: '/password-reset/new',
        element: (
          <ResetLinkAddress>
            <NewPasswordRoute />
          </ResetLinkAddress>
        ),
      },
      { path: '/password-reset', element: <h1>재설정 요청</h1> },
      { path: '/login', element: <h1>로그인</h1> },
    ],
    address,
  )
  return { user: setupUser(), router }
}

type Respond = () => Response | Promise<Response>
const done = () => new HttpResponse(null, { status: 204 })

/** 링크 확인과 저장의 응답을 정하고 받은 본문을 모은다. 정하지 않으면 둘 다 204다 */
function respond({ check = done, confirm = done }: { check?: Respond; confirm?: Respond } = {}) {
  const bodies = { check: [] as unknown[], confirm: [] as unknown[] }
  server.use(
    http.post('/api/v1/auth/password-reset/check', async ({ request }) => {
      bodies.check.push(await request.json())
      return check()
    }),
    http.post('/api/v1/auth/password-reset/confirm', async ({ request }) => {
      bodies.confirm.push(await request.json())
      return confirm()
    }),
    // 바꾸면 이 기기도 로그아웃한다(#563). 로그인 상태와의 연결은 NewPasswordLogout.test가 본다
    http.post('/api/v1/auth/logout', done),
  )
  return bodies
}

async function fillAndSubmit(user: ReturnType<typeof setupUser>, first = 'pass1234', second = first) {
  await screen.findByLabelText('새 비밀번호')
  for (const [input, value] of [
    [password(), first],
    [confirm(), second],
  ] as const) {
    await user.click(input)
    if (value) await user.paste(value)
  }
  await user.click(changeButton())
}

describe('링크 확인(A-06)', () => {
  it('열자마자 주소에서 링크 값을 지우고 화면 안에만 두며, 그 값으로 링크를 확인한다', async () => {
    const bodies = respond()
    const { router } = openLink()
    await vi.waitFor(() => expect(router.state.location.hash).toBe(''))
    expect(router.state.location.pathname).toBe('/password-reset/new')
    expect(router.state.historyAction).toBe('REPLACE')
    expect(JSON.stringify(router.state)).not.toContain(linkValue)
    await screen.findByLabelText('새 비밀번호')
    expect(bodies.check).toEqual([{ token: linkValue }])
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(linkValue)
  })

  it('확인하는 동안 제목 아래에 칸과 버튼 자리 뼈대를 두고 300ms 뒤에 알린다', async () => {
    respond({ check: delayed().respond })
    holdClock()
    openLink()
    expect(screen.getByRole('heading', { level: 1, name: '새 비밀번호 설정' })).toBeTruthy()
    expect(screen.queryByLabelText('새 비밀번호')).toBeNull()
    await passTime(300)
    expect(screen.getByRole('status').textContent).toBe('불러오고 있어요.')
  })

  it.each([
    ['확인이 409', `/password-reset/new#token=${linkValue}`, 1],
    ['링크 값이 없음', '/password-reset/new', 0],
  ])('%s면 쓸 수 없는 링크라고 알리고 "다시 요청"으로 재설정 요청에 간다', async (_, address, checks) => {
    const bodies = respond({ check: () => problem(409, 'INVALID_STATE') })
    const { user, router } = openLink(address)
    const text = await screen.findByText(unusable)
    expect(document.activeElement).toBe(text)
    expect(bodies.check).toHaveLength(checks)
    expect(screen.queryByLabelText('새 비밀번호')).toBeNull()
    await user.click(screen.getByRole('link', { name: '다시 요청' }))
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/password-reset'))
  })

  it('연결 없이 열면 확인하지 못했다고 버튼 없이 알리고, 연결되면 저절로 확인한다', async () => {
    onTestFinished(watchConnection())
    act(() => goOffline())
    const bodies = respond()
    openLink()
    expect(screen.getByText('링크를 확인하지 못했어요.')).toBeTruthy()
    expect(screen.getByText('연결되면 자동으로 확인할게요.')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
    act(() => goOnline())
    await screen.findByLabelText('새 비밀번호')
    expect(bodies.check).toHaveLength(1)
  })

  it('확인이 서버 오류면 "잠시 후 다시 시도해 주세요."와 "다시 시도"를 보이고, 누르면 다시 확인한다', async () => {
    const answers = [() => problem(500, 'INTERNAL_ERROR'), done]
    respond({ check: () => answers.shift()!() })
    const { user } = openLink()
    expect(await screen.findByText('잠시 후 다시 시도해 주세요.')).toBeTruthy()
    expect(screen.getByText('링크를 확인하지 못했어요.')).toBeTruthy()
    await user.click(retryButton())
    await screen.findByLabelText('새 비밀번호')
  })
})

describe('새 비밀번호 저장(A-06)', () => {
  it('새 비밀번호에 초점을 두고, 두 칸은 new-password이며 확인 칸을 따로 볼 수 있다', async () => {
    respond()
    const { user } = openLink()
    await vi.waitFor(() => expect(document.activeElement).toBe(password()))
    expect(screen.getByText('8자 이상, 영문과 숫자를 함께 써 주세요')).toBeTruthy()
    expect([password(), confirm()].map((input) => input.autocomplete)).toEqual(['new-password', 'new-password'])
    await user.click(screen.getByRole('button', { name: '새 비밀번호 확인 보기' }))
    expect(confirm().type).toBe('text')
  })

  it.each([
    ['', '', ['새 비밀번호를 입력해 주세요', '새 비밀번호 확인을 입력해 주세요']],
    ['pass', 'pass', ['8자 이상, 영문과 숫자를 함께 써 주세요', undefined]],
    [`pass1234${'a'.repeat(65)}`, `pass1234${'a'.repeat(65)}`, ['72자까지 쓸 수 있어요', undefined]],
    ['pass1234', 'pass12345', [undefined, '비밀번호가 서로 달라요']],
  ])('"%s"와 "%s"면 칸 아래 오류를 보이고 보내지 않는다', async (first, second, expected) => {
    const bodies = respond()
    const { user } = openLink()
    await fillAndSubmit(user, first, second)
    expect([errorOf(password()), errorOf(confirm())]).toEqual(expected)
    expect(bodies.confirm).toEqual([])
  })

  it('링크 값과 쓴 그대로의 비밀번호를 보내고, 바꾸면 결과 문구에 초점을 두며 "로그인"으로 로그인에 간다', async () => {
    const bodies = respond()
    const { user, router } = openLink()
    await fillAndSubmit(user, ' pass1234 ')
    const text = await screen.findByText(changed)
    expect(bodies.confirm).toEqual([{ token: linkValue, newPassword: ' pass1234 ' }])
    expect(document.activeElement).toBe(text)
    expect(screen.queryByLabelText('새 비밀번호')).toBeNull()
    await user.click(screen.getByRole('link', { name: '로그인' }))
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })

  it('저장이 409면 쓸 수 없는 링크라고 알린다', async () => {
    respond({ confirm: () => problem(409, 'INVALID_STATE') })
    const { user } = openLink()
    await fillAndSubmit(user)
    expect(await screen.findByText(unusable)).toBeTruthy()
  })

  it('서버가 새 비밀번호를 거부하면 칸 아래에 보인다', async () => {
    respond({
      confirm: () =>
        problem(400, 'VALIDATION_FAILED', { fieldErrors: [{ field: 'newPassword', code: 'TOO_LONG', message: '' }] }),
    })
    const { user } = openLink()
    await fillAndSubmit(user)
    await vi.waitFor(() => expect(errorOf(password())).toBe('72자까지 쓸 수 있어요'))
  })

  it('연결이 없으면 버튼 위에 "연결되면 비밀번호를 바꿀 수 있어요"이고 보내지 않는다', async () => {
    onTestFinished(watchConnection())
    const bodies = respond()
    const { user } = openLink()
    await screen.findByLabelText('새 비밀번호')
    act(() => goOffline())
    await fillAndSubmit(user)
    expect(changeButton().previousElementSibling!.textContent).toBe('연결되면 비밀번호를 바꿀 수 있어요')
    expect(bodies.confirm).toEqual([])
    act(() => goOnline())
  })

  it.each([
    ['서버 오류', () => problem(500, 'INTERNAL_ERROR'), '문제가 생겨 비밀번호를 바꾸지 못했어요. 잠시 후 다시 시도해 주세요.'],
    ['응답 없음', () => HttpResponse.error(), '연결이 끊겨 비밀번호를 바꾸지 못했어요. 연결되면 다시 시도해 주세요.'],
  ])('저장이 %s면 버튼 위에 문구와 "다시 시도"를 보이고 초점을 옮기며 값을 남긴다', async (_, response, text) => {
    onTestFinished(watchConnection())
    const answers = [response, done]
    const bodies = respond({ confirm: () => answers.shift()!() })
    const { user } = openLink()
    await fillAndSubmit(user)
    expect((await screen.findByRole('alert')).textContent).toBe(text)
    expect(document.activeElement).toBe(retryButton())
    expect([password().value, confirm().value]).toEqual(['pass1234', 'pass1234'])
    act(() => goOnline())
    await user.click(retryButton())
    await screen.findByText(changed)
    expect(bodies.confirm).toHaveLength(2)
  })

  it('15초 동안 응답이 없으면 서버 오류와 같은 문구다', async () => {
    respond({ confirm: delayed().respond })
    const { user } = openLink()
    await screen.findByLabelText('새 비밀번호')
    await user.click(password())
    await user.paste('pass1234')
    await user.click(confirm())
    await user.paste('pass1234')
    holdClock()
    fireEvent.click(changeButton())
    await passTime(15_100)
    expect(screen.getByRole('alert').textContent).toContain('문제가 생겨 비밀번호를 바꾸지 못했어요.')
  })
})

describe('배치(A-06)', () => {
  it.each([
    [390, 'calc(100dvh - env(safe-area-inset-top))'],
    [1280, 'auto'],
  ])('폭 %dpx: 상단 바가 없고, 휴대폰은 버튼을 맨 아래에 고정하며 넓은 화면은 고정하지 않는다', async (width, height) => {
    respond()
    openLink()
    setViewportWidth(width)
    const bottom = (await screen.findByRole('button', { name: '비밀번호 바꾸기' })).parentElement!
    expect(getComputedStyle(bottom.parentElement!).height).toBe(height)
    expect(screen.queryByRole('button', { name: '뒤로' })).toBeNull()
  })
})
