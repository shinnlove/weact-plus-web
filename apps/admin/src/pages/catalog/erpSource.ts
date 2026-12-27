import type { Product, ProductDistribution, StockReceipt, Store } from '@weact/api'
import { officeRequest } from '@weact/ui/liveOffice'
import { balances, fromLedger, ledger, productPost, type Balance } from './productSource'

type Shop = { subbranch_id: string; subbranch_name: string; province?: string; city?: string }
export async function stores(): Promise<Store[]> {
  const { shoplist } = await productPost<{ shoplist: Shop[] }>('getAllShop', {})
  if (!Array.isArray(shoplist)) throw Error('未取得分店列表')
  return shoplist
    .filter((s) => !['0', '1'].includes(s.subbranch_id))
    .map((s) => ({
      id: s.subbranch_id,
      name: s.subbranch_name,
      region: [s.province, s.city].filter(Boolean).join(' '),
    }))
}

type Pending = { id: string; target: string; sku: string; quantity: number; state: string }
async function pendingReceipts() {
  const incoming = new Map<string, number>()
  const seen = new Set<string>()
  for (let page = 1; ; page++) {
    const docs = await officeRequest<Pending[]>('/Admin/Inventory/ledger?pending=true&page=' + page)
    if (!Array.isArray(docs)) throw Error('未取得在途库存')
    const before = seen.size
    // 第 21 条为下一页首行。
    for (const doc of docs.slice(0, 20)) {
      if (seen.has(doc.id) || doc.state !== 'PENDING') continue
      seen.add(doc.id)
      const key = (doc.target || 'cloud') + '|' + doc.sku
      incoming.set(key, (incoming.get(key) || 0) + doc.quantity)
    }
    if (docs.length <= 20) return incoming
    if (seen.size === before) throw Error('在途库存已变化，请刷新核对')
  }
}

function cloudProduct(item: Product, stocks: Balance[], incoming = new Map<string, number>()): Product {
  return {
    ...item,
    skus: item.skus.map((s, i) => ({
      ...s,
      stock: Number(stocks[i].central_total_left),
      sold: Number(stocks[i].central_total_sell),
      transit: incoming.get('cloud|' + s.id) || 0,
    })),
  }
}
async function snapshot() {
  const [rows, permissions] = await Promise.all([
    ledger(),
    officeRequest<string[]>('/Admin/Console/actions'),
  ])
  const mayReadBranches = permissions.includes('inventory:grant')
  const incoming = permissions.includes('allocate') ? await pendingReceipts() : new Map<string, number>()
  const result = new Map<string, Product[]>()
  function add(store: string, p: Product) {
    const items = result.get(store) || []
    items.push(p)
    result.set(store, items)
  }
  // 商品详情和销售资格各一组读取，避免全量商品及各门店分别重复拉取。
  for (let start = 0; start < rows.length; start += 3) {
    const batch = await Promise.all(
      rows.slice(start, start + 3).map(async (row) => {
        const pid = row.product_id
        const [stocks, grants] = await Promise.all([
          balances(pid),
          mayReadBranches
            ? officeRequest<ProductDistribution>(
                '/Admin/SubbranchProduct/distributeProduct?' + new URLSearchParams({ pid }),
              )
            : undefined,
        ])
        return { item: fromLedger(row, stocks, grants), stocks, grants }
      }),
    )
    for (const { item, stocks, grants } of batch) {
      item.receiptNotes = false
      add('online', item)
      add('cloud', cloudProduct(item, stocks, incoming))
      if (!grants) continue
      const byStore = new Map<string, Map<string, number>>()
      for (const s of grants.branch_sku) {
        const stock = byStore.get(s.subbranch_id) || new Map<string, number>()
        stock.set(s.sizecolor_id, Number(s.available))
        byStore.set(s.subbranch_id, stock)
      }
      for (const branch of grants.branches) {
        if (branch.distribution_enabled !== 1) continue
        const id = branch.subbranch_id
        const stock = byStore.get(id)
        add(id, {
          ...item,
          active: branch.on_shelf === 1,
          skus: item.skus.map((s) => ({
            ...s,
            stock: stock?.get(s.id) ?? 0,
            sold: undefined,
            transit: incoming.get(id + '|' + s.id) || 0,
          })),
        })
      }
    }
  }
  return result
}
let pending: ReturnType<typeof snapshot> | undefined
export async function erpProducts(storeId: string): Promise<Product[]> {
  pending ??= snapshot().finally(() => {
    pending = undefined
  })
  return (await pending).get(storeId) ?? []
}

export async function receiveStock(id: string, data: StockReceipt): Promise<Product> {
  const { quantity, storeId, skuId, expectedStock } = data
  if (
    !['cloud', 'online'].includes(storeId) ||
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > 999999
  )
    throw Error('请核对入库范围和数量')
  const cloud = storeId === 'cloud'
  const [rows, before] = await Promise.all([ledger(), balances(id)])
  const row = rows.find((r) => r.product_id === id)
  const stock = (stocks: Balance[]) => {
    const sku = stocks.find((s) => s.sizecolor_id === skuId)
    return Number(cloud ? sku?.central_total_left : sku?.sku_storage_left)
  }
  if (!row || stock(before) !== expectedStock) throw Error('库存已变更，请关闭并刷新后重试')
  // Java 增量入库没有幂等键。发送后只能回读核对，不能自动重发。
  try {
    const result = await productPost<string>('setNewStorage', {
      scid: skuId,
      nosa: cloud ? '0' : String(quantity),
      ncsa: cloud ? String(quantity) : '0',
    })
    if (result !== skuId) throw Error('入库回执的规格不符')
    const after = await balances(id)
    if (stock(after) !== expectedStock + quantity) throw Error('最新库存与预期不符')
    const item = fromLedger(row, after)
    return cloud ? cloudProduct(item, after) : item
  } catch (error) {
    const reason = error instanceof Error ? error.message : '入库未获确认'
    throw Object.assign(Error(reason + '。请先刷新核对库存，避免重复入库。'), { requiresRefresh: true })
  }
}
