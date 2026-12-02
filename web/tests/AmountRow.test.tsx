import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Amount from '../src/components/Amount'
import AmountRow, { AmountRowSkeleton } from '../src/components/AmountRow'
import { AmountRowButton, AmountRowLink } from '../src/components/AmountRowPress'
import { CaretDown } from '../src/components/icons'
import { readCssRule } from './support/cssRule'

const styleOf = (element: Element) => getComputedStyle(element)

afterEach(cleanup)

function renderRow(props: Partial<Parameters<typeof AmountRow>[0]> = {}) {
  const { container } = render(
    <AmountRow name="모든 계좌 합계" amount={<Amount kind="balance" value={3682600} />} {...props} />,
  )
  const row = container.firstElementChild!
  const [name, amount] = row.children
  return { row, name, amount }
}

describe('이름·금액 줄 AmountRow (C-1, #496)', () => {
  it('기본은 문단(p) 하나에 [이름 … 금액]이고, 이름은 본문, 금액은 굵은 본문으로 오른쪽 끝에 붙는다', () => {
    const { row, name, amount } = renderRow()
    expect(row.tagName).toBe('P')
    expect(row.textContent).toBe('모든 계좌 합계3,682,600원')
    expect(styleOf(row).margin).toBe('0px')
    expect(styleOf(name).font).toBe('var(--text-body)')
    expect(styleOf(amount).font).toBe('var(--text-body-strong)')
    expect(styleOf(amount).getPropertyValue('margin-inline-start')).toBe('auto')
    expect(styleOf(amount).textAlign).toBe('end')
  })

  it('좁을 때: 금액은 이름의 첫 줄에 맞추고, 이름 자리가 줄의 절반보다 좁아지면 다음 줄 오른쪽으로 내린다', () => {
    const { row, name, amount } = renderRow()
    expect(styleOf(row).display).toBe('flex')
    expect(styleOf(row).flexWrap).toBe('wrap')
    expect(styleOf(row).alignItems).toBe('baseline')
    expect(styleOf(row).alignContent).toBe('center')
    expect(styleOf(row).columnGap).toBe('var(--space-12)')
    expect(styleOf(name).flex).toBe('1 1 50%')
    expect(styleOf(name).minWidth).toBe('0px')
    expect(styleOf(amount).flex).toBe('0 1 auto')
  })

  it('wrap="fit"이면 이름 자리를 넓히지 않고 금액이 줄에 안 들어갈 때만 내린다', () => {
    const { row, name } = renderRow({ wrap: 'fit' })
    expect(styleOf(row).flexWrap).toBe('wrap')
    expect(styleOf(name).flex).not.toBe('1 1 50%')
  })

  it('이름은 줄임표 없이 줄을 바꾸고, 띄어쓰기가 없어도 칸 안에서 바꾼다', () => {
    const { name } = renderRow({ name: '아주긴이름의계좌아주긴이름의계좌' })
    expect(styleOf(name).getPropertyValue('overflow-wrap')).toBe('anywhere')
    expect(styleOf(name).textOverflow).not.toBe('ellipsis')
    expect(styleOf(name).whiteSpace).not.toBe('nowrap')
  })

  it('합계 굵기 선택지: weight="total"이면 금액이 제목 크기(--text-title)이고 이름은 본문 그대로다', () => {
    const { name, amount } = renderRow({ weight: 'total' })
    expect(styleOf(name).font).toBe('var(--text-body)')
    expect(styleOf(amount).font).toBe('var(--text-title)')
  })

  it('weight="group"이면 이름이 라벨 크기의 본문 글자색, 금액이 굵은 본문이다(묶음 머리)', () => {
    const { name, amount } = renderRow({ weight: 'group' })
    expect(styleOf(name).font).toBe('var(--text-label)')
    expect(styleOf(name).color).not.toBe('var(--color-text-secondary)')
    expect(styleOf(amount).font).toBe('var(--text-body-strong)')
  })

  it('nameTone="secondary"이면 이름이 보조 글자색이다', () => {
    const { name } = renderRow({ nameTone: 'secondary' })
    expect(styleOf(name).color).toBe('var(--color-text-secondary)')
  })

  it('이름을 소제목(h2)으로 두고 id를 붙일 수 있다', () => {
    const { row, name } = renderRow({ as: 'div', nameAs: 'h2', nameId: 'group-bank', name: '은행' })
    expect(row.tagName).toBe('DIV')
    expect(screen.getByRole('heading', { level: 2, name: '은행' })).toBe(name)
    expect(name.id).toBe('group-bank')
    expect(styleOf(name).margin).toBe('0px')
  })

  it('정의 목록 안의 한 쌍으로 두면 div > dt(이름) + dd(금액)이고 dd의 기본 여백이 없다', () => {
    const { container } = render(
      <dl>
        <AmountRow as="div" nameAs="dt" name="수입" amount={<Amount kind="income" value={3200000} />} />
      </dl>,
    )
    const row = container.querySelector('dl > div')!
    const [name, amount] = row.children
    expect([name.tagName, amount.tagName]).toEqual(['DT', 'DD'])
    expect(amount.textContent).toBe('+3,200,000원')
    expect(styleOf(amount).margin).toBe('0px')
    expect(styleOf(amount).getPropertyValue('margin-inline-start')).toBe('auto')
  })

  it('wrap="none"이면 금액을 내리지 않는다: 이름이 남은 폭을 다 쓰고 금액은 줄의 절반까지만 차지한다(충돌 판 최신 거래 줄, #514)', () => {
    const { row, name, amount } = renderRow({ wrap: 'none' })
    expect(styleOf(row).flexWrap).toBe('nowrap')
    expect(styleOf(name).flex).toBe('1 1 0%')
    expect(styleOf(name).minWidth).toBe('0px')
    expect(styleOf(amount).flex).toBe('0 0 auto')
    expect(styleOf(amount).maxWidth).toBe('50%')
  })

  it('목록 안의 한 줄(li)로 두고, 이름 자리에 여러 줄 묶음(div)을 넣으면 금액도 문단(p)이다(#514)', () => {
    const { container } = render(
      <ul>
        <AmountRow
          as="li"
          nameAs="div"
          name={
            <>
              <p>오늘 점심</p>
              <p>입력한 사람: 나</p>
            </>
          }
          amount={<Amount kind="expense" value={12000} />}
        />
      </ul>,
    )
    const row = container.querySelector('ul > li')!
    const [name, amount] = row.children
    expect([name.tagName, amount.tagName]).toEqual(['DIV', 'P'])
    expect(styleOf(amount).margin).toBe('0px')
    expect(name.querySelectorAll('p')).toHaveLength(2)
    expect(amount.textContent).toBe('12,000원')
  })

  it('className은 뿌리 요소에 더해진다(줄의 바깥 여백·높이는 화면이 정한다)', () => {
    const { row } = renderRow({ className: 'screen-row' })
    expect(row.classList.contains('screen-row')).toBe(true)
  })
})

