import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectiveDateText, privacyDocument, termsDocument } from '../src/features/legal/legalDocuments'
import { accountOf, startAccounts, type Accounts } from './support/accounts'
import { startBackend, type Backend } from './support/backend'
import { startMockServer } from './support/mockServer'
import { openApp } from './support/openApp'
import { problem } from './support/problem'
import { installMatchMedia, resetViewport, setViewportWidth } from './support/viewport'

const server = startMockServer()
let backend: Backend
let accounts: Accounts

beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn())
  backend = startBackend(server)
  accounts = startAccounts(server, backend)
  // 이미 계좌가 있는 사용자다. 들어올 때 첫 실행 안내로 가지 않는다(WelcomeEntry.test)
  accounts.items = [accountOf('통장', 'BANK', 0)]
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  resetViewport()
  vi.unstubAllGlobals()
})

async function open(path: string, width = 390) {
  installMatchMedia(width)
  const opened = await openApp(path)
  setViewportWidth(width)
  return opened
}

const title = (name: string) => screen.findByRole('heading', { level: 1, name })
/** 문서 화면은 따로 싣는다. 받는 동안의 틀(제목)이 아니라 문서가 그려질 때까지 기다린다 */
async function shown(name: string) {
  await title(name)
  return screen.findByRole('article')
}
const article = () => screen.getByRole('article')
const sectionHeadings = () =>
  within(article())
    .queryAllByRole('heading', { level: 2 })
    .map((heading) => heading.textContent)

describe('시행일(A-08 (2), A-09 (2))', () => {
  it('버전(시행일 YYYY-MM-DD)에서 만든다. 올해여도 연도를 붙이고 월과 일 앞에 0을 두지 않는다(작성자 판단 25)', () => {
    expect(effectiveDateText('2026-12-01')).toBe('시행일 2026년 12월 1일')
    expect(effectiveDateText('2027-01-09')).toBe('시행일 2027년 1월 9일')
  })

  it('두 문서의 버전은 지금 2026-12-01이다. 서버 local 프로파일과 e2e가 쓰는 값과 같다(planner #511)', () => {
    expect(termsDocument.version).toBe('2026-12-01')
    expect(privacyDocument.version).toBe('2026-12-01')
  })
})

