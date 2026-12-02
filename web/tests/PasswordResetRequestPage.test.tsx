import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { watchConnection } from '../src/api/connection'
import { requestPasswordResetMail } from '../src/api/passwordResetApi'
import PasswordResetRequestPage from '../src/features/auth/PasswordResetRequestPage'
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
})

const sentNotice = '가입된 이메일이면 재설정 메일을 보냈어요.링크는 30분 동안 쓸 수 있어요.'
const waitReason = (seconds: number) => `${seconds}초 뒤에 다시 보낼 수 있어요`
const offlineReason = '연결되면 메일을 보낼 수 있어요'
const failed = '문제가 생겨 메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.'
const lost = '연결이 끊겨 메일을 보내지 못했어요. 연결되면 다시 시도해 주세요.'

const email = () => screen.getByLabelText<HTMLInputElement>('이메일')
const sendButton = () => screen.getByRole('button', { name: '재설정 메일 보내기' })
/** 보내기 버튼 바로 위의 한 줄. 없으면 없다 */
const lineAboveButton = () => sendButton().previousElementSibling?.textContent ?? undefined
const errorOf = (input: HTMLInputElement) =>
  input.hasAttribute('aria-invalid')
    ? document.getElementById(input.getAttribute('aria-describedby')!.split(' ').at(-1)!)!.textContent
    : undefined

function openRequest(initialEmail = '') {
  const router = renderRoutes(
    [
      {
        path: '/password-reset',
        element: <PasswordResetRequestPage requestMail={requestPasswordResetMail} initialEmail={initialEmail} />,
      },
      { path: '/login', element: <h1>로그인</h1> },
    ],
    '/password-reset',
  )
  return { user: setupUser(), router }
}

/** 메일 요청 API의 응답을 정하고 받은 본문을 모은다. 정하지 않으면 늘 202다 */
function respondToRequest(respond: () => Response | Promise<Response> = accepted) {
  const bodies: unknown[] = []
  server.use(
    http.post('/api/v1/auth/password-reset', async ({ request }) => {
      bodies.push(await request.json())
      return respond()
    }),
  )
  return bodies
}

const accepted = () => new HttpResponse(null, { status: 202 })

async function send(user: ReturnType<typeof setupUser>, value = 'name@example.com') {
  await user.click(email())
  await user.paste(value)
  await user.click(sendButton())
}

/** 시계를 멈추고 보낸다. 기다림이 시작되면 돌아온다 */
async function sendAndHold(user: ReturnType<typeof setupUser>) {
  holdClock()
  await send(user)
  await vi.waitFor(() => expect(lineAboveButton()).toBe(waitReason(60)))
}

/** 1초씩 지나게 한다. 화면이 1초마다 남은 초를 세므로 한 번에 넘기지 않는다 */
async function passSeconds(seconds: number) {
  for (let i = 0; i < seconds; i++) await passTime(1000)
}

