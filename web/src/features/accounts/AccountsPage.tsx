import { useId, useState } from 'react'
import Amount from '../../components/Amount'
import AmountRow from '../../components/AmountRow'
import { AmountRowButton, AmountRowLink } from '../../components/AmountRowPress'
import { amountText } from '../../components/amountDisplay'
import EmptyState from '../../components/EmptyState'
import { CaretDown, CaretUp } from '../../components/icons'
import { SubScreen } from '../../components/Screen'
import { openedFromList } from '../../components/openedFromList'
import BasisTime from '../connection/BasisTime'
import { useShown } from '../connection/deviceFirst'
import LoadFailureHere from '../connection/LoadFailureHere'
import { useCurrentLedger } from '../me/CurrentLedgerContext'
import { canEdit } from '../me/me'
import { useKeptCopy } from '../me/ledgerCopy'
import { parseAccounts, type Account } from './accounts'
import { accountSumsOf, type AccountGroupSum } from './accountSums'
import AddAccountLink from './AddAccountLink'
import AccountsSkeleton from './AccountsSkeleton'
import { accountTypeNames } from './accountTypeNames'
import { accountsKey, useAccounts } from './useAccounts'
import styles from './Accounts.module.css'

/**
 * G-01 계좌 목록. 1B 동안 계좌 줄을 누르면 계좌 수정(G-02 수정 모드)이 열린다(planner #102). 1C에 계좌 상세(G-03)가 들어오면
 * 같은 줄이 상세로 간다.
 * 기기에 남긴 계좌 목록이 있으면 받는 동안 먼저 보이고(00-common 4.5), 연결이 없거나 받지 못하면 그것을 읽기 전용으로 보이며
 * 모든 계좌 합계 위에 기준 시각을 붙인다(F-908).
 */
export default function AccountsPage() {
  return (
    <SubScreen title="계좌" parent="/more" action={<AddAccountLink kind="text">추가</AddAccountLink>}>
      <Accounts />
    </SubScreen>
  )
}

function Accounts() {
  const ledger = useCurrentLedger()
  const query = useAccounts()
  const shown = useShown(query, accountsKey(ledger.id), useKeptCopy(ledger.id, 'accounts', parseAccounts))
  if (shown.state === 'ready') return <AccountList accounts={shown.data} basis={shown.basis} />
  if (shown.state === 'failed') {
    return <LoadFailureHere headingLevel={2} onRetry={() => void query.refetch()} busy={query.isFetching} />
  }
  return <AccountsSkeleton />
}

/**
 * 계좌 목록. `basis`가 있으면 (2) 모든 계좌 합계 줄 바로 위에 기준 시각을 붙인다(F-908).
 * 숨긴 계좌는 종류 묶음과 묶음 합계에 넣지 않고 맨 아래 숨긴 계좌 묶음(5)에 모으며, 모든 계좌 합계에는 넣는다(P-220).
 */
function AccountList({ accounts, basis }: { accounts: Account[]; basis: number | undefined }) {
  const sums = accountSumsOf(accounts)
  const editable = canEdit(useCurrentLedger())
  // 보기 전용에게는 버튼 없이 글만 보인다(G-01 데이터 없음)
  if (accounts.length === 0 && !editable) return <EmptyState description="아직 계좌가 없어요" />
  if (accounts.length === 0) {
    return (
      <EmptyState description="계좌가 없어요. 계좌를 추가하면 잔액을 한눈에 볼 수 있어요.">
        <AddAccountLink kind="primary">계좌 추가</AddAccountLink>
      </EmptyState>
    )
  }
  return (
    <div className={styles.accounts}>
      {/* 기준 시각은 모든 계좌 합계 줄 바로 위 오른쪽 한 줄이다(내역의 합계와 같다, designer #238) */}
      {basis !== undefined && (
        <p className={styles.basis}>
          <BasisTime at={basis} />
        </p>
      )}
      <AmountRow weight="total" className={`${styles.row} ${styles.total}`} name="모든 계좌 합계" amount={<Balance value={sums.total} />} />
      {sums.kinds.map((kind) => (
        <AccountGroup key={kind.type} name={accountTypeNames[kind.type]} group={kind} />
      ))}
      {sums.hidden.accounts.length > 0 && <HiddenGroup group={sums.hidden} />}
    </div>
  )
}

