import type { CategoryColor } from '../../components/CategoryIcon'
import {
  ArrowsLeftRightFill,
  BasketFill,
  BookOpenFill,
  BusFill,
  CoffeeFill,
  CoinsFill,
  DotsThreeCircleFill,
  FilmSlateFill,
  FirstAidFill,
  ForkKnifeFill,
  GiftFill,
  HandCoinsFill,
  HouseFill,
  MoneyFill,
  ShoppingBagFill,
  TagFill,
} from '../../components/categoryIcons'
import type { IconSvg } from '../../components/Icon'
import type { CategoryKind } from './categories'

/** 카테고리 아이콘의 색 키와 아이콘(docs/design/guide.md 2.5). 색 키와 아이콘은 따로 잇는다. */
export interface CategoryLook {
  color: CategoryColor
  icon: IconSvg
}

/** 미분류. 사용자가 만든 카테고리와 이름을 바꾼 기본 카테고리도 같은 회색 원에 태그다. */
export const uncategorizedLook: CategoryLook = { color: 'neutral', icon: TagFill }

/** 이체. 이체 거래에는 카테고리가 없다. */
export const transferLook: CategoryLook = { color: 'neutral', icon: ArrowsLeftRightFill }

const etcLook: CategoryLook = { color: 'neutral', icon: DotsThreeCircleFill }

/*
 * 서버 응답에 키가 없어 가입할 때 서버가 넣는 기본 카테고리의 이름(P-223, 서버 DefaultCategories)으로 잇는다(guide 10.10 B-5).
 * 기본 이름을 바꾸면 회색이 되고, 기본 이름과 같게 만든 카테고리는 색이 붙는다.
 */
const defaults: Record<CategoryKind, ReadonlyMap<string, CategoryLook>> = {
  EXPENSE: new Map<string, CategoryLook>([
    ['식비', { color: 'food', icon: ForkKnifeFill }],
    ['카페·간식', { color: 'cafe', icon: CoffeeFill }],
    ['교통', { color: 'transport', icon: BusFill }],
    ['주거·통신', { color: 'housing', icon: HouseFill }],
    ['생활용품', { color: 'household', icon: BasketFill }],
    ['의료·건강', { color: 'health', icon: FirstAidFill }],
    ['문화·여가', { color: 'culture', icon: FilmSlateFill }],
    ['쇼핑', { color: 'shopping', icon: ShoppingBagFill }],
    ['경조사·선물', { color: 'gift', icon: GiftFill }],
    ['교육', { color: 'education', icon: BookOpenFill }],
    ['기타', etcLook],
    ['미분류', uncategorizedLook],
  ]),
  INCOME: new Map<string, CategoryLook>([
    ['급여', { color: 'salary', icon: MoneyFill }],
    ['부수입', { color: 'side-income', icon: CoinsFill }],
    ['용돈', { color: 'allowance', icon: HandCoinsFill }],
    ['기타', etcLook],
    ['미분류', uncategorizedLook],
  ]),
}

/** 최상위 카테고리의 색과 아이콘. 하위 카테고리는 상위의 것을 쓴다. */
export function categoryLookOf(kind: CategoryKind, name: string): CategoryLook {
  return defaults[kind].get(name) ?? uncategorizedLook
}
