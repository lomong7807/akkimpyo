import Card from '../../components/Card'
import CategoryIcon from '../../components/CategoryIcon'
import EmptyState from '../../components/EmptyState'
import StatusChip from '../../components/StatusChip'
import type { Category } from './categories'
import { categoryLookOf, uncategorizedLook, type CategoryLook } from './categoryLook'
import styles from './Categories.module.css'

/**
 * 한 구분의 카테고리. 순서는 서버가 정하고 미분류만 맨 아래에 고정한다.
 * 목록 전체가 흰 카드 하나이고 줄마다 이름 앞에 카테고리 아이콘이 있다(plan-b 6.4). 하위 줄은 상위의 아이콘을 따른다.
 * Safari는 점을 없앤 목록을 목록으로 알리지 않으므로 role을 적어 들여쓰기의 뜻을 전한다.
 */
export default function CategoryList({ categories }: { categories: Category[] }) {
  const made = categories.filter((category) => !category.system)
  const uncategorized = categories.filter((category) => category.system)
  return (
    <>
      {made.length === 0 && (
        <div className={styles.empty}>
          <EmptyState description="아직 만든 카테고리가 없어요" />
        </div>
      )}
      <Card>
        <ul role="list" className={styles.list}>
          {made.map(({ id, kind, name, children }) => {
            const look = categoryLookOf(kind, name)
            return (
              <li key={id}>
                <Row name={name} look={look} />
                {children.length > 0 && (
                  <ul role="list" className={`${styles.list} ${styles.children}`}>
                    {children.map((child) => (
                      <li key={child.id}>
                        <Row name={child.name} look={look} />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
          {uncategorized.map(({ id, name }) => (
            <li key={id} className={styles.fixed}>
              <UncategorizedRow name={name} />
            </li>
          ))}
        </ul>
      </Card>
    </>
  )
}

function Row({ name, look }: { name: string; look: CategoryLook }) {
  return (
    <div className={styles.row}>
      <CategoryIcon {...look} size="large" />
      <span className={styles.name}>{name}</span>
    </div>
  )
}

/** 미분류는 이름과 상관없이 회색 원에 태그다(plan-b 5.2) */
function UncategorizedRow({ name }: { name: string }) {
  return (
    <div className={`${styles.row} ${styles.uncategorized}`}>
      <CategoryIcon {...uncategorizedLook} size="large" />
      <div className={styles.text}>
        <div className={styles.name}>{name}</div>
        <div className={styles.helper}>이름을 바꾸거나 지울 수 없어요</div>
      </div>
      <StatusChip>기본</StatusChip>
    </div>
  )
}
