import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { createMemoryRouter, Navigate, Outlet, useSearchParams, type RouteObject } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import NavigationLink from '../src/app/NavigationLink'
import ScreenMotion from '../src/app/ScreenMotion'
import { Eye } from '../src/components/icons'
import { Link } from '../src/components/Link'
import MonthNavigation from '../src/components/MonthNavigation'
import { useMovingNavigate } from '../src/components/useMovingNavigate'
import { installReducedMotion, installViewTransitions } from './support/viewTransition'
import { installMatchMedia } from './support/viewport'
import { readWebFile } from './support/webFile'

/*
 * 화면 전환의 방향(#771, guide 7.3). 주소가 바뀌는 이동은 react-router의 viewTransition으로 브라우저의 View Transitions를 열고,
 * 움직임의 모양은 <html data-screen-motion>을 보고 styles/screenMotion.css가 고른다. 여기서는 어느 이동에 전환을 열고 어떤
 * 움직임을 적는지 본다. 실제 브라우저의 모양과 누름은 e2e(motion.spec.ts)가 본다.
 */

const transactions = { label: '내역', to: '/transactions', icon: Eye }

/** 내역처럼 달이 없는 주소로 오면 주소에 달을 더해 바꿔 넣는다(REPLACE) */
function MonthScreen() {
  const [params] = useSearchParams()
  if (!params.has('month')) return <Navigate to="/months?month=2026-12" replace />
  return screenOf('달')
}

/** 달 넘기기(#772). 내역·달력처럼 주소의 달을 바꿔 넣고(REPLACE) 다음 달·앞 달 움직임을 적는다 */
function LedgerScreen() {
  const [params] = useSearchParams()
  const month = params.get('month') ?? ''
  const navigateMoving = useMovingNavigate()
  return screenOf(
    '장부',
    <MonthNavigation
      month={month}
      label={month}
      first="2026-01"
      last="2027-12"
      headingLevel={2}
      onMove={(to, months) => navigateMoving(`/ledger?month=${to}`, months > 0 ? 'month-next' : 'month-previous', { replace: true })}
    />,
  )
}

function screenOf(name: string, links: ReactNode = null) {
  return (
    <>
      <h1>{name}</h1>
      {links}
    </>
  )
}

const routes: RouteObject[] = [
  {
    element: (
      <>
        <ScreenMotion />
        <Outlet />
      </>
    ),
    children: [
      {
        path: '/home',
        element: screenOf(
          '홈',
          <>
            <Link to="/transactions" motion="tab">
              내역 탭
            </Link>
            <NavigationLink item={transactions} current={false} className="tab">
              하단 탭의 내역
            </NavigationLink>
            <Link to="/accounts">계좌</Link>
            <Link to="/months" motion="tab">
              달 탭
            </Link>
            <Link to="/ledger?month=2026-12" motion="tab">
              장부 탭
            </Link>
          </>,
        ),
      },
      {
        path: '/transactions',
        element: screenOf(
          '내역',
          <>
            <Link to="/home" motion="tab">
              홈 탭
            </Link>
            <Link to="/transactions/7" motion="forward">
              거래 7
            </Link>
          </>,
        ),
      },
      { path: '/transactions/:id', element: screenOf('거래 상세') },
      { path: '/accounts', element: screenOf('계좌 화면') },
      { path: '/months', element: <MonthScreen /> },
      { path: '/ledger', element: <LedgerScreen /> },
    ],
  },
]

function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

const link = (name: string) => screen.getByRole('link', { name })
const shown = (name: string) => screen.findByRole('heading', { level: 1, name })
const marked = () => document.documentElement.dataset.screenMotion
const moving = () => document.documentElement.dataset.screenMoving
const monthButton = (name: '이전 달' | '다음 달') => screen.getByRole('button', { name })
const monthShown = (month: string) => screen.findByRole('heading', { level: 2, name: month })