describe('로그인하지 않고 연 이용약관(A-08)', () => {
  it('공통 틀 없이 "뒤로"와 제목, 시행일, 약관 자리 한 줄이 보인다', async () => {
    await open('/terms')
    await shown('이용약관')
    const heading = screen.getByRole('heading', { level: 1, name: '이용약관' })
    expect(within(screen.getByRole('banner')).getByRole('button', { name: '뒤로' })).toBeTruthy()
    expect(screen.getByRole('banner').contains(heading)).toBe(true)
    expect(screen.queryByRole('navigation', { name: '주 메뉴' })).toBeNull()
    expect(within(article()).getByText('시행일 2026년 12월 1일')).toBeTruthy()
    // 본문은 공개 준비 때 따로 정한다(planner #511). 조 제목 없이 한 줄만 둔다
    expect(sectionHeadings()).toEqual([])
    expect(article().textContent).toBe('시행일 2026년 12월 1일약관 내용이 정해지면 채워요')
  })

  it('앞서 본 화면이 없으면 "뒤로"는 로그인 화면으로 간다(소개 A-01이 아직 없다)', async () => {
    const { router, user } = await open('/terms')
    await shown('이용약관')
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(await title('로그인')).toBeTruthy()
    expect(router.state.location.pathname).toBe('/login')
  })

  it('서버에 확인하지 못해도(연결 없음, 서버 오류) 앱에 든 문서라 그대로 보인다', async () => {
    backend.refreshResponse = () => problem(500, 'INTERNAL_ERROR')
    await open('/terms')
    await shown('이용약관')
    expect(within(article()).getByText('약관 내용이 정해지면 채워요')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull()
  })

  it('문서를 서버에서 받지 않는다. 로그인 확인 말고 보내는 요청이 없다', async () => {
    await open('/privacy')
    await shown('개인정보 처리방침')
    expect(backend.requests.refresh).toHaveLength(1)
    expect(backend.requests.me).toHaveLength(0)
    expect(backend.requests.accounts).toHaveLength(0)
  })

  it('넓은 화면은 상단 바와 글을 640px 열로 가운데에 모은다', async () => {
    await open('/terms', 1280)
    await shown('이용약관')
    const main = screen.getByRole('main')
    expect(main.contains(article())).toBe(true)
    expect(getComputedStyle(main).getPropertyValue('--content-width')).toBe('var(--width-content-narrow)')
    expect(getComputedStyle(screen.getByRole('banner')).getPropertyValue('--content-width')).toBe(
      'var(--width-content-narrow)',
    )
  })
})

describe('개인정보 처리방침(A-09)', () => {
  it('조마다 제목(h2)을 두고, 정하지 않은 조는 "정해지면 채워요"로 둔다', async () => {
    await open('/privacy')
    await shown('개인정보 처리방침')
    expect(within(article()).getByText('시행일 2026년 12월 1일')).toBeTruthy()
    expect(sectionHeadings()).toEqual([
      '제1조 (처리하는 개인정보)',
      '제2조 (처리 목적)',
      '제3조 (보관 기간과 파기)',
      '제4조 (제3자 제공)',
      '제5조 (처리 위탁)',
      '제6조 (안전 조치)',
      '제7조 (정보주체의 권리와 행사 방법)',
      '제8조 (개인정보 보호책임자)',
    ])
    const blanks = ['제2조 (처리 목적)', '제4조 (제3자 제공)', '제7조 (정보주체의 권리와 행사 방법)']
    for (const blank of blanks) expect(sectionText(blank)).toBe('정해지면 채워요')
    // 위탁은 Oracle Cloud(춘천 리전)만 적고 서버 주소·계정 정보는 적지 않는다(owner 2026-12-02, #102)
    expect(sectionText('제5조 (처리 위탁)')).toBe('Oracle Cloud(춘천 리전): 서버 운영과 백업 보관')
    // 운영자·보호책임자·문의 창구는 웹 공개 전(#524)까지 눈에 띄는 자리표시로 둔다
    expect(sectionText('제8조 (개인정보 보호책임자)')).toBe(
      '운영자(개인정보처리자): [웹 공개 전에 정함]개인정보 보호책임자: [웹 공개 전에 정함]문의 창구: [웹 공개 전에 정함]',
    )
  })

  it('보관 기간은 정한 값만 적는다(#23): 탈퇴 30일, 접근 기록 14일, 보안 감사 기록 14일, 재설정 링크 1일, 삭제 기록 40일, 백업 35일', async () => {
    await open('/privacy')
    await shown('개인정보 처리방침')
    const items = within(section('제3조 (보관 기간과 파기)'))
      .getAllByRole('listitem')
      .map((item) => item.textContent)
    expect(items).toEqual([
      '계정 정보와 혼자 쓰는 장부의 내용: 회원 탈퇴를 신청하고 30일이 지나면 모두 지워요. 그 전에 로그인하면 탈퇴가 취소돼요.',
      '약관 동의 기록: 계정을 지울 때 함께 지워요.',
      '접근 기록: 14일 동안 보관하고 지워요.',
      '보안 감사 기록(IP 주소 포함): 운영 데이터베이스에서는 14일 동안 보관하고 지워요. 지운 뒤에도 백업에는 최대 35일 동안 남아요.',
      '비밀번호 재설정 링크: 쓰였거나 만료된 링크는 만료 뒤 1일 안에 지워요.',
      '삭제 기록(지운 대상의 식별 번호·종류·시각): 40일 동안 보관하고 지워요.',
      '백업: 매일 백업 7개와 매주 백업 4개를 두고, 가장 오래된 백업은 35일이에요. 지우거나 탈퇴한 뒤에도 백업에는 최대 35일 동안 남아요.',
    ])
  })

  it('만 14세 미만은 가입할 수 없다고 적는다(owner 2026-12-02, #102)', async () => {
    await open('/privacy')
    await shown('개인정보 처리방침')
    expect(section('제1조 (처리하는 개인정보)').textContent).toContain('만 14세 미만은 가입할 수 없어요.')
  })

  it('보안 감사 기록의 이메일은 구현대로 원문 대신 해시값(키 없는 SHA-256)이라고 적는다(#600)', async () => {
    await open('/privacy')
    await shown('개인정보 처리방침')
    const audit = within(section('제1조 (처리하는 개인정보)'))
      .getAllByRole('listitem')
      .map((item) => item.textContent ?? '')
      .filter((text) => text.startsWith('보안 감사 기록:'))
    expect(audit).toHaveLength(1)
    expect(audit[0]).toContain('이메일은 원문 대신 해시값(SHA-256)으로 남겨요.')
    // 키 없는 해시는 이메일을 아는 사람이 맞춰 볼 수 있어 "알아볼 수 없게"라고 쓰지 않는다
    expect(audit[0]).not.toContain('알아볼 수 없게')
  })

  it('기기에 남는 최근 31일 내역은 서버가 모으는 것이 아니라고 따로 적는다(planner #511 3d)', async () => {
    await open('/privacy')
    await shown('개인정보 처리방침')
    const deviceOnly =
      '이 기기에 남는 내역은 서버가 모으는 것이 아니에요. 오늘을 포함한 지난 31일 내역을 이 기기의 브라우저 저장소에만 두고, 로그아웃하면 지워요.'
    expect(within(section('제3조 (보관 기간과 파기)')).getByText(deviceOnly)).toBeTruthy()
  })

  it('처리하는 개인정보에 비밀번호 원문, 카드번호, 계좌번호가 없다', async () => {
    await open('/privacy')
    await shown('개인정보 처리방침')
    const text = section('제1조 (처리하는 개인정보)').textContent
    expect(text).toContain('이메일, 비밀번호, 표시 이름')
    expect(text).toContain('IP 주소')
    expect(text).not.toMatch(/카드번호|계좌번호/)
  })

  it('조 제목은 16px 굵게, 본문은 16px, 시행일은 14px 보조 글자다', async () => {
    await open('/privacy')
    await shown('개인정보 처리방침')
    const heading = within(article()).getByRole('heading', { level: 2, name: '제2조 (처리 목적)' })
    expect(getComputedStyle(heading).font).toBe('var(--text-body-strong)')
    expect(getComputedStyle(heading.nextElementSibling!).font).toBe('var(--text-body)')
    const date = within(article()).getByText('시행일 2026년 12월 1일')
    expect(getComputedStyle(date).font).toBe('var(--text-secondary)')
    expect(getComputedStyle(date).color).toBe('var(--color-text-secondary)')
    expect(getComputedStyle(article()).maxWidth).toBe('var(--width-content-narrow)')
  })
})

describe('로그인한 상태로 연 문서', () => {
  beforeEach(() => {
    backend.cookieUser = 'user-1'
  })

  it.each([
    ['/terms', '이용약관'],
    ['/privacy', '개인정보 처리방침'],
  ])('%s는 공통 틀(하위 화면 상단 바, 하단 탭) 안에 같은 내용을 보인다', async (path, name) => {
    await open(path)
    await shown(name)
    expect(screen.getByRole('navigation', { name: '주 메뉴' })).toBeTruthy()
    expect(within(article()).getByText('시행일 2026년 12월 1일')).toBeTruthy()
  })

  it('앞서 본 화면이 없으면 "뒤로"는 더보기로 간다', async () => {
    const { router, user } = await open('/privacy')
    await shown('개인정보 처리방침')
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(await title('더보기')).toBeTruthy()
    expect(router.state.location.pathname).toBe('/more')
  })
})

function section(name: string): HTMLElement {
  const heading = within(article()).getByRole('heading', { level: 2, name })
  return heading.closest('section')!
}

function sectionText(name: string): string {
  const heading = within(article()).getByRole('heading', { level: 2, name })
  return [...section(name).children]
    .filter((child) => child !== heading)
    .map((child) => child.textContent)
    .join('')
}
