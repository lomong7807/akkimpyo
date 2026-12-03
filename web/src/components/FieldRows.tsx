import type { ComponentProps } from 'react'
import styles from './Field.module.css'
import { FieldLookContext } from './fieldLook'

/**
 * 밑줄 칸의 줄 묶음(guide 10.4). 안의 칸은 밑줄 칸이 되어 이름 열과 값 열을 함께 쓴다. 이름 열은 가장 긴 이름의 폭이다.
 * 묶음 안에 묶음을 두면 같은 열을 이어 쓴다. 줄이 아닌 것(상자 칸, 고르기, 버튼)은 두 열에 걸친다.
 */
export default function FieldRows({ className, ...rest }: ComponentProps<'div'>) {
  return (
    <FieldLookContext value="underline">
      <div {...rest} className={className ? `${styles.rows} ${className}` : styles.rows} />
    </FieldLookContext>
  )
}