/** 전환을 연 때(앞 화면을 찍기 전) <html data-screen-moving>의 값. 무엇을 찍을지 CSS가 이것으로 고른다 */
function recordMoving() {
  const values: string[] = []
  const observer = new MutationObserver(() => {
    if (moving() !== undefined) values.push(moving()!)
  })
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-screen-moving'] })
  onTestFinished(() => observer.disconnect())
  return values
}

async function back(router: ReturnType<typeof open>, name: string) {
  await act(() => router.navigate(-1))
  await shown(name)
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

describe('View Transitions가 없는 브라우저', () => {
  it('탭 이동, 줄 열기, 뒤로 가기가 전환 없이 바로 바뀌고 기능은 같다', async () => {
    expect(document.startViewTransition).toBeUndefined()
    const router = open('/home')

    fireEvent.click(link('내역 탭'))
    await shown('내역')
    fireEvent.click(link('거래 7'))
    await shown('거래 상세')
    await back(router, '내역')

    expect(router.state.location.pathname).toBe('/transactions')
    expect(marked()).toBeUndefined()
  })

  it('달 넘기기도 바로 바뀌고, 빠르게 거듭 누르면 누른 만큼 옮긴다', async () => {
    const router = open('/ledger?month=2026-12')

    fireEvent.click(monthButton('다음 달'))
    fireEvent.click(monthButton('다음 달'))
    await monthShown('2027-02')
    fireEvent.click(monthButton('이전 달'))
    await monthShown('2027-01')

    expect(router.state.historyAction).toBe('REPLACE')
    expect(marked()).toBeUndefined()
    expect(moving()).toBeUndefined()
  })
})

describe('View Transitions가 있는 브라우저', () => {
  it('탭 이동은 전환을 열어 탭 움직임으로 그리고, 끝나면 표시를 지운다', async () => {
    const { start, motions, movingAtStart } = installViewTransitions()
    open('/home')

    fireEvent.click(link('내역 탭'))
    await shown('내역')

    expect(start).toHaveBeenCalledTimes(1)
    // 앞 화면을 찍기 전에 붙어 뿌리 대신 화면 칸만 찍는다(누름이 막히지 않는다)
    expect(movingAtStart).toEqual([true])
    await waitFor(() => expect(motions).toEqual(['tab']))
    await waitFor(() => expect(marked()).toBeUndefined())
    expect(moving()).toBeUndefined()
  })

  it('하단 탭과 사이드바의 항목(NavigationLink)은 탭 움직임이다', async () => {
    const { motions } = installViewTransitions()
    open('/home')

    fireEvent.click(link('하단 탭의 내역'))
    await shown('내역')

    await waitFor(() => expect(motions).toEqual(['tab']))
  })

  it('줄을 열면 앞으로, 뒤로 가면 거꾸로, 다시 앞으로 가면 앞으로 돈다(브라우저·기기의 뒤로·앞으로)', async () => {
    const { motions } = installViewTransitions()
    const router = open('/transactions')

    fireEvent.click(link('거래 7'))
    await shown('거래 상세')
    await back(router, '내역')
    await act(() => router.navigate(1))
    await shown('거래 상세')

    await waitFor(() => expect(motions).toEqual(['forward', 'back', 'forward']))
  })

  it('탭 이동에서 뒤로 가면 다시 탭 움직임이다', async () => {
    const { motions } = installViewTransitions()
    const router = open('/home')

    fireEvent.click(link('내역 탭'))
    await shown('내역')
    await back(router, '홈')

    await waitFor(() => expect(motions).toEqual(['tab', 'tab']))
  })

  it('움직임 없이 온 화면에서 뒤로 가면 라우터가 전환을 열어도 움직이지 않는다', async () => {
    const { start, motions } = installViewTransitions()
    const router = open('/home')
    fireEvent.click(link('내역 탭'))
    await shown('내역')
    await back(router, '홈')

    fireEvent.click(link('계좌'))
    await shown('계좌 화면')
    expect(start).toHaveBeenCalledTimes(2)
    // 홈은 전환을 연 이동의 출발지였으므로 라우터는 홈으로 돌아가는 뒤로 가기에 전환을 연다
    await back(router, '홈')

    await waitFor(() => expect(motions).toEqual(['tab', 'tab', 'none']))
  })

  it('브라우저가 스스로 넘기는 움직임을 보인 뒤로 가기(hasUAVisualTransition)는 움직이지 않는다', async () => {
    const { motions } = installViewTransitions()
    const router = open('/transactions')
    fireEvent.click(link('거래 7'))
    await shown('거래 상세')

    const swiped = new PopStateEvent('popstate')
    Object.defineProperty(swiped, 'hasUAVisualTransition', { value: true })
    window.dispatchEvent(swiped)
    await back(router, '내역')

    await waitFor(() => expect(motions).toEqual(['forward', 'none']))
  })

  it('옮겨 간 화면이 주소를 고쳐 바꿔 넣어도(내역이 달을 더함) 움직임을 이어 가고, 뒤로 가면 거꾸로 돈다', async () => {
    const { motions } = installViewTransitions()
    const marks: (string | undefined)[] = []
    const observer = new MutationObserver(() => marks.push(marked()))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-screen-motion'] })
    onTestFinished(() => observer.disconnect())
    const router = open('/home')

    fireEvent.click(link('달 탭'))
    await shown('달')
    expect(router.state.location.search).toBe('?month=2026-12')
    await waitFor(() => expect(marked()).toBeUndefined())
    await back(router, '홈')

    await waitFor(() => expect(motions).toEqual(['tab', 'tab']))
    // 전환이 도는 동안 표시가 none으로 바뀌면 그 순간 움직임이 끊긴다
    expect(marks.filter((mark) => mark !== undefined)).not.toContain('none')
  })

  it('넓은 화면에서도 같은 표시를 적는다(모양은 CSS가 폭으로 고른다)', async () => {
    installMatchMedia(1280)
    const { motions } = installViewTransitions()
    open('/transactions')

    fireEvent.click(link('거래 7'))
    await shown('거래 상세')

    await waitFor(() => expect(motions).toEqual(['forward']))
  })

  it('달 넘기기는 다음 달과 앞 달을 반대 움직임으로 그리고, 화면 칸 대신 달만 찍는다(#772)', async () => {
    const { motions } = installViewTransitions()
    const opened = recordMoving()
    open('/ledger?month=2026-12')

    fireEvent.click(monthButton('다음 달'))
    await monthShown('2027-01')
    await waitFor(() => expect(motions).toEqual(['month-next']))
    fireEvent.click(monthButton('이전 달'))
    await monthShown('2026-12')

    await waitFor(() => expect(motions).toEqual(['month-next', 'month-previous']))
    expect(opened).toEqual(['month-next', 'month-previous'])
    await waitFor(() => expect(moving()).toBeUndefined())
  })

  it('움직이는 중에 거듭 눌러도 마지막에 누른 달에서 멈춘다(#772)', async () => {
    const { motions } = installViewTransitions()
    open('/ledger?month=2026-12')

    fireEvent.click(monthButton('다음 달'))
    fireEvent.click(monthButton('다음 달'))
    fireEvent.click(monthButton('다음 달'))
    fireEvent.click(monthButton('이전 달'))

    await monthShown('2027-02')
    await waitFor(() => expect(motions.at(-1)).toBe('month-previous'))
    await waitFor(() => expect(moving()).toBeUndefined())
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('2027-02')
  })

  it('달을 넘긴 뒤 뒤로 가면 그 화면에 올 때의 움직임을 거꾸로 돈다(달 넘기기는 방문 기록을 쌓지 않는다)', async () => {
    const { motions } = installViewTransitions()
    const router = open('/home')

    fireEvent.click(link('장부 탭'))
    await shown('장부')
    fireEvent.click(monthButton('다음 달'))
    await monthShown('2027-01')
    await waitFor(() => expect(motions).toEqual(['tab', 'month-next']))
    await back(router, '홈')

    await waitFor(() => expect(motions).toEqual(['tab', 'month-next', 'tab']))
  })
})

describe('움직임 줄이기', () => {
  it('켠 기기는 전환을 열지 않고 바로 바뀐다', async () => {
    const { start } = installViewTransitions()
    installReducedMotion()
    const router = open('/home')

    fireEvent.click(link('내역 탭'))
    await shown('내역')
    fireEvent.click(link('거래 7'))
    await shown('거래 상세')
    await back(router, '내역')

    expect(start).not.toHaveBeenCalled()
  })

  it('켠 기기는 달 넘기기에도 전환을 열지 않고 바로 바뀐다', async () => {
    const { start } = installViewTransitions()
    installReducedMotion()
    open('/ledger?month=2026-12')

    fireEvent.click(monthButton('다음 달'))
    await monthShown('2027-01')

    expect(start).not.toHaveBeenCalled()
  })

  it('켠 뒤의 뒤로 가기는 라우터가 전환을 열어도 움직이지 않는다', async () => {
    const { motions } = installViewTransitions()
    const router = open('/home')
    fireEvent.click(link('내역 탭'))
    await shown('내역')

    installReducedMotion()
    await back(router, '홈')

    await waitFor(() => expect(motions).toEqual(['tab', 'none']))
  })
})

/*
 * 화면 전환 코드(app/ScreenMotion)는 첫 화면 JS 밖의 조각이고 첫 그림 뒤에 받는다(#806, app/ScreenMotionLoader).
 * 받기를 늦추려고 그 조각의 import를 잡아 둔다. 앱 모듈은 새로 불러오고(조각이 늦게 와도 같은 판의 모듈과 이어지게) 그것으로 주소를 만든다.
 */
describe('화면 전환 코드를 받기 전(#806)', () => {
  afterEach(() => vi.doUnmock('../src/app/ScreenMotion'))

  /** 화면 전환 코드를 잡아 둔 채 앱을 연다. `arrive`를 부르면 그 코드가 온다 */
  async function openBeforeArrival(path: string) {
    const arrival = Promise.withResolvers<void>()
    vi.resetModules()
    vi.doMock('../src/app/ScreenMotion', async (importOriginal) => {
      await arrival.promise
      return importOriginal()
    })
    const { default: ScreenMotionLoader } = await import('../src/app/ScreenMotionLoader')
    const { Link: FreshLink } = await import('../src/components/Link')
    const { useMovingNavigate: useFreshMovingNavigate } = await import('../src/components/useMovingNavigate')

    function Ledger() {
      const [params] = useSearchParams()
      const month = params.get('month') ?? ''
      const navigateMoving = useFreshMovingNavigate()
      const onMove = (to: string, months: number) =>
        navigateMoving(`/ledger?month=${to}`, months > 0 ? 'month-next' : 'month-previous', { replace: true })
      return screenOf(
        '장부',
        <MonthNavigation month={month} label={month} first="2026-01" last="2027-12" headingLevel={2} onMove={onMove} />,
      )
    }
    const freshRoutes: RouteObject[] = [
      {
        element: (
          <>
            <ScreenMotionLoader />
            <Outlet />
          </>
        ),
        children: [
          {
            path: '/home',
            element: screenOf(
              '홈',
              <>
                <FreshLink to="/transactions" motion="tab">
                  내역 탭
                </FreshLink>
                <FreshLink to="/ledger?month=2026-12" motion="tab">
                  장부 탭
                </FreshLink>
              </>,
            ),
          },
          {
            path: '/transactions',
            element: screenOf(
              '내역',
              <FreshLink to="/home" motion="tab">
                홈 탭
              </FreshLink>,
            ),
          },
          { path: '/ledger', element: <Ledger /> },
        ],
      },
    ]
    const router = createMemoryRouter(freshRoutes, { initialEntries: [path] })
    render(<RouterProvider router={router} />)
    return {
      router,
      arrive: async () => {
        arrival.resolve()
        await waitFor(() => expect(ready()).toBe(true))
      },
    }
  }

  const ready = () => document.documentElement.hasAttribute('data-screen-motion-ready')

  it('받기 전의 탭 이동과 달 넘기기는 전환을 열지 않고 바로 바뀐다', async () => {
    const { start } = installViewTransitions()
    await openBeforeArrival('/home')
    await shown('홈')

    fireEvent.click(link('내역 탭'))
    await shown('내역')
    fireEvent.click(link('홈 탭'))
    await shown('홈')
    fireEvent.click(link('장부 탭'))
    await shown('장부')
    fireEvent.click(monthButton('다음 달'))
    await monthShown('2027-01')

    expect(start).not.toHaveBeenCalled()
    expect(ready()).toBe(false)
    expect(marked()).toBeUndefined()
    expect(moving()).toBeUndefined()
  })

  // 라우터는 앞서 전환으로 오간 주소 짝을 탭(sessionStorage)에 남겨 새로고침 뒤에도 그 뒤로 가기에 전환을 연다.
  // 받기 전에는 표시(data-screen-moving)를 달 것이 없으므로 CSS가 뿌리를 찍지 않는다(위 '화면 전환의 CSS')
  it('받기 전에 라우터가 뒤로 가기에 연 전환은 표시 없이 열리고 뿌리를 찍지 않는 상태다', async () => {
    sessionStorage.setItem('remix-router-transitions', JSON.stringify({ '/home': ['/transactions'] }))
    const { start, movingAtStart } = installViewTransitions()
    const { router } = await openBeforeArrival('/home')
    await shown('홈')

    fireEvent.click(link('내역 탭'))
    await shown('내역')
    expect(start).not.toHaveBeenCalled()
    await back(router, '홈')

    expect(start).toHaveBeenCalledTimes(1)
    expect(movingAtStart).toEqual([false])
    expect(ready()).toBe(false)
    expect(marked()).toBeUndefined()
  })

  it('받으면 첫 그림 뒤에 그리고, 그 뒤의 이동부터 전환을 연다', async () => {
    const { start, motions } = installViewTransitions()
    const { arrive } = await openBeforeArrival('/home')
    await shown('홈')
    fireEvent.click(link('내역 탭'))
    await shown('내역')
    expect(ready()).toBe(false)

    await arrive()
    fireEvent.click(link('홈 탭'))
    await shown('홈')

    expect(start).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(motions).toEqual(['tab']))
  })

  it('받지 못하면 바로 바뀌는 채로 두고, 다음 이동 때 다시 받는다', async () => {
    let fails = 1
    const { start } = installViewTransitions()
    vi.resetModules()
    vi.doMock('../src/app/ScreenMotion', async (importOriginal) => {
      if (fails-- > 0) throw new Error('연결 없음')
      return importOriginal()
    })
    const { default: ScreenMotionLoader } = await import('../src/app/ScreenMotionLoader')
    const { Link: FreshLink } = await import('../src/components/Link')
    const router = createMemoryRouter(
      [
        {
          element: (
            <>
              <ScreenMotionLoader />
              <Outlet />
            </>
          ),
          children: [
            { path: '/home', element: screenOf('홈', <FreshLink to="/transactions" motion="tab">내역 탭</FreshLink>) },
            { path: '/transactions', element: screenOf('내역', <FreshLink to="/home" motion="tab">홈 탭</FreshLink>) },
          ],
        },
      ],
      { initialEntries: ['/home'] },
    )
    render(<RouterProvider router={router} />)
    await shown('홈')
    await act(() => vi.dynamicImportSettled())
    expect(ready()).toBe(false)

    fireEvent.click(link('내역 탭'))
    await shown('내역')
    expect(start).not.toHaveBeenCalled()
    await waitFor(() => expect(ready()).toBe(true))
  })

  it('그린 동안 <html data-screen-motion-ready>를 달고, 빠지면 뗀다', () => {
    const { unmount } = render(
      <RouterProvider router={createMemoryRouter([{ path: '/home', element: <ScreenMotion /> }], { initialEntries: ['/home'] })} />,
    )
    expect(ready()).toBe(true)
    unmount()
    expect(ready()).toBe(false)
  })
})

