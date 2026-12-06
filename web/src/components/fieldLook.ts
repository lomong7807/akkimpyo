import { createContext, use } from 'react'

/** 칸 모양. 상자 칸(00-common 5.2)과 밑줄 칸(guide 10.4, 거래 입력의 칸 묶음 카드 안) */
export type FieldLook = 'box' | 'underline'

/** 둘레가 정하는 칸 모양. 밑줄 칸 묶음(FieldRows)이 'underline'으로 정한다. */
export const FieldLookContext = createContext<FieldLook>('box')

/** 칸의 모양. 칸이 정하지 않았으면 둘레(FieldRows)가 정한다. */
export function useFieldLook(look?: FieldLook): FieldLook {
  const around = use(FieldLookContext)
  return look ?? around
}
