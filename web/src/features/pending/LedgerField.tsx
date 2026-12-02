import type { Ref } from 'react'
import OptionList from '../../components/OptionList'
import PickerField from '../../components/PickerField'
import { MOVED_HELP, REFUSED_LEDGER, type LedgerMove } from './ledgerMove'

/** D-04 (32) 장부 고르기 칸. 판은 다른 고르기 칸과 같은 공통 펼친 판이다(designer #102) */
export default function LedgerField({ move, readOnly, ref }: { move: LedgerMove; readOnly: boolean; ref: Ref<HTMLButtonElement> }) {
  const { ledger, shown, targets, choose } = move
  return (
    <PickerField
      ref={ref}
      label="장부"
      valueText={shown?.name ?? ''}
      error={ledger ? undefined : REFUSED_LEDGER}
      help={ledger ? MOVED_HELP : undefined}
      readOnly={readOnly}
    >
      {({ close, focusVisible }) => (
        <OptionList
          label="장부"
          searchable={false}
          sections={[{ options: targets.map(({ id, name }) => ({ value: id, label: name })) }]}
          value={ledger?.id ?? ''}
          focusVisible={focusVisible}
          onSelect={(id) => {
            const next = targets.find((target) => target.id === id)
            if (next) choose(next)
            close()
          }}
        />
      )}
    </PickerField>
  )
}