describe('누르면 다른 화면으로 가는 이름·금액 줄 AmountRowLink', () => {
  it('줄 전체가 링크 하나이고 그 안이 [이름 … 금액]이다. 링크 이름과 갈 곳을 받는다', () => {
    render(
      <MemoryRouter>
        <AmountRowLink
          to="/accounts/1/edit"
          aria-label="급여통장 3,210,000원, 수정"
          className="screen-link"
          name="급여통장"
          amount={<Amount kind="balance" value={3210000} />}
        />
      </MemoryRouter>,
    )
    const link = screen.getByRole('link', { name: '급여통장 3,210,000원, 수정' })
    expect(link.getAttribute('href')).toBe('/accounts/1/edit')
    expect(link.classList.contains('screen-link')).toBe(true)
    expect(styleOf(link).display).toBe('flex')
    const [name, amount] = link.children
    expect(name.textContent).toBe('급여통장')
    expect(styleOf(name).flex).toBe('1 1 50%')
    expect(styleOf(amount).font).toBe('var(--text-body-strong)')
  })
})

describe('누르면 동작하는 이름·금액 줄 AmountRowButton', () => {
  function renderButton(onClick = () => {}) {
    render(
      <AmountRowButton
        weight="group"
        nameId="hidden-name"
        className="screen-row"
        aria-label="숨긴 계좌 2개 90,000원"
        aria-expanded={false}
        aria-controls="hidden-list"
        icon={CaretDown}
        onClick={onClick}
        name="숨긴 계좌 2개"
        amount={<Amount kind="balance" value={90000} />}
      />,
    )
    return screen.getByRole('button', { name: '숨긴 계좌 2개 90,000원' })
  }

  it('줄 전체가 버튼 하나이고 그 안이 [이름 … 금액 아이콘]이다. 이름 id, 펼침 상태, 누름을 받는다(숨긴 계좌 묶음, #541)', () => {
    const pressed = vi.fn()
    const button = renderButton(pressed)
    expect(button.getAttribute('type')).toBe('button')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(button.getAttribute('aria-controls')).toBe('hidden-list')
    expect(button.classList.contains('screen-row')).toBe(true)
    expect(styleOf(button).display).toBe('flex')
    const [name, amount] = button.children
    expect(name.id).toBe('hidden-name')
    expect(name.textContent).toBe('숨긴 계좌 2개')
    expect(styleOf(name).font).toBe('var(--text-label)')
    expect(styleOf(name).flex).toBe('1 1 50%')
    expect(amount.textContent).toBe('90,000원')
    expect(styleOf(amount).font).toBe('var(--text-body-strong)')
    // 아이콘은 금액 바로 뒤의 장식이다
    expect(amount.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true')
    button.click()
    expect(pressed).toHaveBeenCalledTimes(1)
  })

  it('버튼의 기본 모양을 지운다: 줄 폭 전체, 테두리·바탕 없음, 글은 왼쪽부터', () => {
    const button = renderButton()
    expect(styleOf(button).width).toBe('100%')
    const rule = readCssRule('src/components/AmountRow.module.css', '.button')
    for (const declaration of ['border: 0;', 'background-color: transparent;', 'text-align: start;', 'cursor: pointer;']) {
      expect(rule).toContain(declaration)
    }
  })
})

describe('이름·금액 줄의 뼈대 AmountRowSkeleton', () => {
  it.each([
    ['item', ['body', 'body']],
    ['group', ['label', 'body']],
    ['total', ['body', 'title']],
  ] as const)('weight="%s"이면 실제 줄과 같은 글자 크기의 막대 두 개를 같은 줄 모양에 둔다', (weight, [nameText, amountText]) => {
    const { container } = render(<AmountRowSkeleton weight={weight} />)
    const row = container.firstElementChild!
    expect(styleOf(row).display).toBe('flex')
    const [name, amount] = row.children
    expect(styleOf(name).font).toBe(`var(--text-${nameText})`)
    expect(styleOf(amount).font).toBe(`var(--text-${amountText})`)
  })
})
