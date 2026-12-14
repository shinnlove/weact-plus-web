import type { Dashboard, Product, Profile } from '@weact/api'
import type { Ledger } from './fixtures'
import { visibleMovements, visibleProducts } from './inventory'

const countStock = (product: Product) => product.skus.reduce((n, item) => n + item.stock, 0)
const localDay = (time: number) => new Date(time + 8 * 3600000).toISOString().slice(0, 10)
const currency = (value: number) =>
  value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** 看板、列表和筛选共用同一账本。成交金额以元展示，累加时保留分。 */
export function dashboard(db: Ledger, actor: Profile): Dashboard {
  const admin = actor.scope === 'admin'
  const products = visibleProducts(db, actor)
  const stock = products.reduce((n, p) => n + countStock(p), 0)
  const unavailable = products.filter((p) => !p.active).length
  const low = products.filter((p) =>
    admin
      ? p.warningThreshold > 0 && p.skus.some((s) => s.stock <= p.warningThreshold)
      : p.warningThreshold > 0 && countStock(p) <= p.warningThreshold,
  ).length
  const warning = admin ? '规格库存预警' : '低库存商品'
  const todos = [
    { label: warning, count: low, path: '/products?low=1' },
    { label: '已下架商品', count: unavailable, path: '/products?status=inactive' },
    { label: admin ? '全部商品' : '本店商品', count: products.length, path: '/products' },
  ]
  const metrics = [
    {
      label: admin ? '云总库可用库存（件）' : '本店可用库存（件）',
      value: stock.toLocaleString('zh-CN'),
      comparison: '共 ' + products.length + ' 款商品',
      trend: [] as number[],
    },
    {
      label: warning + '（款）',
      value: String(low),
      comparison: admin ? '按规格预警值统计' : '按本店整款库存预警值统计',
      trend: [] as number[],
    },
  ]
  if (actor.permissions.includes('movement:read')) {
    const pending = visibleMovements(db, actor).filter(
      (doc) => doc.status === 'pending' && (admin || doc.targetId === actor.storeId),
    )
    const label = admin ? '待收货分拨单' : '本店待收货'
    todos.unshift({ label, count: pending.length, path: '/movements?status=pending' })
    const pieces = pending.flatMap((doc) => doc.lines).reduce((total, line) => total + line.quantity, 0)
    metrics[1] = {
      label: label + '（笔）',
      value: String(pending.length),
      comparison: pieces + ' 件在途',
      trend: [],
    }
  }
  if (!actor.permissions.includes('order:read')) {
    metrics.unshift(
      {
        label: '已上架商品（款）',
        value: String(products.length - unavailable),
        comparison: '含已上架的缺货商品',
        trend: [],
      },
      { label: '已下架商品（款）', value: String(unavailable), comparison: '不含回收站商品', trend: [] },
    )
    return { metrics, todos, sales: [], bestsellers: [] }
  }
  const orders = db.orders.filter((o) => admin || o.storeId === actor.storeId)
  const waiting = orders.filter((o) => o.status === 'paid').length
  todos.unshift({ label: '待发货订单', count: waiting, path: '/orders?status=paid' })
  todos.pop()
  if (actor.permissions.includes('refund:read')) {
    const count = orders.filter((o) => o.status === 'refund_pending').length
    todos.unshift({
      label: admin ? '待审核退款' : '本店待处理售后',
      count,
      path: '/refunds?status=pending',
    })
    todos.pop()
  }
  const now = Date.now()
  const dates = Array.from({ length: 7 }, (_, i) => localDay(now - (6 - i) * 86400000))
  const counts = dates.map(() => 0),
    amounts = dates.map(() => 0)
  const sold = new Map<string, number>()
  for (const order of orders) {
    const index = dates.indexOf(localDay(Date.parse(order.createdAt)))
    if (index < 0) continue
    counts[index]++
    // 退款审核未完成时保留实付金额，实际退款完成后从原下单日的统计中扣除。
    if (!order.paidAmount) continue
    amounts[index] += Math.round(order.paidAmount * 100)
    if (order.status === 'refunded') {
      amounts[index] -= Math.round((order.refund?.amount ?? order.paidAmount) * 100)
      continue
    }
    for (const item of order.items)
      sold.set(item.productId, (sold.get(item.productId) ?? 0) + item.quantity)
  }
  const totals = amounts.map((value) => value / 100)
  const sales = dates.map((date, index) => ({ date, value: totals[index] }))
  metrics.unshift(
    {
      label: admin ? '今日销售额（元）' : '今日实收（元）',
      value: currency(totals[6]),
      comparison: '昨日 ¥' + currency(totals[5]),
      trend: totals,
    },
    {
      label: '今日订单（笔）',
      value: String(counts[6]),
      comparison: '昨日 ' + counts[5] + ' 笔',
      trend: counts,
    },
  )
  const bestsellers = products
    .filter((p) => sold.has(p.id))
    .map(({ id, name, code, image }) => ({ id, name, code, image, count: sold.get(id)! }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)
  return { metrics, todos, sales, bestsellers }
}
