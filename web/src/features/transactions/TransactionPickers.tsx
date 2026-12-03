import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { use, useEffect, useState, type ReactNode, type Ref } from 'react'
import { sessionUserId } from '../../api/session'
import CategoryIcon from '../../components/CategoryIcon'
import EmptyState from '../../components/EmptyState'
import OptionList, { type PickerSection } from '../../components/OptionList'
import PickerField from '../../components/PickerField'
import StatusChip from '../../components/StatusChip'
import { useLoadingMessage } from '../../components/useLoadingMessage'
import { accountTypes, isHidden, type Account } from '../accounts/accounts'
import { accountTypeNames } from '../accounts/accountTypeNames'
import type { Category, CategoryKind } from '../categories/categories'
import { categoryLookOf, uncategorizedLook } from '../categories/categoryLook'
import LoadFailureHere from '../connection/LoadFailureHere'
import { membersQuery, type Member } from '../members/members'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { OtherLedgerContext, useEntryAccounts, useEntryCategories } from './entryLists'
import type { Person } from './transactions'
import styles from './TransactionNew.module.css'

/** 카테고리 칸이 비었을 때 보이는 이름(D-04 (5)). 미분류로 저장한다. */
const UNCATEGORIZED = '미분류'

interface PickerProps {
  value: string
  onChange: (value: string) => void
  readOnly: boolean
  error?: string
  /** 칸 아래의 도움말(카테고리 제안, 숨긴 계좌) */
  help?: string
  ref?: Ref<HTMLButtonElement>
  /** 다른 장부로 바꿔 보내기에서 장부를 고르기 전이다. 목록을 읽지 않고 빈 칸을 막는다(D-04 (32), designer #102) */
  locked?: boolean
}

/**
 * 카테고리(D-04 (5)). 그 유형의 구분만 나오고 상위와 하위 모두 고를 수 있다. 미분류는 맨 아래이고 빈 값이다.
 * 새 지출은 칸 아래에 카테고리 제안의 도움말을 둔다(D-04 (4), D-05 (6)).
 */
export function CategoryField({ kind, value, onChange, locked = false, ...field }: PickerProps & { kind: CategoryKind }) {
  const categories = useEntryCategories(undefined, !locked)
  const chosen = value === '' ? undefined : chosenCategory(categories.data ?? [], value)
  const valueText = locked ? '' : value === '' ? UNCATEGORIZED : (chosen?.name ?? '')
  // 값 앞의 28px 아이콘(guide 10.5). 목록을 받기 전이거나 목록에 없는 값이면 이름처럼 비워 둔다
  const look = locked ? undefined : value === '' ? uncategorizedLook : chosen && categoryLookOf(chosen.top.kind, chosen.top.name)
  return (
    <PickerField
      label="카테고리"
      optional
      valueText={valueText}
      leading={look && <CategoryIcon {...look} size="small" />}
      {...field}
      readOnly={field.readOnly || locked}
    >
      {({ close, focusVisible }) => (
        <PickerState query={categories}>
          {(data) => (
            <OptionList
              label="카테고리"
              searchLabel="카테고리 이름 찾기"
              sections={categorySections(data, kind)}
              value={value}
              focusVisible={focusVisible}
              startAtFirst={value === ''}
              onSelect={(next) => {
                onChange(next)
                close()
              }}
            />
          )}
        </PickerState>
      )}
    </PickerField>
  )
}

interface AccountFieldProps extends PickerProps {
  label: string
  /** 저장된 거래를 고친다(D-04 수정). 저장된 계좌가 숨긴 계좌이면 칸 아래에 그 도움말을 둔다 */
  editing?: boolean
}

/** 수정에서 저장된 계좌가 숨긴 계좌일 때 칸 아래의 도움말(D-04 (6)) */
const KEPT_HIDDEN = '숨긴 계좌예요. 다른 계좌로 바꾸면 다시 고를 수 없어요.'

/**
 * 계좌(D-04 (6), (17), (18)). 은행, 카드, 현금 묶음이고 줄에는 이름만 있다. 숨긴 계좌는 판에 나오지 않는다(0.8, P-220).
 * 수정에서 저장된 계좌가 숨긴 계좌이면 칸에는 그 이름을 그대로 보이고 도움말을 붙인다. 판에 없으니 다른 계좌로 바꾸면 다시 고를 수 없다.
 * 이체의 두 칸((17), (18))도 같다(명세는 (6)에만 적었다, #590). 받는 계좌의 카드대금 안내는 그동안 이 도움말에 자리를 내준다.
 */
