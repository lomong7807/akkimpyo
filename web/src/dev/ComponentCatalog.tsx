import { useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import Amount from '../components/Amount'
import AmountField from '../components/AmountField'
import AmountRow from '../components/AmountRow'
import BottomSheet from '../components/BottomSheet'
import { Button, ButtonLink } from '../components/Button'
import Card from '../components/Card'
import CategoryGaugeList from '../components/CategoryGaugeList'
import CategoryIcon from '../components/CategoryIcon'
import CenterDialog from '../components/CenterDialog'
import Checkbox from '../components/Checkbox'
import ConfirmDialog from '../components/ConfirmDialog'
import DateField from '../components/DateField'
import DisabledReason from '../components/DisabledReason'
import EmptyState from '../components/EmptyState'
import ErrorMessage from '../components/ErrorMessage'
import FieldsSkeleton, { FieldSkeleton, ValueSkeleton } from '../components/FieldsSkeleton'
import HeroAmount from '../components/HeroAmount'
import Icon from '../components/Icon'
import * as icons from '../components/icons'
import layout from '../components/layout.module.css'
import { ListButton, ListGroup, ListLink } from '../components/ListRow'
import LoadFailure from '../components/LoadFailure'
import MonthNavigation from '../components/MonthNavigation'
import Notice from '../components/Notice'
import OptionList from '../components/OptionList'
import PickerField from '../components/PickerField'
import RetryMessage from '../components/RetryMessage'
import ScreenMessage from '../components/ScreenMessage'
import SegmentedChoice from '../components/SegmentedChoice'
import SegmentedLinks from '../components/SegmentedLinks'
import Skeleton, { SkeletonBar, SkeletonShape } from '../components/Skeleton'
import StackedBar from '../components/StackedBar'
import StatusChip from '../components/StatusChip'
import SwitchRow from '../components/SwitchRow'
import Toggle from '../components/Toggle'
import { PasswordField, TextField } from '../components/TextField'
import TextAreaField from '../components/TextAreaField'
import TimeField from '../components/TimeField'
import { categoryLookOf, transferLook } from '../features/categories/categoryLook'
import { setClock, type Clock } from '../lib/clock'
import { PRESSED_ATTRIBUTE, usePressedStates } from './pressedStates'
import styles from './ComponentCatalog.module.css'

/*
 * 컴포넌트 카탈로그(#449). 개발 모드에서만 열리는 /dev/components에 web/src/components의 공통 컴포넌트를 상태별로 늘어놓는다.
 * 밝음과 어둠은 앱의 테마 방식(:root의 data-theme)으로 바꾸고 주소의 ?theme=dark가 어둠이다. 화면 사진(#450)이 같게 나오도록 시계와
 * 견본 데이터를 고정한다. 묶음은 id·data-testid가 catalog-{이름}, 견본은 data-testid가 sample-{이름}이다. 초점을 스스로 옮기는 것(달력, 고르기 목록, 창)은 칸이나 버튼으로 연다.
 * 견본 위에는 "컴포넌트 이름 · 상태" 이름표를 단다(#450). 이름은 web/src/components의 export 이름이다.
 */

/** 견본이 보는 지금: 2026-11-12 목요일 12:00(Asia/Seoul) */
const CATALOG_CLOCK: Clock = { now: () => Date.UTC(2026, 10, 12, 3, 0), timeZone: 'Asia/Seoul' }

type Theme = 'light' | 'dark'

const themeOptions = [{ value: 'light', label: '밝은 화면' }, { value: 'dark', label: '어두운 화면' }] as const

const noop = () => undefined

/** 가입할 때 서버가 넣는 기본 카테고리(P-223)와 이체. 색과 아이콘은 앱과 같은 categoryLookOf로 정한다. */
const categories = [
  ...['식비', '카페·간식', '교통', '주거·통신', '생활용품', '의료·건강', '문화·여가', '쇼핑', '경조사·선물', '교육', '기타', '미분류'].map(
    (name) => ({ name, ...categoryLookOf('EXPENSE', name) }),
  ),
  ...['급여', '부수입', '용돈'].map((name) => ({ name, ...categoryLookOf('INCOME', name) })),
  { name: '이체', ...transferLook },
]

/** 주소의 ?theme으로 :root의 data-theme을 정한다. 카탈로그를 닫으면 앞의 값으로 돌린다. */
function useCatalogTheme(): [Theme, (next: Theme) => void] {
  const [params, setParams] = useSearchParams()
  const theme: Theme = params.get('theme') === 'dark' ? 'dark' : 'light'
  useLayoutEffect(() => {
    const root = document.documentElement
    const before = root.getAttribute('data-theme')
    root.setAttribute('data-theme', theme)
    return () => (before === null ? root.removeAttribute('data-theme') : root.setAttribute('data-theme', before))
  }, [theme])
  return [theme, (next) => setParams({ theme: next }, { replace: true })]
}

/** 열려 있는 동안 시계를 고정하고 닫으면 기기의 시계로 돌린다. 처음 그릴 때부터 고정되게 그리면서도 걸고, StrictMode가 효과를 다시 걸 때를 위해 효과에서도 건다. */
function useCatalogClock() {
  setClock(CATALOG_CLOCK)
  useLayoutEffect(() => {
    setClock(CATALOG_CLOCK)
    return () => setClock()
  }, [])
}

export default function ComponentCatalog() {
  const [theme, setTheme] = useCatalogTheme()
  useCatalogClock()
  usePressedStates()
  // 카탈로그 안 링크. 테마를 잃지 않도록 ?theme을 붙인다
  const here = (hash: string) => `/dev/components?theme=${theme}#${hash}`
  return (
    <main className={`${layout.contentWidth} ${styles.page}`}>
      <header className={styles.header}>
        <h1 className={styles.title}>컴포넌트 카탈로그</h1>
        <SegmentedChoice label="화면 밝기" options={themeOptions} value={theme} onChange={setTheme} />
      </header>
      <ButtonsSection here={here} />
      <FieldsSection />
      <ChoicesSection here={here} />
      <ListsSection here={here} />
      <ValuesSection />
      <BarsSection />
      <MessagesSection here={here} />
      <LoadingSection />
      <DialogsSection />
    </main>
  )
}

type Here = (hash: string) => string

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={`catalog-${id}`} data-testid={`catalog-${id}`} aria-labelledby={`catalog-${id}-title`} className={styles.section}>
      <h2 id={`catalog-${id}-title`} className={styles.title}>{title}</h2>
      {children}
    </section>
  )
}

