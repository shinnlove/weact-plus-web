import type { Dashboard, Profile } from '@weact/api'

type Order = {
  id: string
  placedAt: number
  paid: number
  accepted: number
  stage: number
  amount: number
  disputed: number
  pickup: number
}
type Stock = {
  sku: string
  productName: string
  number: string
  available: number
  inbound: number
  color: string
  size: string
}
type Read = <T>(url: string) => Promise<T>
const day = (ms: number) => new Date(ms + 8 * 3600_000).toISOString().slice(0, 10)

// Console 每页的第 21 行只是下一页标记。避免为显示工作台而下载全部历史订单。
export async function overview(profile: Profile, read: Read, now = Date.now()): Promise<Dashboard> {
  const base = profile.scope === 'admin' ? '/Admin/' : '/Subbranch/'
  const can = (key: string) => profile.permissions.includes(key)
  const dates = Array.from({ length: 7 }, (_, i) => day(now - (6 - i) * 86400000))
  let limited = false
  async function orders() {
    const rows = new Map<string, Order>()
    if (!can('orders')) return []
    for (let page = 1; page <= 5; page++) {
      const slice = await read<Order[]>(base + 'Console/orders?page=' + page)
      if (!Array.isArray(slice)) throw Error('未取得订单')
      for (const row of slice.slice(0, 20)) rows.set(row.id, row)
      if (slice.length <= 20 || day(slice[20].placedAt * 1000) < dates[0]) break
      if (page === 5) limited = true
    }
    return [...rows.values()].filter(
      (x) => day(x.placedAt * 1000) >= dates[0] && day(x.placedAt * 1000) <= dates[6],
    )
  }
  const [list, skus] = await Promise.all([
    orders(),
    can('allocate') ? read<Stock[]>(base + 'Inventory/options?page=1&term=') : [],
  ])
  const paid = list.filter((o) => o.paid === 1 && o.stage >= 0)
  const sales = can('orders')
    ? dates.map((date) => ({
        date,
        value:
          paid
            .filter((o) => day(o.placedAt * 1000) === date)
            .reduce((n, o) => n + Math.round(Number(o.amount) * 100), 0) / 100,
      }))
    : []
  const pending = paid.filter((o) => o.stage === 1 && !o.disputed)
  const todos: Dashboard['todos'] = []
  const metrics: Dashboard['metrics'] = []
  if (can('orders')) {
    const trend = sales.map((x) => x.value)
    const today = paid.filter((o) => day(o.placedAt * 1000) === dates[6]).length
    metrics.push(
      {
        label: '今日已付订单金额',
        value: '¥' + trend[6].toFixed(2),
        comparison: '按下单日 · 未扣售后',
        trend,
      },
      {
        label: '今日已付订单',
        value: String(today),
        comparison: '笔',
        trend: dates.map((d) => paid.filter((o) => day(o.placedAt * 1000) === d).length),
      },
    )
    for (const [label, set] of [
      ['待接单', pending.filter((o) => !o.accepted)],
      ['待发货', pending.filter((o) => o.accepted && !o.pickup)],
      ['待自提', pending.filter((o) => o.accepted && o.pickup)],
    ] as const)
      todos.push({ label, count: set.length, path: '/orders' })
    metrics.push({
      label: '待履约',
      value: String(pending.length),
      comparison: '近 7 日下单',
      trend: [],
    })
  }
  const sample = skus.slice(0, 20)
  if (can('allocate')) {
    const count = sample.reduce((sum, s) => sum + s.inbound, 0)
    metrics.push({
      label: '在途待收',
      value: String(count),
      comparison: skus.length > 20 ? '前 20 个规格 · 件' : '件',
      trend: [],
    })
    todos.push({
      label: skus.length > 20 ? '待收货（前 20 个规格）' : '待收货',
      count,
      path: '/movements',
    })
  }
  return {
    sales,
    metrics,
    todos,
    bestsellers: [],
    summary: {
      scope: limited ? '最近 100 笔内的近 7 日订单' : '近 7 日下单 · 未扣售后',
      stock: sample
        .slice(0, 3)
        .map((s) => ({
          id: s.sku,
          name: s.productName,
          code: [s.number, s.color, s.size].filter(Boolean).join(' · '),
          count: s.available,
          image: '',
        })),
    },
  }
}
