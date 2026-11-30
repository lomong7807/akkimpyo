import Icon, { type IconSvg } from './Icon'
import styles from './CategoryIcon.module.css'

/** 카테고리 색 키(docs/design/guide.md 2.5). 키마다 `--color-category-{키}`(아이콘)와 `-weak`(원 바탕) 토큰이 있다. */
export type CategoryColor =
  | 'food'
  | 'cafe'
  | 'transport'
  | 'housing'
  | 'household'
  | 'health'
  | 'culture'
  | 'shopping'
  | 'gift'
  | 'education'
  | 'salary'
  | 'side-income'
  | 'allowance'
  | 'neutral'

interface CategoryIconProps {
  color: CategoryColor
  /** components/categoryIcons.ts의 Fill 아이콘 */
  icon: IconSvg
  /** large: 40px 원(카테고리 고르기, 목록, 거래 줄). small: 28px 원(거래 입력의 카테고리 칸) */
  size: 'large' | 'small'
}

// 원 안 아이콘의 크기(guide 10.5). small은 B-2(owner 답 대기)가 정해질 때까지 20이다. 답이 오면 이 값을 바꾼다.
const iconSizes = { large: 24, small: 20 } as const

/** 옅은 색 원 위의 카테고리 아이콘. 장식이라 화면 낭독기가 읽지 않는다. 카테고리 이름 글자를 늘 옆에 둔다. */
export default function CategoryIcon({ color, icon, size }: CategoryIconProps) {
  return (
    <span aria-hidden="true" className={`${styles.circle} ${styles[size]} ${styles[color]}`}>
      <Icon icon={icon} size={iconSizes[size]} />
    </span>
  )
}