/** 견본 하나: [data-testid의 sample- 뒤 이름, 컴포넌트 이름, 상태 이름, 견본]. 이름이 -pressed로 끝나면 눌린 모양으로 멈춰 그린다. */
type Entry = readonly [id: string, component: string, state: string, sample: ReactNode]

/** 견본 묶음. plain이면 흰 면 없이 바탕 위에 그린다(스스로 흰 면을 가진 카드와 목록). */
function Group({ title, plain = false, entries }: { title: string; plain?: boolean; entries: readonly Entry[] }) {
  return (
    <div className={styles.group}>
      <h3 className={styles.groupTitle}>{title}</h3>
      <div className={styles.samples}>
        {entries.map(([id, component, state, sample]) => (
          <div key={id} className={styles.sample} data-testid={`sample-${id}`}>
            <p className={styles.state}><span className={styles.component}>{component}</span> · {state}</p>
            <div className={plain ? styles.stage : `${styles.stage} ${styles.surface}`} {...(id.endsWith('-pressed') ? { [PRESSED_ATTRIBUTE]: '' } : {})}>
              {sample}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

const buttonStates = { default: '기본', pressed: '눌림', disabled: '비활성', busy: '처리 중' }

/** 버튼 견본을 상태마다 만든다. 종류마다 해당하는 상태만 준다. */
function buttonEntries(name: string, states: readonly (keyof typeof buttonStates)[], draw: (props: { disabled: boolean; busy: boolean }) => ReactNode): Entry[] {
  return states.map((state) => [`button-${name}-${state}`, 'Button', buttonStates[state], draw({ disabled: state === 'disabled', busy: state === 'busy' })])
}

function ButtonsSection({ here }: { here: Here }) {
  const kinds = [['primary', '저장'], ['secondary', '취소'], ['danger', '삭제']] as const
  return (
    <Section id="buttons" title="버튼">
      {kinds.map(([kind, label]) => (
        <Group key={kind} title={kind} entries={buttonEntries(kind, ['default', 'pressed', 'disabled', 'busy'], (state) => (
          <Button kind={kind} {...state} onClick={noop}>{label}</Button>
        ))} />
      ))}
      <Group title="text, text-danger" entries={[
        ...buttonEntries('text', ['default', 'disabled'], (state) => <Button kind="text" {...state} onClick={noop}>모두 보기</Button>),
        ...buttonEntries('text-danger', ['default', 'disabled'], (state) => <Button kind="text-danger" {...state} onClick={noop}>거래 삭제</Button>),
      ]} />
      <Group title="icon, square, ButtonLink" entries={[
        ...buttonEntries('icon', ['default', 'pressed', 'disabled'], (state) => (
          <Button kind="icon" icon={icons.Plus} aria-label="거래 추가" {...state} onClick={noop} />
        )),
        ...buttonEntries('square', ['default', 'disabled'], (state) => (
          <Button kind="square" aria-label="1,000원 더하기" {...state} onClick={noop}>+1천</Button>
        )),
        ['button-link-default', 'ButtonLink', '기본', <ButtonLink kind="secondary" to={here('catalog-buttons')}>버튼 모양 링크</ButtonLink>],
      ]} />
    </Section>
  )
}

type TextSampleProps = Omit<ComponentProps<typeof TextField>, 'value' | 'onChange'> & { initial: string; max?: number }

/* 입력칸 견본은 값을 스스로 들고 있어 카탈로그에서 고쳐 볼 수 있다 */
function TextSample({ initial, max, ...props }: TextSampleProps) {
  const [value, setValue] = useState(initial)
  const count = max === undefined ? undefined : { current: value.length, max }
  return <TextField {...props} value={value} onChange={(event) => setValue(event.target.value)} count={count} />
}

function PasswordSample() {
  const [value, setValue] = useState('example-password')
  return <PasswordField label="비밀번호" value={value} onChange={(event) => setValue(event.target.value)} />
}

type AmountSampleProps = Omit<ComponentProps<typeof AmountField>, 'label' | 'value' | 'onChange' | 'sign'> & { initial?: number; signed?: boolean }

function AmountSample({ initial, signed = false, ...props }: AmountSampleProps) {
  const [value, setValue] = useState(initial)
  const [negative, setNegative] = useState(false)
  return <AmountField {...props} label="금액" value={value} onChange={setValue} sign={signed ? { negative, onChange: setNegative } : undefined} />
}

function TextAreaSample({ error }: { error?: string }) {
  const [value, setValue] = useState('점심 모임 회비')
  const count = { current: value.length, max: 40 }
  return <TextAreaField label="메모" optional value={value} onChange={(event) => setValue(event.target.value)} count={count} error={error} />
}

function PickerSample({ initial, error, readOnly }: { initial: string; error?: string; readOnly?: boolean }) {
  const [value, setValue] = useState(initial)
  const chosen = categories.find(({ name }) => name === value)
  const options = categories.map(({ name, color, icon }) => ({ value: name, label: name, icon: <CategoryIcon color={color} icon={icon} size="large" /> }))
  const leading = chosen && <CategoryIcon color={chosen.color} icon={chosen.icon} size="small" />
  return (
    <PickerField label="카테고리" valueText={value} leading={leading} error={error} readOnly={readOnly}>
      {({ close, focusVisible }) => (
        <OptionList label="카테고리" sections={[{ options }]} value={value} focusVisible={focusVisible} onSelect={(next) => (setValue(next), close())} />
      )}
    </PickerField>
  )
}

function DateSample({ readOnly }: { readOnly?: boolean }) {
  const [value, setValue] = useState('2026-11-12')
  return <DateField label="날짜" value={value} onChange={setValue} readOnly={readOnly} />
}

function TimeSample({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial)
  return <TimeField label="시각" optional value={value} onChange={setValue} />
}

function FieldsSection() {
  return (
    <Section id="fields" title="입력칸">
      <Group title="TextField, PasswordField, TextAreaField" entries={[
        ['text-field-empty', 'TextField', '빈 상태', <TextSample label="거래처" optional initial="" placeholder="어디에서 썼나요" />],
        ['text-field-default', 'TextField', '기본', <TextSample label="거래처" optional help="20자까지 쓸 수 있어요." initial="동네 빵집" max={20} />],
        ['text-field-error', 'TextField', '오류', <TextSample label="장부 이름" initial="" error="장부 이름을 입력해 주세요." />],
        ['password-field-default', 'PasswordField', '기본', <PasswordSample />],
        ['text-area-field-default', 'TextAreaField', '기본', <TextAreaSample />],
        ['text-area-field-error', 'TextAreaField', '오류', <TextAreaSample error="메모를 저장하지 못했어요." />],
      ]} />
      <Group title="AmountField" entries={[
        ['amount-field-empty', 'AmountField', '빈 상태', <AmountSample />],
        ['amount-field-default', 'AmountField', '기본', <AmountSample initial={12000} />],
        ['amount-field-large', 'AmountField', '기본 (큰 글자, 부호)', <AmountSample initial={12000} size="large" signed />],
        ['amount-field-error', 'AmountField', '오류', <AmountSample error="금액을 입력해 주세요." />],
        ['amount-field-read-only', 'AmountField', '읽기 전용', <AmountSample initial={12000} readOnly />],
      ]} />
      <Group title="PickerField, DateField, TimeField" entries={[
        ['picker-field-default', 'PickerField', '기본', <PickerSample initial="식비" />],
        ['picker-field-error', 'PickerField', '오류', <PickerSample initial="" error="카테고리를 골라 주세요." />],
        ['picker-field-read-only', 'PickerField', '읽기 전용', <PickerSample initial="카페·간식" readOnly />],
        ['date-field-default', 'DateField', '기본', <DateSample />],
        ['date-field-read-only', 'DateField', '읽기 전용', <DateSample readOnly />],
        ['time-field-default', 'TimeField', '기본', <TimeSample initial="12:30" />],
        ['time-field-empty', 'TimeField', '빈 상태', <TimeSample initial="" />],
      ]} />
    </Section>
  )
}

const kindOptions = [{ value: 'expense', label: '지출' }, { value: 'income', label: '수입' }, { value: 'transfer', label: '이체' }] as const

function KindChoice({ readOnly }: { readOnly?: boolean }) {
  const [value, setValue] = useState<(typeof kindOptions)[number]['value']>('expense')
  return <SegmentedChoice label="유형" options={kindOptions} value={value} onChange={setValue} readOnly={readOnly} />
}

function CheckboxSample({ initial = false, trailing = false }: { initial?: boolean; trailing?: boolean }) {
  const [checked, setChecked] = useState(initial)
  const label = trailing ? '이용약관 동의 (필수)' : '모두 동의'
  const view = trailing && <Button kind="text" onClick={noop}>보기</Button>
  return <Checkbox label={label} checked={checked} onChange={(event) => setChecked(event.target.checked)} trailing={view} />
}

function ToggleSample({ initial = false }: { initial?: boolean }) {
  const [checked, setChecked] = useState(initial)
  const help = initial ? '켜 두면 월세나 구독료 같은 반복 거래는 이 이벤트에 자동으로 묶이지 않아요' : undefined
  return <Toggle label="반복 거래 제외" help={help} checked={checked} onChange={(event) => setChecked(event.target.checked)} />
}

/** 안에서 고르지 않은 첫 링크 칸만 눌린 모양으로 멈춘다. 칸마다 속성을 줄 수 없는 SwitchRow의 눌림 견본에 쓴다(#450). */
function PressUnselectedLink({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    ref.current?.querySelector('a:not([aria-current])')?.setAttribute(PRESSED_ATTRIBUTE, '')
  }, [])
  return <div ref={ref}>{children}</div>
}

function ChoicesSection({ here }: { here: Here }) {
  const links = [{ label: '월별' }, { label: '카테고리별', to: here('catalog-choices') }]
  const views = [{ label: '목록', to: here('switch-list') }, { label: '달력', to: here('switch-calendar') }]
  const month = (value: string, label: string) => <MonthNavigation month={value} label={label} first="2025-01" last="2026-11" onMove={noop} headingLevel={2} />
  return (
    <Section id="choices" title="고르기와 이동">
      <Group title="SegmentedChoice" entries={[
        ['segmented-choice-default', 'SegmentedChoice', '기본', <KindChoice />],
        ['segmented-choice-pressed', 'SegmentedChoice', '눌림 (고르지 않은 칸)', <KindChoice />],
        ['segmented-choice-read-only', 'SegmentedChoice', '읽기 전용', <KindChoice readOnly />],
      ]} />
      <Group title="SegmentedLinks, SwitchRow" entries={[
        ['segmented-links-default', 'SegmentedLinks', '기본', <SegmentedLinks items={links} />],
        ['segmented-links-pressed', 'SegmentedLinks', '눌림', <SegmentedLinks items={links} />],
        ['switch-row-default', 'SwitchRow', '기본', <SwitchRow label="보기" items={views} current={views[0].label} />],
        ['switch-row-pressed-cell', 'SwitchRow', '눌림 (고르지 않은 칸)', <PressUnselectedLink><SwitchRow label="보기" items={views} current={views[0].label} /></PressUnselectedLink>],
      ]} />
      <Group title="Checkbox" entries={[
        ['checkbox-off', 'Checkbox', '꺼짐', <CheckboxSample />],
        ['checkbox-on', 'Checkbox', '켜짐', <CheckboxSample initial />],
        ['checkbox-trailing', 'Checkbox', '오른쪽 글자 버튼', <CheckboxSample initial trailing />],
      ]} />
      <Group title="Toggle" entries={[
        ['toggle-on', 'Toggle', '켜짐, 도움말', <ToggleSample initial />],
        ['toggle-off', 'Toggle', '꺼짐', <ToggleSample />],
      ]} />
      <Group title="MonthNavigation" entries={[
        ['month-navigation-default', 'MonthNavigation', '기본', month('2026-06', '6월')],
        ['month-navigation-first', 'MonthNavigation', '처음 달', month('2025-01', '2025년 1월')],
        ['month-navigation-last', 'MonthNavigation', '마지막 달', month('2026-11', '11월')],
      ]} />
    </Section>
  )
}

function ListsSection({ here }: { here: Here }) {
  const accounts = <ListLink icon={icons.Wallet} to={here('list-accounts')}>자산</ListLink>
  const accountCard = <Card title="자산" to={here('card-accounts')} label="자산 보기"><Amount kind="balance" value={1234567} /></Card>
  const categoryRow = (size: 'large' | 'small') => (
    <div className={styles.row}>{categories.map(({ name, color, icon }) => <CategoryIcon key={name} color={color} icon={icon} size={size} />)}</div>
  )
  return (
    <Section id="lists" title="목록과 카드">
      <Group title="ListGroup, ListLink, ListButton" plain entries={[
        ['list-default', 'ListGroup, ListLink, ListButton', '기본', (
          <ListGroup>
            {accounts}
            <ListLink icon={icons.Tag} to={here('list-categories')}>카테고리</ListLink>
            <ListButton icon={icons.SignOut} onClick={noop}>로그아웃</ListButton>
          </ListGroup>
        )],
        ['list-pressed', 'ListGroup, ListLink', '눌림', <ListGroup>{accounts}</ListGroup>],
      ]} />
      <Group title="Card" plain entries={[
        ['card-default', 'Card', '기본', <Card title="이번 달 지출"><Amount kind="expense" value={482000} /></Card>],
        ['card-action', 'Card', '기본 (머리 오른쪽 버튼)', <Card title="최근 거래" action={<Button kind="text" onClick={noop}>모두 보기</Button>}><p className={styles.text}>점심 식사 12,000원</p></Card>],
        ['card-link', 'Card', '기본 (링크 카드)', accountCard],
        ['card-link-pressed', 'Card', '눌림 (링크 카드)', accountCard],
        ['card-accent', 'Card', '강조 바탕 tone="accent" (링크 카드)', <Card title="11월 지출" tone="accent" to={here('card-accent')} label="11월 지출 보기"><Amount kind="expense" value={482000} /></Card>],
      ]} />
      <Group title="CategoryIcon" entries={[
        ['category-icon-large', 'CategoryIcon', 'large', categoryRow('large')],
        ['category-icon-small', 'CategoryIcon', 'small', categoryRow('small')],
      ]} />
    </Section>
  )
}

function ValuesSection() {
  const iconRow = (size: 16 | 20 | 24) => (
    <div className={styles.row}>{Object.entries(icons).map(([name, icon]) => <Icon key={name} icon={icon} size={size} />)}</div>
  )
  return (
    <Section id="values" title="금액과 표시">
      <Group title="Amount" entries={[
        ['amount-expense', 'Amount', '지출', <Amount kind="expense" value={12000} />],
        ['amount-income', 'Amount', '수입', <Amount kind="income" value={3200000} />],
        ['amount-transfer', 'Amount', '이체', <Amount kind="transfer" value={500000} />],
        ['amount-canceled', 'Amount', '취소한 지출', <Amount kind="expense" value={12000} canceled />],
        ['amount-balance', 'Amount', '잔액', <Amount kind="balance" value={1234567} />],
        ['amount-balance-negative', 'Amount', '잔액 (음수)', <Amount kind="balance" value={-50000} />],
        ['amount-remaining', 'Amount', '남은 돈', <Amount kind="remaining" value={30000} />],
        ['amount-remaining-over', 'Amount', '넘은 돈 (음수)', <Amount kind="remaining" value={-30000} />],
      ]} />
      <Group title="HeroAmount" entries={[
        ['hero-amount-default', 'HeroAmount', '기본', <HeroAmount kind="expense" value={1245300} />],
        ['hero-amount-negative', 'HeroAmount', '음수 (잔액 모양)', <HeroAmount kind="balance" value={-3000} />],
      ]} />
      <Group title="AmountRow" entries={[
        ['amount-row-item', 'AmountRow', '기본 (계좌 줄)', <AmountRow name="급여통장" amount={<Amount kind="balance" value={3210000} />} />],
        ['amount-row-group', 'AmountRow', '묶음 머리', <AmountRow weight="group" name="카드" amount={<Amount kind="balance" value={-612400} />} />],
        ['amount-row-total', 'AmountRow', '합계 굵기', <AmountRow weight="total" name="모든 계좌 합계" amount={<Amount kind="balance" value={3682600} />} />],
        ['amount-row-secondary', 'AmountRow', '합계 (이름 보조색)', <AmountRow weight="total" nameTone="secondary" name="수입" amount={<Amount kind="income" value={3200000} />} />],
        ['amount-row-wrap', 'AmountRow', '좁을 때 금액 줄바꿈', <AmountRow name="생활비 모으는 공동 통장 (자동이체)" amount={<Amount kind="balance" value={9999999999} />} />],
      ]} />
      <Group title="StatusChip, Icon" entries={[
        ['status-chip-default', 'StatusChip', '기본', <StatusChip>반복</StatusChip>],
        ['status-chip-danger', 'StatusChip', '오류', <StatusChip danger>저장 안 됨</StatusChip>],
        ['status-chip-wrap', 'StatusChip', '줄바꿈', <StatusChip wrap>다른 기기에서 고친 거래와 겹쳐 확인이 필요해요</StatusChip>],
        ['icon-24', 'Icon', '24px', iconRow(24)],
        ['icon-20', 'Icon', '20px', iconRow(20)],
        ['icon-16', 'Icon', '16px', iconRow(16)],
      ]} />
    </Section>
  )
}

/** 시안 C의 통계 "지출이 큰 카테고리"와 같은 값. 지출 합계 269,000원이고 다섯 밖은 34,500원이다 */
const topSpending = ([
  ['식비', 66_500],
  ['주거·통신', 55_000],
  ['경조사·선물', 50_000],
  ['쇼핑', 39_000],
  ['문화·여가', 24_000],
] as const).map(([name, amount]) => ({ name, amount, ...categoryLookOf('EXPENSE', name) }))

/** 어두운 화면은 카탈로그 전체의 ?theme=dark로 본다 */
function BarsSection() {
  const [first] = topSpending
  return (
    <Section id="bars" title="막대">
      <Group title="StackedBar" entries={[
        ['stacked-bar-default', 'StackedBar', '기본 (다섯과 그 밖)', <StackedBar segments={topSpending} rest={34_500} />],
        ['stacked-bar-single', 'StackedBar', '하나뿐', <StackedBar segments={[first]} />],
        ['stacked-bar-empty', 'StackedBar', '비어 있음 (지출 0원)', <StackedBar segments={[]} />],
      ]} />
      <Group title="CategoryGaugeList" entries={[
        ['category-gauge-default', 'CategoryGaugeList', '기본', <CategoryGaugeList items={topSpending} total={269_000} />],
        ['category-gauge-single', 'CategoryGaugeList', '하나뿐', <CategoryGaugeList items={[first]} total={first.amount} />],
      ]} />
    </Section>
  )
}

function MessagesSection({ here }: { here: Here }) {
  const failed = '저장하지 못했어요.'
  return (
    <Section id="messages" title="안내와 오류">
      <Group title="Notice, DisabledReason" entries={[
        ['notice-default', 'Notice', '기본', <Notice>이 장부는 읽기만 할 수 있어요.</Notice>],
        ['notice-detail', 'Notice', '기본 (자세히)', <Notice detail="장부 주인이 권한을 바꾸면 고칠 수 있어요.">이 장부는 읽기만 할 수 있어요.</Notice>],
        ['disabled-reason-default', 'DisabledReason', '비활성 이유', <DisabledReason>연결이 없어 지금은 저장할 수 없어요.</DisabledReason>],
      ]} />
      <Group title="EmptyState, ScreenMessage" entries={[
        ['empty-state-default', 'EmptyState', '빈 상태', <EmptyState description="이번 달 거래가 없어요." />],
        ['empty-state-action', 'EmptyState', '빈 상태 (버튼)', <EmptyState description="아직 자산이 없어요."><Button kind="secondary" onClick={noop}>자산 추가</Button></EmptyState>],
        ['screen-message-default', 'ScreenMessage', '기본', (
          <ScreenMessage title="찾는 화면이 없어요" description="주소가 바뀌었거나 지워진 화면이에요." headingLevel={2}>
            <ButtonLink kind="secondary" to={here('catalog-messages')}>홈으로</ButtonLink>
          </ScreenMessage>
        )],
      ]} />
      <Group title="ErrorMessage, RetryMessage, LoadFailure" entries={[
        ['error-message-default', 'ErrorMessage', '오류', <ErrorMessage>금액을 입력해 주세요.</ErrorMessage>],
        ['retry-message-default', 'RetryMessage', '오류 (다시 시도)', <RetryMessage onRetry={noop}>{failed}</RetryMessage>],
        ['retry-message-busy', 'RetryMessage', '처리 중', <RetryMessage onRetry={noop} busy>{failed}</RetryMessage>],
        ['retry-message-disabled', 'RetryMessage', '비활성', <RetryMessage onRetry={noop} disabled>{failed}</RetryMessage>],
        ['retry-message-link', 'RetryMessage', '오류 (링크)', <RetryMessage to={here('catalog-messages')} actionLabel="다시 로그인">로그인이 끝났어요.</RetryMessage>],
        ['load-failure-default', 'LoadFailure', '오류', <LoadFailure onRetry={noop} headingLevel={2} />],
        ['load-failure-busy', 'LoadFailure', '처리 중', <LoadFailure onRetry={noop} busy headingLevel={2} />],
        ['load-failure-offline', 'LoadFailure', '오류 (연결 없음)', <LoadFailure onRetry={noop} offline headingLevel={2} />],
        ['load-failure-card', 'LoadFailure', '카드 안 size="card"', <Card title="최근 거래"><LoadFailure size="card" onRetry={noop} /></Card>],
      ]} />
    </Section>
  )
}

function LoadingSection() {
  const barRow = (text: 'hero' | 'title' | 'body' | 'label') => (
    <div key={text} className={styles.barRow}><SkeletonBar kind="name" text={text} /><SkeletonBar kind="amount" text={text} /></div>
  )
  return (
    <Section id="loading" title="불러오는 중">
      <Group title="SkeletonBar, SkeletonShape, Skeleton, FieldsSkeleton" entries={[
        ['skeleton-bars', 'SkeletonBar', 'name, amount', <div className={styles.bars}>{(['hero', 'title', 'body', 'label'] as const).map(barRow)}</div>],
        ['skeleton-shapes', 'SkeletonShape', 'stacked-bar, gauge, chip', <div className={styles.bars}><SkeletonShape shape="stacked-bar" /><SkeletonShape shape="gauge" /><div className={styles.chipShapes}><SkeletonShape shape="chip" /><SkeletonShape shape="chip" /><SkeletonShape shape="chip" /></div></div>],
        ['skeleton-default', 'Skeleton', '불러오는 중 (0.3초 뒤 보임)', <Skeleton>{barRow('body')}</Skeleton>],
        ['fields-skeleton-default', 'FieldsSkeleton, FieldSkeleton, ValueSkeleton', '불러오는 중 (0.3초 뒤 보임)', <FieldsSkeleton><FieldSkeleton /><ValueSkeleton /></FieldsSkeleton>],
      ]} />
    </Section>
  )
}

/** [창 이름, 상태 이름, 여는 버튼 글자]. 여는 버튼의 data-testid는 open-{창 이름}이다. */
const dialogButtons = [
  ['confirm', '기본', '확인 창 열기'], ['confirm-busy', '처리 중', '처리 중인 확인 창 열기'], ['confirm-failure', '오류', '실패한 확인 창 열기'],
  ['confirm-disabled', '비활성', '누를 수 없는 확인 창 열기'], ['bottom-sheet', '기본', '바닥 시트 열기'],
  ['bottom-sheet-full', '전체 크기 (긴 글)', '긴 글 시트 열기'], ['center-dialog', '기본', '가운데 창 열기'],
] as const

/** 여는 버튼 견본의 이름표: 그 버튼이 여는 창의 컴포넌트 */
function dialogComponent(sample: (typeof dialogButtons)[number][0]) {
  if (sample.startsWith('bottom-sheet')) return 'BottomSheet'
  return sample === 'center-dialog' ? 'CenterDialog' : 'ConfirmDialog'
}

function DialogsSection() {
  const [open, setOpen] = useState<(typeof dialogButtons)[number][0]>()
  const close = () => setOpen(undefined)
  return (
    <Section id="dialogs" title="창">
      <Group title="ConfirmDialog, BottomSheet, CenterDialog" entries={dialogButtons.map(([sample, state, label]): Entry => (
        [`dialog-${sample}`, dialogComponent(sample), state, <Button kind="secondary" data-testid={`open-${sample}`} onClick={() => setOpen(sample)}>{label}</Button>]
      ))} />
      <ConfirmDialog
        open={open?.startsWith('confirm') ?? false} title="거래를 삭제할까요?" description="삭제한 거래는 되돌릴 수 없어요."
        closeLabel="취소" actionLabel="삭제" onClose={close} onAction={noop} busy={open === 'confirm-busy'}
        failure={open === 'confirm-failure' ? { message: '삭제하지 못했어요. 다시 시도해 주세요.', focus: 'action' } : undefined}
        actionDisabled={open === 'confirm-disabled'} reason={open === 'confirm-disabled' ? '연결이 없어 지금은 삭제할 수 없어요.' : undefined}
      />
      <BottomSheet open={open === 'bottom-sheet'} title="정렬" onClose={close}><p className={styles.text}>바닥 시트의 내용입니다.</p></BottomSheet>
      <BottomSheet open={open === 'bottom-sheet-full'} size="full" title="이용약관" onClose={close}>
        {Array.from({ length: 12 }, (_, index) => <p key={index} className={styles.text}>{index + 1}. 긴 글을 읽는 시트의 내용입니다. 휴대폰은 화면 전체, 넓은 화면은 폭 640px·높이 80%의 가운데 창입니다.</p>)}
      </BottomSheet>
      <CenterDialog open={open === 'center-dialog'} title="안내" onClose={close}><p className={styles.text}>가운데 창의 내용입니다.</p></CenterDialog>
    </Section>
  )
}
