import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import AmountField from '../../components/AmountField'
import { Button } from '../../components/Button'
import Card from '../../components/Card'
import DateField from '../../components/DateField'
import Field from '../../components/Field'
import FieldRows from '../../components/FieldRows'
import Icon from '../../components/Icon'
import { CaretDown, CaretUp } from '../../components/icons'
import SegmentedChoice from '../../components/SegmentedChoice'
import TextAreaField from '../../components/TextAreaField'
import { TextField } from '../../components/TextField'
import TimeField from '../../components/TimeField'
import type { CategorySuggestion } from './categorySuggestion'
import { enterToNext, keepComposingEnter } from './fieldKeys'
import { categoryKindOf } from './formDefaults'
import { payerLabelOf } from './payerText'
import { useEntryCategories } from './entryLists'
import { AccountField, CategoryField, PayerField } from './TransactionPickers'
import { MEMO_MAX, memoLength, PAYEE_MAX, payeeLength, typeChange, type TransactionField } from './transactionForm'
import { refundNames } from './refundText'
import type { Person, RefundKind, TransactionType } from './transactions'
import type { TransactionForm } from './useTransactionForm'
import styles from './TransactionNew.module.css'

const typeOptions: { value: TransactionType; label: string }[] = [
  { value: 'EXPENSE', label: '지출' },
  { value: 'INCOME', label: '수입' },
  { value: 'TRANSFER', label: '이체' },
]

/** 계좌 칸의 이름(D-04 (6), (17)) */
const accountLabels: Record<TransactionType, string> = { EXPENSE: '계좌', INCOME: '들어온 계좌', TRANSFER: '보내는 계좌' }

/** 환불 구분 고르기(D-04 (12)). 일반 지출은 값이 없다(null) */
type RefundChoice = RefundKind | 'GENERAL'

const REFUND_LABEL = '일반 지출·환불·돌려받음'

const refundOptions: { value: RefundChoice; label: string }[] = [
  { value: 'GENERAL', label: '일반 지출' },
  { value: 'REFUND', label: refundNames.REFUND },
  { value: 'REIMBURSEMENT', label: refundNames.REIMBURSEMENT },
]

/** 고른 구분 바로 아래의 도움말(D-04 (12)). 일반 지출은 없다 */
const refundHelps: Record<RefundKind, string> = {
  REFUND: '환불받은 돈이에요. 원래 지출의 카테고리를 고르면 그 카테고리 지출에서 빠져요.',
  REIMBURSEMENT: '친구에게 돌려받은 돈은 원래 쓴 카테고리의 지출에서 빠져요',
}

/** 수정에서 유형 아래의 도움말(D-04 (2), P-213) */
const TYPE_FIXED = '유형은 바꿀 수 없어요. 바꾸려면 삭제하고 새로 입력해 주세요.'

interface TransactionFieldsProps {
  form: TransactionForm
  /** 보내는 중이라 바꿀 수 없다 */
  readOnly: boolean
  /** "더 보기"를 펼쳤다 */
  moreOpen: boolean
  onMoreOpenChange: (open: boolean) => void
  /**
   * 저장된 거래를 고친다(D-04 수정). 유형은 바꿀 수 없어 고르기 대신 이름만 글자로 보이고(P-213),
   * 열 때 금액에 초점을 두지 않는다(D-04 (3)). 나머지 칸과 검사는 새 입력과 같다.
   */
  editing?: boolean
  /** 새 지출의 카테고리 제안(D-04 (4), P-219). 수정과 고쳐서 보내기에는 없다 */
  suggestion?: Pick<CategorySuggestion, 'help' | 'suggest' | 'pick'>
  /** 유형 위의 장부 고르기(D-04 (32)). 다른 장부로 바꿔 보내기에만 있다 */
  ledgerField?: ReactNode
  /** 장부를 고르기 전이라 계좌·카테고리·결제한 사람 칸이 목록을 읽지 않고 막힌다(D-04 (32), security Q4) */
  listsLocked?: boolean
  /** 수정이면 저장된 거래의 결제한 사람이다(탈퇴는 null, #696). 지금 구성원이 아니어도 그 이름을 보인다 */
  savedPayer?: Person | null
}

