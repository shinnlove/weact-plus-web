import type { MerchantApi, Movement, MoveInput, Profile, Sku, Store } from '@weact/api'
import { officeRequest } from './liveOffice'

type StockSku = Sku & { outbound: number; separate?: boolean }
export type StockItem = {
  id: string
  name: string
  code: string
  image?: string
  skus: StockSku[]
  authorizedStoreIds?: string[]
}
export type Destination = Store & { accepts?: string[] }
export type Decision = Exclude<Movement['status'], 'pending'>

type Option = {
  sku: string
  productId: string
  productName: string
  number: string
  color: string
  size: string
  available: number
  inbound: number
  outbound: number
  separate: boolean
}
type Receipt = Pick<Option, 'sku' | 'productId' | 'productName' | 'color' | 'size'> & {
  id: string
  source: string
  target: string
  sourceName: string
  targetName: string
  quantity: number
  state: 'PENDING' | 'RECEIVED' | 'REJECTED' | 'CANCELLED'
  created: number
  resolved: number | null
}
const statuses = {
  PENDING: 'pending',
  RECEIVED: 'received',
  REJECTED: 'rejected',
  CANCELLED: 'cancelled',
} as const
const date = (seconds: number) => new Date(seconds * 1000).toISOString()

// Java 的 options / ledger 多返回下一页首行，不能将它在两页中各记一次。
function pageOf<T>(values: T[]) {
  if (!Array.isArray(values)) throw Error('仓库回执不完整')
  return { rows: values.slice(0, 20), more: values.length > 20 }
}
function group(options: Option[]) {
  const map = new Map<string, StockItem>()
  for (const item of options) {
    const product = map.get(item.productId) ?? {
      id: item.productId,
      code: item.number || item.productId,
      name: item.productName,
      skus: [] as StockSku[],
    }
    product.skus.push({
      id: item.sku,
      color: item.color,
      size: item.size,
      stock: item.available,
      transit: item.inbound,
      outbound: item.outbound,
      separate: item.separate,
    })
    map.set(product.id, product)
  }
  return Array.from(map.values())
}