/** 종류 묶음(3)(4). 머리의 묶음 합계에 숨긴 계좌는 없다 */
function AccountGroup({ name, group }: { name: string; group: AccountGroupSum }) {
  const headingId = useId()
  return (
    <div className={styles.group}>
      <AmountRow
        as="div"
        nameAs="h2"
        nameId={headingId}
        weight="group"
        className={`${styles.row} ${styles.head}`}
        name={name}
        amount={<Balance value={group.sum} />}
      />
      <AccountRows labelledBy={headingId} accounts={group.accounts} />
    </div>
  )
}

/**
 * 숨긴 계좌 묶음(5)(6). 머리는 "숨긴 계좌 N개"와 묶음 합계, 펼침 표시이고 줄 전체가 펼치고 접는 버튼이다. 처음에는 접혀 있고
 * 화면을 다시 열면 접힌 상태로 돌아간다. 펼치면 숨긴 계좌 줄이 계좌 줄(4)과 같은 모양으로 보인다.
 */
function HiddenGroup({ group }: { group: AccountGroupSum }) {
  const [open, setOpen] = useState(false)
  const headingId = useId()
  const listId = useId()
  const name = `숨긴 계좌 ${group.accounts.length}개`
  return (
    <div className={`${styles.group} ${styles.hiddenGroup}`}>
      <h2>
        <AmountRowButton
          weight="group"
          nameId={headingId}
          className={`${styles.row} ${styles.toggle} ${styles.link}`}
          aria-label={`${name} ${amountText('balance', group.sum)}`}
          aria-expanded={open}
          aria-controls={listId}
          icon={open ? CaretUp : CaretDown}
          onClick={() => setOpen(!open)}
          name={name}
          amount={<Balance value={group.sum} />}
        />
      </h2>
      <AccountRows id={listId} labelledBy={headingId} hidden={!open} accounts={group.accounts} />
    </div>
  )
}

function AccountRows({ accounts, labelledBy, ...list }: { accounts: Account[]; labelledBy: string; id?: string; hidden?: boolean }) {
  return (
    // Safari는 점을 없앤 목록을 목록으로 알리지 않으므로 role을 적는다
    <ul role="list" aria-labelledby={labelledBy} className={styles.list} {...list}>
      {accounts.map((account) => (
        <li key={account.id}>
          <AccountRow account={account} />
        </li>
      ))}
    </ul>
  )
}

/** 계좌 줄(4). 보기 전용은 수정할 수 없으므로 누를 수 없는 줄이다. 계좌 상세(G-03)가 들어오면 상세로 가는 줄이 된다 */
function AccountRow({ account }: { account: Account }) {
  if (canEdit(useCurrentLedger())) return <AccountLink account={account} />
  return (
    <AmountRow
      className={`${styles.row} ${styles.account}`}
      name={account.name}
      amount={<Balance value={account.balance} />}
    />
  )
}

/**
 * 계좌 줄(4). 줄 전체가 수정으로 가는 링크 하나이고 `>`는 두지 않는다(designer #243). 링크 이름은 "{이름} {잔액}, 수정"이다.
 * 목록에서 열었다고 알려 저장하거나 닫으면 이 목록으로 돌아간다(방문 기록에 목록을 쌓지 않는다).
 */
function AccountLink({ account }: { account: Account }) {
  return (
    <AmountRowLink
      to={`/accounts/${account.id}/edit`}
      state={openedFromList}
      className={`${styles.row} ${styles.account} ${styles.link}`}
      aria-label={`${account.name} ${amountText('balance', account.balance)}, 수정`}
      name={account.name}
      amount={<Balance value={account.balance} />}
    />
  )
}

function Balance({ value }: { value: number }) {
  return <Amount kind="balance" value={value} />
}