export function AccountField({ label, value, onChange, editing = false, help, locked = false, ...field }: AccountFieldProps) {
  const accounts = useEntryAccounts(undefined, !locked)
  const chosen = locked ? undefined : accounts.data?.find((account) => account.id === value)
  const keptHidden = editing && chosen !== undefined && isHidden(chosen)
  return (
    <PickerField
      label={label}
      valueText={chosen?.name ?? ''}
      help={keptHidden ? KEPT_HIDDEN : help}
      {...field}
      readOnly={field.readOnly || locked}
    >
      {({ close, focusVisible }) => (
        <PickerState query={accounts}>
          {(all) => {
            const visible = all.filter((account) => !isHidden(account))
            return visible.length === 0 ? (
              <div className={styles.pickerMessage}>
                <EmptyState description="고를 수 있는 계좌가 없어요. 더보기의 계좌에서 계좌를 추가하거나 숨긴 계좌를 다시 보이게 해 주세요." />
              </div>
            ) : (
              <OptionList
                label={label}
                // 0.8에서 이름 찾기 칸은 카테고리 판에만 있다(designer 검토)
                searchable={false}
                sections={accountSections(visible)}
                value={value}
                focusVisible={focusVisible}
                onSelect={(next) => {
                  onChange(next)
                  close()
                }}
              />
            )
          }}
        </PickerState>
      )}
    </PickerField>
  )
}

/** 거래의 사람 값이 null이다: 탈퇴했다(#696) */
const WITHDRAWN = '탈퇴한 사용자'
/** 지금 구성원이 아닌데 이름을 모른다(#696, 계약 3절). 고쳐서 보내기는 쌓은 본문에 id만 있다 */
const LEFT = '나간 구성원'
/** 수정에서 저장된 사람이 지금 구성원이 아닐 때 칸 아래의 도움말(D-04 (11)) */
const NOT_MEMBER = '지금 구성원이 아니에요. 다른 사람으로 바꾸면 다시 고를 수 없어요.'

interface PayerFieldProps extends Omit<PickerProps, 'help'> {
  /** 일반 지출은 "결제한 사람", 수입·환불·돌려받음은 "받은 사람"이다 */
  label: string
  /** 수정이면 저장된 거래의 사람이다(탈퇴는 null). 새 입력과 고쳐서 보내기는 없다 */
  kept?: Person | null
}

/**
 * 결제한 사람·받은 사람(D-04 (11), F-205). 판은 지금 구성원(보기 전용 포함)이고 내가 맨 위에 "나" 표시다(0.8, designer #628 Q1).
 * 구성원이 둘 이상이거나 고른 사람이 내가 아니면 보인다. 목록을 받는 중이거나 받지 못했으면 숨기고 나로 둔다(Q2). 한 번 보인 칸은
 * 그 장부에서 다시 숨기지 않는다. 서버가 고른 사람을 거부하면 이름을 두고 목록을 다시 받는다(Q3).
 * 수정에서 저장된 사람이 지금 구성원이 아니면 거래의 이름(탈퇴는 "탈퇴한 사용자")에 도움말을 붙인다(#696).
 */