describe('비밀번호 재설정 요청(A-05)', () => {
  it('제목과 "뒤로", 이메일 칸, 보내기 버튼을 그리고 이메일 칸에 초점을 둔다. "뒤로"는 앞 화면이 없으면 로그인이다', async () => {
    const { user, router } = openRequest()
    expect(screen.getByRole('heading', { level: 1, name: '비밀번호 재설정' })).toBeTruthy()
    expect(email().placeholder).toBe('name@example.com')
    expect(email().autocomplete).toBe('email')
    expect(screen.getByText('가입한 이메일을 적어 주세요. 비밀번호를 새로 정하는 링크를 보내 드려요.')).toBeTruthy()
    expect(sendButton().getAttribute('type')).toBe('submit')
    expect(document.activeElement).toBe(email())
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })

  it('로그인에서 넘어온 이메일을 채워 둔다', () => {
    openRequest('name@example.com')
    expect(email().value).toBe('name@example.com')
  })

  it.each([
    ['', '이메일을 입력해 주세요'],
    ['name@', '이메일 주소 형식을 확인해 주세요'],
  ])('"%s"이면 칸 아래에 "%s"를 보이고 보내지 않는다', async (value, message) => {
    const bodies = respondToRequest()
    const { user } = openRequest()
    await send(user, value)
    expect(errorOf(email())).toBe(message)
    expect(bodies).toEqual([])
  })

  it('쓴 그대로 보내고, 202면 가입 여부와 상관없이 같은 안내를 보이며 화면과 이메일이 남는다. 버튼 글자는 그대로다', async () => {
    const bodies = respondToRequest()
    const { user, router } = openRequest()
    await send(user, ' Name@Example.com ')
    expect((await screen.findByText(/가입된 이메일이면/)).closest('[role="status"]')!.textContent).toBe(sentNotice)
    expect(bodies).toEqual([{ email: ' Name@Example.com ' }])
    expect(email().value).toBe(' Name@Example.com ')
    expect(router.state.location.pathname).toBe('/password-reset')
    expect(sendButton().textContent).toBe('재설정 메일 보내기')
  })

  it('보내는 동안 버튼은 도는 표시로 누를 수 없고 이메일 칸은 읽기 전용이다', async () => {
    const answer = delayed()
    respondToRequest(answer.respond)
    const { user } = openRequest()
    await send(user)
    await answer.arrived
    expect(sendButton().getAttribute('aria-busy')).toBe('true')
    expect(email().readOnly).toBe(true)
    answer.answer(accepted())
    await vi.waitFor(() => expect(email().readOnly).toBe(false))
  })

  it('보낸 뒤 60초 동안은 버튼 위에 남은 초를 세며 다시 보낼 수 없고, 화면 읽기에는 처음과 끝에만 알린다', async () => {
    const bodies = respondToRequest()
    const { user } = openRequest()
    await sendAndHold(user)
    // 보낸 안내 말고 화면 읽기에 알리는 글. 남은 초의 줄은 알리지 않는다
    const spoken = () =>
      screen
        .getAllByRole('status')
        .map((status) => status.textContent)
        .filter((text) => !text.startsWith('가입된'))
    expect(spoken()).toEqual([waitReason(60)])
    expect(sendButton().getAttribute('aria-disabled')).toBe('true')
    await passSeconds(1)
    expect(lineAboveButton()).toBe(waitReason(59))
    expect(spoken()).toEqual([waitReason(60)])
    fireEvent.click(sendButton())
    await passSeconds(58)
    expect(lineAboveButton()).toBe(waitReason(1))
    expect(bodies).toHaveLength(1)
    await passSeconds(1)
    expect(screen.queryByText(/초 뒤에 다시 보낼 수 있어요/)).toBeNull()
    expect(spoken()).toEqual(['재설정 메일을 다시 보낼 수 있어요'])
    expect(sendButton().getAttribute('aria-disabled')).toBeNull()
    fireEvent.click(sendButton())
    await vi.waitFor(() => expect(bodies).toHaveLength(2))
    await vi.waitFor(() => expect(lineAboveButton()).toBe(waitReason(60)))
  })

  it('연결이 없으면 버튼 위에 "연결되면 메일을 보낼 수 있어요"이고 보내지 않는다', async () => {
    onTestFinished(watchConnection())
    const bodies = respondToRequest()
    const { user } = openRequest()
    act(() => goOffline())
    await send(user)
    expect(lineAboveButton()).toBe(offlineReason)
    expect(sendButton().getAttribute('aria-disabled')).toBe('true')
    expect(bodies).toEqual([])
    act(() => goOnline())
    expect(lineAboveButton()).toBeUndefined()
  })

  it('기다리는 동안 끊기면 남은 초를 먼저 보이고, 60초가 지나면 연결이 없다는 줄로 바꾼다', async () => {
    onTestFinished(watchConnection())
    respondToRequest()
    const { user } = openRequest()
    await sendAndHold(user)
    act(() => goOffline())
    expect(lineAboveButton()).toBe(waitReason(60))
    await passSeconds(60)
    expect(lineAboveButton()).toBe(offlineReason)
    act(() => goOnline())
  })

  it.each([
    ['서버 오류', () => problem(500, 'INTERNAL_ERROR'), failed],
    ['약속과 다른 200', () => HttpResponse.json({}), failed],
    ['응답 없음', () => HttpResponse.error(), lost],
  ])('%s면 버튼 위에 문구와 "다시 시도"를 보이고 기다림을 시작하지 않는다', async (_, response, text) => {
    onTestFinished(watchConnection())
    const answers = [response, accepted]
    const bodies = respondToRequest(() => answers.shift()!())
    const { user } = openRequest()
    await send(user)
    expect((await screen.findByRole('alert')).textContent).toBe(text)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '다시 시도' }))
    expect(screen.queryByText(/가입된 이메일이면/)).toBeNull()
    act(() => goOnline())
    expect(sendButton().getAttribute('aria-disabled')).toBeNull()
    await user.click(screen.getByRole('button', { name: '다시 시도' }))
    await vi.waitFor(() => expect(lineAboveButton()).toMatch(/초 뒤에 다시 보낼 수 있어요$/))
    expect(bodies).toHaveLength(2)
  })

  it('15초 동안 응답이 없으면 서버 오류와 같은 문구다', async () => {
    respondToRequest(delayed().respond)
    const { user } = openRequest()
    await user.click(email())
    await user.paste('name@example.com')
    holdClock()
    fireEvent.click(sendButton())
    await passTime(15_100)
    expect(screen.getByRole('alert').textContent).toBe(failed)
  })

  it('서버가 이메일 형식을 거부하면 칸 아래에 형식 오류를 보인다', async () => {
    respondToRequest(() =>
      problem(400, 'VALIDATION_FAILED', { fieldErrors: [{ field: 'email', code: 'INVALID', message: '' }] }),
    )
    const { user } = openRequest()
    await send(user)
    await vi.waitFor(() => expect(errorOf(email())).toBe('이메일 주소 형식을 확인해 주세요'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it.each([
    [390, 'auto'],
    [1280, 'visible'],
  ])('폭 %dpx에서 가입(A-03)과 같은 배치다', (width, overflowY) => {
    openRequest()
    setViewportWidth(width)
    expect(getComputedStyle(sendButton().parentElement!.previousElementSibling!).overflowY).toBe(overflowY)
  })
})