describe('뒤로 돌아온 화면의 초점', () => {
  it('줄을 열었다가 뒤로 오면 연 줄에 초점이 돌아온다(휴대폰 폭은 목록이 다시 그려진다)', async () => {
    const router = open('/transactions')
    link('거래 7').focus()
    fireEvent.click(link('거래 7'))
    await shown('거래 상세')
    expect(document.activeElement).toBe(document.body)

    await back(router, '내역')

    expect(document.activeElement).toBe(link('거래 7'))
  })

  it('전환이 있어도 같다', async () => {
    installViewTransitions()
    const router = open('/transactions')
    fireEvent.click(link('거래 7'))
    await shown('거래 상세')

    await back(router, '내역')

    await waitFor(() => expect(document.activeElement).toBe(link('거래 7')))
  })

  it('탭 이동에서 뒤로 오면 초점을 옮기지 않는다', async () => {
    const router = open('/home')
    fireEvent.click(link('내역 탭'))
    await shown('내역')

    await back(router, '홈')

    expect(document.activeElement).toBe(document.body)
  })
})

describe('화면 전환의 CSS(styles/screenMotion.css)', () => {
  const css = readWebFile('src/styles/screenMotion.css')

  it('시간과 곡선은 움직임 토큰만 쓴다(guide 7.7)', () => {
    expect(css).not.toMatch(/\d(ms|s)\b/)
    expect(css).toMatch(/var\(--motion-fast\)/)
    expect(css).toMatch(/var\(--motion-base\)/)
    expect(css).toMatch(/var\(--motion-shift\)/)
  })

  // 이름이 붙은 요소(찍힌 요소)는 전환이 도는 동안 두 엔진 모두 누름을 받지 않는다. 뿌리를 찍으면 모든 누름이 뿌리로 간다.
  // 화면 전환 코드를 받기 전(표시를 달 것이 없을 때) 라우터가 뒤로 가기에 연 전환도 뿌리를 찍지 않는다(#806)
  it('전환 중에도 누름이 지금 화면에 닿는다(guide 7.2): 앞 화면 칸만 찍고 새 화면과 하단 탭은 찍지 않는다', () => {
    expect(css).toMatch(/:root::view-transition\s*\{\s*pointer-events:\s*none;?\s*\}/)
    expect(css).toMatch(/:root\[data-screen-moving\],\s*:root:not\(\[data-screen-motion-ready\]\)\s*\{\s*view-transition-name:\s*none;?\s*\}/)
    const layout = readWebFile('src/app/AppLayout.module.css')
    expect(layout).toMatch(
      /:global\(:root\[data-screen-moving\]:not\(\[data-screen-motion\], \[data-screen-moving\^='month'\]\)\) \.screen\s*\{\s*view-transition-name:\s*screen-from;/,
    )
    expect(layout.match(/view-transition-name/g)).toHaveLength(1)
    expect(css).not.toMatch(/screen-to/)
    expect(readWebFile('src/app/TabBar.module.css')).not.toMatch(/view-transition-name/)
  })

  it('새 화면은 살아 있는 화면 칸이 움직인다. 시간과 곡선은 움직임 토큰만 쓴다', () => {
    const layout = readWebFile('src/app/AppLayout.module.css')
    expect(layout).not.toMatch(/\d(ms|s)\b/)
    expect(layout).toMatch(
      /:global\(:root\[data-screen-motion='forward'\]\) \.screen\s*\{\s*animation:\s*var\(--motion-base\) var\(--motion-ease-enter\) both/,
    )
  })

  // 찍힌 요소는 전환이 도는 동안 누름을 받지 않는다. 움직이는 중에 다시 누를 앞 달·다음 달 버튼은 찍지 않는다(architect #772)
  it('달 넘기기는 달 이름과 그 달 내용만 찍고 같은 방향으로 민다. 버튼은 찍지 않는다(#772, 통계 #815)', () => {
    const month = readWebFile('src/components/MonthNavigation.module.css')
    expect(month).toMatch(/:global\(:root\[data-screen-moving\^='month'\]:not\(\[data-screen-motion\]\)\) \.month\s*\{\s*view-transition-name:\s*month-label;/)
    expect(month).toMatch(/:global\(:root\[data-screen-moving\^='month'\]:not\(\[data-screen-motion\]\)\) \.monthBody\s*\{\s*view-transition-name:\s*month-body;/)
    expect(month.match(/view-transition-name/g)).toHaveLength(2)
    expect(month).not.toMatch(/\d(ms|s|px)\b/)
    // 다음 달은 오른쪽(끝)에서, 앞 달은 왼쪽(처음)에서 들어오고 앞 달 그림은 같은 쪽으로 밀려 나간다
    expect(month).toMatch(/='month-next'\]\) \.monthBody\s*\{\s*animation:\s*var\(--motion-base\) var\(--motion-ease-enter\) both month-enter-from-end;/)
    expect(month).toMatch(/='month-previous'\]\) \.monthBody\s*\{\s*animation:\s*var\(--motion-base\) var\(--motion-ease-enter\) both month-enter-from-start;/)
    expect(css).toMatch(/='month-next'\]::view-transition-old\(month-body\)\s*\{\s*animation:\s*var\(--motion-fast\) var\(--motion-ease-enter\) both screen-leave-to-start;/)
    expect(css).toMatch(/='month-previous'\]::view-transition-old\(month-body\)\s*\{\s*animation:\s*var\(--motion-fast\) var\(--motion-ease-enter\) both screen-leave-to-end;/)
    const screens = ['transactions/TransactionList', 'transactions/CalendarPage', 'stats/MonthlyStats'].map((name) => `src/features/${name}.module.css`)
    for (const screenCss of screens) {
      expect(readWebFile(screenCss)).toContain("composes: monthBody from '../../components/MonthNavigation.module.css'")
      expect(readWebFile(screenCss)).not.toMatch(/view-transition-name/)
    }
  })

  // 목록을 내린 채 달을 넘기면 상단 바 밑으로 지나간 앞 달 그림이 상단 바를 덮는다(#817). 다른 전환은 앞 화면 그림에 상단 바가 있어 위를 자르지 않는다.
  // 실제로 상단 바가 깨끗한지는 e2e(motion.spec.ts)가 전환 중의 상단 바를 찍어 본다
  it('휴대폰 폭의 그림 층은 하단 탭만큼 아래를 자르고, 달 넘기기만 상단 바만큼 위도 자른다(#814, #817)', () => {
    const layout = readWebFile('src/app/AppLayout.module.css')
    const phone = layout.slice(layout.indexOf('@media (width < 1024px)'), layout.indexOf('@keyframes enter-from-end'))
    expect(phone).toMatch(/\n {2}:root:has\(\.withTabs\)::view-transition\s*\{\s*clip-path:\s*inset\(0 0 calc\(var\(--size-tabbar\) \+ env\(safe-area-inset-bottom\)\)\);/)
    expect(phone).toMatch(
      /\n {2}:root\[data-screen-moving\^='month'\]:has\(\.withTabs\)::view-transition\s*\{\s*clip-path:\s*inset\(\s*calc\(var\(--size-topbar\) \+ env\(safe-area-inset-top\)\) 0 calc\(var\(--size-tabbar\) \+ env\(safe-area-inset-bottom\)\)\s*\);/,
    )
    expect(layout.match(/::view-transition\s*\{/g)).toHaveLength(2)
  })

  it('앱이 처음 읽는 전역 CSS다', () => {
    expect(readWebFile('src/main.tsx')).toContain("import './styles/screenMotion.css'")
  })
})