export function PayerField({ label, value, onChange, kept, locked = false, ...field }: PayerFieldProps) {
  const ledger = useCurrentLedger()
  const members = useQuery({ ...membersQuery(ledger.id, !use(OtherLedgerContext)), enabled: !locked })
  const { data, refetch } = members
  const me = sessionUserId()
  // 빈 칸은 새 입력이면 나, 수정이면 저장된 사람이다(보내지 않아 그대로 남는다)
  const chosen = value !== '' ? value : kept === undefined ? me : (kept?.id ?? null)
  // 고른 사람이 그사이 나가 목록에서 빠져도 이름을 보인다
  const [picked, setPicked] = useState<Person>()
  const [shownIn, setShownIn] = useState<string>()
  const wanted = !locked && (chosen !== me || (data?.length ?? 0) >= 2)
  if (wanted && shownIn !== ledger.id) setShownIn(ledger.id)

  useEffect(() => {
    if (field.error) void refetch()
  }, [field.error, refetch])

  if (!wanted && shownIn !== ledger.id) return null
  const notMember = chosen === null || (data !== undefined && !data.some(({ id }) => id === chosen))
  const keptChosen = kept !== undefined && chosen === (kept?.id ?? null)
  return (
    <PickerField
      label={label}
      valueText={chosen === null ? WITHDRAWN : nameOf(chosen)}
      help={keptChosen && notMember ? NOT_MEMBER : undefined}
      {...field}
      readOnly={field.readOnly || locked}
    >
      {({ close, focusVisible }) => (
        <PickerState query={members}>
          {(all) => (
            <OptionList
              label={label}
              searchable={false}
              sections={payerSections(all, me)}
              value={chosen ?? ''}
              focusVisible={focusVisible}
              onSelect={(next) => {
                const member = all.find(({ id }) => id === next)
                if (member) setPicked({ id: member.id, displayName: member.displayName })
                onChange(next)
                close()
              }}
            />
          )}
        </PickerState>
      )}
    </PickerField>
  )

  function nameOf(id: string | undefined): string {
    const known = [...(data ?? []), ...(kept ? [kept] : []), ...(picked ? [picked] : [])].find((person) => person.id === id)
    return known?.displayName ?? (data === undefined ? '' : LEFT)
  }
}

/** 내가 맨 위에 "나" 표시와 함께, 나머지는 서버 순서(소유자 먼저, 들어온 순)다(0.8) */
function payerSections(members: Member[], me: string | undefined): PickerSection[] {
  const row = ({ id, displayName }: Member) => ({ value: id, label: displayName })
  const mine = members.filter(({ id }) => id === me).map((member) => ({ ...row(member), badge: <StatusChip>나</StatusChip> }))
  return [{ options: [...mine, ...members.filter(({ id }) => id !== me).map(row)] }]
}

/** 판 안의 불러오는 중, 불러오지 못함(F-904). 받은 목록이 있으면 그것을 보인다. */
function PickerState<T>({ query, children }: { query: UseQueryResult<T>; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return children(query.data)
  if (query.errorUpdateCount > 0) {
    // 연결이 없으면 버튼 없이 기다리고 돌아오면 다시 받는다(F-908). 판 안이라 띠가 가려져도 문구가 까닭을 알린다
    return <LoadFailureHere headingLevel={2} onRetry={() => void query.refetch()} busy={query.isFetching} />
  }
  return <PickerLoading />
}

function PickerLoading() {
  const message = useLoadingMessage()
  return (
    <p role="status" className={styles.pickerMessage}>
      {message}
    </p>
  )
}

/** 고른 카테고리의 이름과 그 최상위 카테고리. 이름은 하위면 하위 이름만이다(D 0.4). 목록에 없으면 없다. */
function chosenCategory(categories: Category[], id: string): { name: string; top: Category } | undefined {
  for (const category of categories) {
    if (category.id === id) return { name: category.name, top: category }
    const child = category.children.find((each) => each.id === id)
    if (child) return { name: child.name, top: category }
  }
}

function categorySections(categories: Category[], kind: CategoryKind): PickerSection[] {
  const ofKind = categories.filter((category) => category.kind === kind)
  const made = ofKind.filter((category) => !category.system)
  const uncategorized = ofKind.find((category) => category.system)
  return [
    {
      options: [
        ...made.map(({ id, name, children }) => {
          // 줄마다 이름 앞에 40px 아이콘 하나(guide 9.3). 하위 줄은 상위의 색과 아이콘을 따른다
          const icon = <CategoryIcon {...categoryLookOf(kind, name)} size="large" />
          return {
            value: id,
            label: name,
            icon,
            children: children.map((child) => ({ value: child.id, label: child.name, icon })),
          }
        }),
        // 미분류는 맨 아래이고 고르면 칸을 비운다(서버가 미분류로 저장한다)
        { value: '', label: uncategorized?.name ?? UNCATEGORIZED, icon: <CategoryIcon {...uncategorizedLook} size="large" /> },
      ],
    },
  ]
}

function accountSections(accounts: Account[]): PickerSection[] {
  return accountTypes
    .map((type) => ({
      heading: accountTypeNames[type],
      options: accounts.filter((account) => account.type === type).map(({ id, name }) => ({ value: id, label: name })),
    }))
    .filter(({ options }) => options.length > 0)
}
