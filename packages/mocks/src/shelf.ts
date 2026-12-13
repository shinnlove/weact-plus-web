import type { StockedProduct } from './fixtures'

/** 线上云总店只用线上仓。实体店的可售状态由各店独立维护。 */
export function onShelf(product: StockedProduct, storeId: string) {
  if (product.recycledAt || !product.byStore[storeId]) return false
  if (storeId === 'online') return product.active && product.delivery !== 'pickup'
  return storeId !== 'cloud' && product.branchActive[storeId] === true
}
