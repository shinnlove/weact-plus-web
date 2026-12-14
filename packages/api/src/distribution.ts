import { spring, type WireOptions } from './trade'

/** SubbranchProductController 返回的是顶层 ProductDistributionVO，没有 data 包装。 */
export type BranchListing = {
  subbranch_id: string
  subbranch_name: string
  sub_pro_id: string | null
  on_shelf: number | null
  closed_status: number
  distribution_enabled: number
  current_storage: number
}
export type ProductDistribution = {
  branches: BranchListing[]
  head_sku: { sizecolor_id: string; product_size: string; product_color: string; available: number }[]
  branch_sku: {
    sub_sku_id: string
    subbranch_id: string
    sizecolor_id: string
    sku_color: string
    sku_size: string
    available: number
  }[]
}
export function distributionClient(options: WireOptions) {
  const send = spring(options)
  return {
    categories: (kind: 'apparel' | 'general', id = '-1') =>
      send<{ id: string; text: string; state: 'open' | 'closed' }[]>(
        '/Admin/ProductManageRequest/getAllCategory?' +
          new URLSearchParams({ id, type: kind === 'apparel' ? '2' : '5' }),
      ),
    read: (pid: string) =>
      send<ProductDistribution>(
        '/Admin/SubbranchProduct/distributeProduct?' + new URLSearchParams({ pid }),
      ),
    async save(products: string[], stores: string[]) {
      if (!products.length) throw new Error('请选择要授权的商品')
      const batch = products.length > 1
      const result = await send<{ errCode: number; errMsg: string }>(
        '/Admin/SubbranchProductRequest/' + (batch ? 'batchAllocateProduct' : 'handleDistributor'),
        new URLSearchParams({
          [batch ? 'pidlist' : 'pid']: products.join(','),
          sidlist: stores.join(','),
        }),
      )
      if (result.errCode !== 0) throw new Error(result.errMsg || '未收到保存结果')
    },
  }
}
