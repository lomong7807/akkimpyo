import { createContext } from 'react'

/** 비밀번호 재설정 링크(A-06)에서 읽은 값. 주소에서 지운 뒤 화면에 넘긴다. 링크에 없었으면 없다 */
export const ResetLinkToken = createContext<string | undefined>(undefined)
