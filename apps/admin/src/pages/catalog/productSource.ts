import { importProducts } from './importSource'
import {
  spring,
  type MerchantApi,
  type Product,
  type ProductBatch,
  type ProductDistribution,
} from '@weact/api'
import { erpProducts, receiveStock, stores } from './erpSource'
import { navigationApi } from './categorySource'
import { saveProduct } from './productForm'

export type LedgerRow = {
  product_id: string
  product_number: string
  product_name: string
  product_type: number
  original_price: number
  current_price: number
  units: string
  nav_id: string
  nav_name: string
  macro_path: string
  micro_path: string
  is_new: number
  is_feature: number
  is_preferential: number
  storage_warn: number
  on_shelf: number
  sell_amount: number
  total_storage_left: number
}
export type Balance = {
  product_id: string
  sizecolor_id: string
  product_color: string
  product_size: string
  size_order: string
  bar_code: string
  sell_amount: number
  central_total_sell: number
  sku_storage_left: number
  central_total_left: number
}

const request = spring({ token: () => '' })
export const productPath = '/Admin/ProductManageRequest/'
export async function productPost<T>(method: string, fields: Record<string, string> | URLSearchParams) {
  const response = await request<{ data: T }>(productPath + method, new URLSearchParams(fields))
  return response.data
}

// 仅复用正在执行的读取。写入后回读、退出再登录均不能使用上一次的结果。
function pending<T>(load: (key: string) => Promise<T>) {
  const active = new Map<string, Promise<T>>()
  return (key: string) => {
    const prior = active.get(key)
    if (prior) return prior
    const current = load(key).finally(() => active.delete(key))
    active.set(key, current)
    return current
  }
}
const loadLedger = pending(async () => {
  const items = new Map<string, LedgerRow>()
  for (let page = 1; ; page++) {
    const result = await request<{ rows: LedgerRow[]; total: number }>(
      productPath + 'getAllProduct',
      new URLSearchParams({ page: String(page), rows: '50' }),
    )
    if (!Array.isArray(result.rows) || !Number.isSafeInteger(result.total))
      throw Error('商品列表响应不完整')
    const before = items.size
    for (const row of result.rows) items.set(row.product_id, row)
    if (items.size >= result.total) return [...items.values()]
    if (before === items.size) throw Error('商品列表已变更，请刷新重试')
  }
})
export const ledger = () => loadLedger('')
export const balances = pending(async (pid: string) => {
  const data = await productPost<{ detaillist: Balance[] }>('getProductStorage', { pid })
  if (!Array.isArray(data?.detaillist)) throw Error('未能读取商品库存')
  return data.detaillist
})

export function fromLedger(row: LedgerRow, rows: Balance[], grants?: ProductDistribution): Product {
  return {
    id: row.product_id,
    name: row.product_name,
    code: row.product_number || '',
    kind: row.product_type === 2 ? 'apparel' : 'general',
    categoryId: row.nav_id,
    category: row.nav_name || '未分类',
    unit: row.units,
    originalPrice: Number(row.original_price),
    price: Number(row.current_price),
    active: row.on_shelf === 1,
    description: '',
    image: row.macro_path || row.micro_path || '',
    warningThreshold: Number(row.storage_warn || 0),
    tags: (['new', 'feature', 'preferential'] as const).filter(
      (t) => row[('is_' + t) as 'is_new' | 'is_feature' | 'is_preferential'] === 1,
    ),
    authorizedStoreIds: grants?.branches
      .filter((s) => s.distribution_enabled === 1)
      .map((s) => s.subbranch_id),
    skus: rows.map((s) => ({
      id: s.sizecolor_id,
      barcode: s.bar_code || '',
      color: s.product_color || '',
      size: s.product_size || '',
      stock: Number(s.sku_storage_left),
      sold: Number(s.sell_amount),
      sortOrder: Number(s.size_order),
      transit: 0,
    })),
  }
}
export async function products() {
  const rows = await ledger()
  const data: Product[] = []
  // 限制同时请求数，避免大商品库占满浏览器连接。
  for (let i = 0; i < rows.length; i += 4) {
    data.push(
      ...(await Promise.all(
        rows.slice(i, i + 4).map(async (row) => fromLedger(row, await balances(row.product_id))),
      )),
    )
  }
  return data
}

export async function shelf(ids: string[], active: boolean) {
  await productPost('productFromShelf', { rowdata: ids.join(','), type: active ? 'on' : 'off' })
}
async function batchProducts(action: ProductBatch) {
  const ids = action.ids
  if (!ids.length) throw Error('请选择商品')
  switch (action.type) {
    case 'assign':
      await productPost('cloudOnshelf', { onshelflist: ids.join(','), navid: action.categoryId })
      break
    case 'active':
      await shelf(ids, action.active)
      break
    case 'tag':
      if (action.enabled) await productPost('setProductTag', { pidlist: ids.join(','), tag: action.tag })
      else for (const pid of ids) await productPost('cancelProductTag', { pid, tag: action.tag })
      break
    case 'warning':
      for (const pid of ids)
        await productPost('setStorageWarning', { pid, sn: String(action.threshold) })
      break
    case 'recycle':
      await productPost('recycleProduct', { pidlist: ids.join(',') })
      return []
    default:
      throw Error('此操作需要在商品管理中完成')
  }
  const changed = (await ledger()).filter((p) => ids.includes(p.product_id))
  if (changed.length !== ids.length) throw Error('部分商品状态已变化，请刷新商品列表核对')
  return Promise.all(changed.map(async (r) => fromLedger(r, await balances(r.product_id))))
}
export function catalogApi(): Partial<MerchantApi> {
  return {
    ...navigationApi(),
    importProducts,
    products,
    stores,
    erpProducts,
    receiveStock,
    batchProducts,
    setActive: async (id, active) => (await batchProducts({ type: 'active', ids: [id], active }))[0],
    createProduct: (data) => saveProduct(data),
    updateProduct: (id, data) => saveProduct(data, id),
  }
}

export async function deleteProduct(id: string) {
  await productPost('deleteProduct', { proid: id })
  if ((await ledger()).some((row) => row.product_id === id)) throw Error('删除未确认，请刷新后核对')
}
