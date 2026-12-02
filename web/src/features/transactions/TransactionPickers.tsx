import type { UseQueryResult } from '@tanstack/react-query'
import type { ReactNode, Ref } from 'react'
import CategoryIcon from '../../components/CategoryIcon'
import EmptyState from '../../components/EmptyState'
import OptionList, { type PickerSection } from '../../components/OptionList'
import PickerField from '../../components/PickerField'
import { useLoadingMessage } from '../../components/useLoadingMessage'
import { accountTypes, isHidden, type Account } from '../accounts/accounts'
import { accountTypeNames } from '../accounts/accountTypeNames'
import type { Category, CategoryKind } from '../categories/categories'
import { categoryLookOf, uncategorizedLook } from '../categories/categoryLook'
import LoadFailureHere from '../connection/LoadFailureHere'
import { useEntryAccounts, useEntryCategories } from './entryLists'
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
