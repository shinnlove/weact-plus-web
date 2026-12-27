import type { ProductKind } from './types'

export interface CategoryDraft {
  kind: ProductKind
  name: string
  description: string
  sortOrder: number
  parentId?: string
  icon?: string
  paused?: boolean
  /** 新增首个子类时确认移动的原上级商品数。 */
  moveProducts?: number
}
export type CategoryUpdate = Omit<CategoryDraft, 'moveProducts'> & { version: number }
export interface Category extends CategoryUpdate {
  id: string
  isRoot?: boolean
  /** 商品款数，包含回收站中的商品 */
  references: number
  recycled: number
}

/** 只展示当前商品集合出现的分类，不因导航排序改变货架或推荐商品的次序。 */
export function visibleCategories(
  products: readonly { category: string; categoryOrder?: number; kind?: ProductKind }[],
) {
  return [
    ...new Set(
      [...products]
        .sort(
          (a, b) =>
            Number(a.kind === 'general') - Number(b.kind === 'general') ||
            (a.categoryOrder ?? Infinity) - (b.categoryOrder ?? Infinity) ||
            a.category.localeCompare(b.category, 'zh-CN'),
        )
        .map((row) => row.category),
    ),
  ]
}