export function stockOffice(
  api: MerchantApi,
  profile: Profile,
  request: typeof officeRequest | null = __WEACT_BACKEND__ === 'api' ? officeRequest : null,
) {
  const admin = profile.scope === 'admin'
  const prefix = (admin ? '/Admin/' : '/Subbranch/') + 'Inventory/'
  const warehouse = request && admin ? '' : profile.storeId
  const can = (access: string) => profile.permissions.includes(access)
  const canCreate = can(request ? 'inventory:dispatch' : 'movement:create')
  const canGrant = admin && can(request ? 'inventory:grant' : 'product:authorize')
  const canSettle = can('inventory:settle')
  const keys = new Map<string, string>()
  function record(row: Receipt): Movement {
    if (!row.id || !Object.hasOwn(statuses, row.state)) throw Error('未取得有效单据状态，请核对调拨流水')
    const pending = row.state === 'PENDING' && canSettle
    return {
      id: row.id,
      targetId: row.target,
      sourceName: row.sourceName,
      targetName: row.targetName,
      productId: row.productId,
      productName: row.productName || row.productId,
      productCode: row.sku,
      createdAt: date(row.created),
      resolvedAt: row.resolved ? date(row.resolved) : undefined,
      lines: [{ skuId: row.sku, quantity: row.quantity, color: row.color, size: row.size }],
      status: statuses[row.state],
      canReceive: pending && row.target === warehouse,
      canCancel: pending && row.source === warehouse,
      note: '',
    }
  }
  async function catalog(term: string, page: number) {
    if (request) {
      const { rows, more } = pageOf(
        await request<Option[]>(prefix + 'options?' + new URLSearchParams({ term, page: String(page) })),
      )
      return { items: group(rows), more }
    }
    const [products, docs] = await Promise.all([api.products(), api.movements()])
    const outgoing = new Map<string, number>()
    for (const doc of docs) {
      if (doc.status !== 'pending' || doc.targetId === warehouse) continue
      for (const line of doc.lines)
        outgoing.set(line.skuId, (outgoing.get(line.skuId) || 0) + line.quantity)
    }
    const items = products
      .filter((p) =>
        [p.name, p.code, p.id, ...p.skus.map((s) => s.id)].some((v) =>
          v.toLowerCase().includes(term.toLowerCase()),
        ),
      )
      .map((p) => ({ ...p, skus: p.skus.map((s) => ({ ...s, outbound: outgoing.get(s.id) || 0 })) }))
    return { items, more: false }
  }
  async function destinations(item: StockItem) {
    if (!canCreate) return []
    let stores: Destination[]
    if (request) {
      const available = new Map<string, Destination>()
      // 同一款的不同规格可能没有相同的门店货位。每次最多并行查询四个规格。
      const skus = item.skus.filter((s) => s.stock > 0)
      for (let i = 0; i < skus.length; i += 4) {
        const part = skus.slice(i, i + 4)
        const listings = await Promise.all(
          part.map((s) =>
            request<Pick<Store, 'id' | 'name'>[]>(
              prefix + 'targets?' + new URLSearchParams({ sku: s.id }),
            ),
          ),
        )
        listings.forEach((list, j) => {
          if (!Array.isArray(list)) throw Error('未取得收货门店')
          for (const store of list) {
            const info: Destination = available.get(store.id) || {
              ...store,
              region: '同城',
              accepts: [],
            }
            info.accepts!.push(part[j].id)
            available.set(store.id, info)
          }
        })
      }
      stores = Array.from(available.values())
    } else {
      stores = (await api.stores()).filter(
        (s) => s.id !== warehouse && item.authorizedStoreIds?.includes(s.id),
      )
    }
    if (!admin) stores.push({ id: request ? '' : 'cloud', name: '云总库 · 退回总部', region: '总部' })
    return stores
  }
  async function ledger(page: number, pending: boolean) {
    if (!request)
      return {
        rows: (await api.movements()).filter((m) => !pending || m.status === 'pending'),
        more: false,
      }
    const { rows, more } = pageOf(
      await request<Receipt[]>(
        prefix + 'ledger?' + new URLSearchParams({ page: String(page), pending: String(pending) }),
      ),
    )
    return { rows: rows.map(record), more }
  }
  // 一个规格一笔 Java 事务。确认每一笔后立即交付回执，调用方只保留尚未成功的数量。
  async function dispatch(input: MoveInput, confirmed: (row: Movement) => void) {
    if (!canCreate) throw Error('没有出库权限')
    if (!request) {
      confirmed(await api.move(input))
      return
    }
    for (const line of input.lines) {
      const shape = JSON.stringify([input.productId, line.skuId, input.targetId, line.quantity])
      const key = keys.get(shape) || crypto.randomUUID()
      keys.set(shape, key)
      const row = await request<Receipt>(
        prefix + 'dispatch',
        new URLSearchParams({
          sku: line.skuId,
          target: input.targetId,
          quantity: String(line.quantity),
          key,
        }),
      )
      if (
        row.sku !== line.skuId ||
        row.productId !== input.productId ||
        row.source !== warehouse ||
        row.target !== input.targetId ||
        row.quantity !== line.quantity
      )
        throw Error('出库回执不匹配，请核对调拨流水')
      const receipt = record(row)
      keys.delete(shape)
      if (receipt.status === 'cancelled' || receipt.status === 'rejected')
        throw Error('原单 ' + receipt.id + ' 已撤销或拒收，请核对库存后重新提交')
      confirmed(receipt)
    }
  }
  async function settle(row: Movement, decision: Decision) {
    const cancel = decision === 'cancelled'
    if (row.status !== 'pending' || !(cancel ? row.canCancel : row.canReceive))
      throw Error('无权处理此单据')
    const updated = request
      ? record(
          await request<Receipt>(
            prefix + 'settle',
            new URLSearchParams({ id: row.id, state: decision.toUpperCase() }),
          ),
        )
      : cancel
        ? await api.cancel(row.id)
        : decision === 'rejected'
          ? await api.reject(row.id)
          : await api.receive(row.id)
    if (updated.id !== row.id || updated.status !== decision) throw Error('结案回执不匹配，请刷新核对')
    return updated
  }
  return {
    catalog,
    destinations,
    ledger,
    dispatch,
    settle,
    canCreate,
    canGrant,
    allowsNote: !request,
  }
}