/**
 * D-04 새 입력과 수정의 칸(유형, 금액, 가맹점/내용, 카테고리, 계좌, 날짜, 더 보기 아래의 시각, 메모, 지출·수입의 결제한 사람,
 * 지출의 환불 구분).
 * 환불 구분은 수정에서도 바꿀 수 있다(P-213). 웹에는 나누기·할부·반복이 없어 함께 켤 수 없는 규칙을 보일 자리가 없다.
 */
export default function TransactionFields({
  form,
  readOnly,
  moreOpen,
  onMoreOpenChange,
  editing = false,
  suggestion,
  ledgerField,
  listsLocked = false,
  savedPayer,
}: TransactionFieldsProps) {
  const { values, effective, change, control, check } = form
  const categories = useEntryCategories(undefined, !listsLocked)
  const transfer = values.type === 'TRANSFER'
  const foldedId = useId()
  const amount = useRef<HTMLInputElement>(null)
  // 금액은 열리면 앱이 초점을 준다. 한 번도 쓰지 않은 채 다른 칸으로 가면 벗어난 검사를 하지 않고 저장할 때 검사한다
  const amountTouched = useRef(false)

  // 새 입력은 열리면 금액에 초점을 둔다. 빠른 입력이 누르는 순간 올려 둔 화면 키보드가 이어진다. 수정은 두지 않는다
  useEffect(() => {
    if (!editing) amount.current?.focus()
  }, [editing])

  /**
   * 고르는 칸은 고르면 바로 검사한다. 받는 계좌는 보내는 계좌와 같은지 고르는 즉시 본다(D-04 (18)). 받는 계좌를 고른 뒤
   * 보내는 계좌를 바꿔도 같다.
   */
  function picked(field: TransactionField, value: string) {
    const check: TransactionField[] = [field]
    if (transfer && field === 'accountId' && values.toAccountId !== '') check.push('toAccountId')
    change({ [field]: value }, { check })
  }

  function changeType(type: TransactionType) {
    change(typeChange(values, type, (id) => categoryKindOf(categories.data, id)))
  }

  // 금액에서 엔터는 다음 칸(지출·수입은 가맹점/내용, 이체는 보내는 계좌)으로 간다(D-04 키보드 흐름)
  function handleAmountKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    enterToNext(event, transfer ? '[data-field="accountId"]' : '[data-field="payee"]')
  }

  const { error: accountError, ref: accountRef } = control('accountId')
  const { error: toAccountError, ref: toAccountRef } = control('toAccountId')
  const { error: categoryError, ref: categoryRef } = control('categoryId')
  const { error: refundError, ref: refundRef } = control('refundKind')
  const { error: payerError, ref: payerRef } = control('paidBy')

  // 칸 묶음은 흰 카드 한 장이고 안의 칸은 밑줄 칸이다(guide 10.2, 9.3, 10.4). 저장 자리는 카드 밖 맨 아래 그대로다
  return (
    <Card>
      <FieldRows className={styles.cardFields}>
        {ledgerField}
        {editing ? (
          // 다른 칸과 같은 줄 모양이다. 값 글자는 칸 높이의 가운데, 도움말은 그 아래(guide 10.4)
          <Field label="유형" help={TYPE_FIXED} group>
            {() => <p className={styles.typeValue}>{typeOptions.find(({ value }) => value === values.type)?.label}</p>}
          </Field>
        ) : (
          // 유형 고르기는 상자 그대로다(guide 10.4)
          <div className={styles.typeChoice}>
            <SegmentedChoice label="유형" options={typeOptions} value={values.type} onChange={changeType} readOnly={readOnly} />
          </div>
        )}
        <AmountField
          {...control('amount')}
          ref={(element) => {
            control('amount').ref(element)
            amount.current = element
          }}
          label="금액"
          size="large"
          readOnly={readOnly}
          onChange={(amount) => {
            amountTouched.current = true
            change({ amount })
          }}
          onBlur={() => {
            if (amountTouched.current) check('amount')
          }}
          onKeyDown={handleAmountKeyDown}
        />
        {!transfer && (
          <>
            <TextField
              {...control('payee')}
              data-field="payee"
              label="가맹점/내용"
              optional
              placeholder="예: 올래국수"
              enterKeyHint="done"
              autoComplete="off"
              readOnly={readOnly}
              count={{ current: payeeLength(values.payee), max: PAYEE_MAX }}
              onChange={(event) => change({ payee: event.target.value })}
              onBlur={() => {
                check('payee')
                suggestion?.suggest(values.payee)
              }}
              onKeyDown={keepComposingEnter}
            />
            <CategoryField
              ref={categoryRef}
              kind={values.type === 'INCOME' ? 'INCOME' : 'EXPENSE'}
              value={values.categoryId}
              error={categoryError}
              help={suggestion?.help}
              readOnly={readOnly}
              locked={listsLocked}
              onChange={(categoryId) => {
                suggestion?.pick()
                picked('categoryId', categoryId)
              }}
            />
          </>
        )}
        <AccountField
          ref={(element) => {
            accountRef(element)
            element?.setAttribute('data-field', 'accountId')
          }}
          label={accountLabels[values.type]}
          value={effective.accountId}
          error={accountError}
          readOnly={readOnly}
          locked={listsLocked}
          editing={editing}
          onChange={(accountId) => {
            if (accountId !== effective.accountId) picked('accountId', accountId)
          }}
        />
        {transfer && (
          <AccountField
            ref={toAccountRef}
            label="받는 계좌"
            help="카드대금 납부는 은행 계좌에서 카드 계좌로 이체해 입력해요. 지출로 넣으면 두 번 계산돼요."
            value={values.toAccountId}
            error={toAccountError}
            readOnly={readOnly}
            locked={listsLocked}
            editing={editing}
            onChange={(toAccountId) => picked('toAccountId', toAccountId)}
          />
        )}
        <DateField
          {...control('occurredOn')}
          label="날짜"
          readOnly={readOnly}
          onChange={(occurredOn) => change({ occurredOn })}
        />
        <div className={styles.more}>
          <Button
            kind="text"
            aria-expanded={moreOpen}
            aria-controls={foldedId}
            onClick={() => onMoreOpenChange(!moreOpen)}
          >
            <span className={styles.moreLabel}>
              더 보기
              <Icon icon={moreOpen ? CaretUp : CaretDown} size={20} />
            </span>
          </Button>
        </div>
        {/* 접혀 있어도 값은 남고 저장된다. 펼친 칸도 같은 이름 열을 쓴다 */}
        <FieldRows id={foldedId} hidden={!moreOpen} className={styles.folded}>
          <TimeField
            {...control('occurredTime')}
            label="시각"
            optional
            readOnly={readOnly}
            onChange={(occurredTime) => change({ occurredTime })}
            onBlur={() => check('occurredTime')}
          />
          {/* 메모(여러 줄)는 상자 칸 그대로다(guide 10.4) */}
          <TextAreaField
            {...control('memo')}
            look="box"
            label="메모"
            optional
            readOnly={readOnly}
            count={{ current: memoLength(values.memo), max: MEMO_MAX }}
            onChange={(event) => change({ memo: event.target.value })}
            onBlur={() => check('memo')}
          />
          {!transfer && (
            <PayerField
              ref={payerRef}
              label={payerLabelOf(values)}
              value={values.paidBy}
              error={payerError}
              kept={savedPayer}
              readOnly={readOnly}
              locked={listsLocked}
              onChange={(paidBy) => picked('paidBy', paidBy)}
            />
          )}
          {values.type === 'EXPENSE' && (
            // 이름은 화면 읽기에만 둔다. 세 칸의 글자가 무엇을 고르는지 말한다(D-04 (12))
            <Field
              look="box"
              label={REFUND_LABEL}
              labelHidden
              group
              help={values.refundKind === null ? undefined : refundHelps[values.refundKind]}
              error={refundError}
            >
              {({ 'aria-describedby': describedBy }) => (
                <SegmentedChoice
                  ref={refundRef}
                  label={REFUND_LABEL}
                  options={refundOptions}
                  value={values.refundKind ?? 'GENERAL'}
                  onChange={(choice) => change({ refundKind: choice === 'GENERAL' ? null : choice })}
                  readOnly={readOnly}
                  aria-describedby={describedBy}
                />
              )}
            </Field>
          )}
        </FieldRows>
      </FieldRows>
    </Card>
  )
}
