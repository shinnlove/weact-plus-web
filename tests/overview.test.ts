import test from 'node:test'
import assert from 'node:assert/strict'
import type { Profile } from '@weact/api'
import { links } from '../packages/ui/src/navigation'
import { overview } from '../packages/ui/src/overview'
import { officeMenus } from '../packages/ui/src/liveOffice'

const user: Profile = {
  scope: 'admin',
  username: 'operator',
  name: '测试',
  brand: '测试品牌',
  role: '管理员',
  storeId: '',
  storeName: '',
  plan: '',
  menus: [],
  permissions: [],
}
test('账号仅持有查看权时，不展示导入，不向无权限的接口取数据', async () => {
  const menu = (keys: string[]) => links(officeMenus('admin', keys)).map((m) => m.path)
  assert.deepEqual(menu(['products', 'inventory:grant', '../outside']), [
    '/dashboard',
    '/products',
    '/categories',
  ])
  assert.ok(menu(['products', 'create']).includes('/import'))
  const empty = await overview(user, async () => assert.fail('不应发起请求'))
  assert.deepEqual(empty.sales, [])
  assert.deepEqual(empty.todos, [])
  const paths = links(officeMenus('subbranch', ['allocate', 'inventory:dispatch'])).map((m) => m.path)
  assert.deepEqual(paths, ['/dashboard', '/transfer', '/movements'])
})
test('分店工作台按上海下单日计价，排除未付款、过期和下一页预读行', async () => {
  const now = Date.parse('2026-12-27T16:05:00Z')
  const row = {
    paid: 1,
    accepted: 0,
    disputed: 0,
    stage: 1,
    amount: 0.29,
    placedAt: now / 1000,
    pickup: 0,
  }
  const head = Array.from({ length: 20 }, (_, i) => ({ ...row, id: String(i), paid: i === 3 ? 0 : 1 }))
  const yesterday = { ...row, id: 'y', placedAt: now / 1000 - 3600, accepted: 1, pickup: 1 }
  const expired = { ...row, id: 'old', placedAt: now / 1000 - 86400 * 7 }
  const seen: string[] = []
  const read = async <T>(path: string) => {
    seen.push(path)
    return (path.endsWith('=1') ? [...head, yesterday] : [yesterday, expired]) as T
  }
  const board = await overview({ ...user, scope: 'subbranch', permissions: ['orders'] }, read, now)
  assert.deepEqual(seen, ['/Subbranch/Console/orders?page=1', '/Subbranch/Console/orders?page=2'])
  assert.deepEqual(board.sales.slice(-2), [
    { date: '2026-12-27', value: 0.29 },
    { date: '2026-12-28', value: 5.51 },
  ])
  assert.deepEqual(
    board.todos.map((t) => t.count),
    [19, 0, 1],
  )
})
test('库存概览不累计预读规格，失败时不以演示数字替代', async () => {
  const account = { ...user, permissions: ['allocate'] }
  const board = await overview(account, async <T>(path: string) => {
    assert.match(path, /^\/Admin\/Inventory\/options/)
    return Array.from({ length: 21 }, (_, i) => ({
      sku: String(i),
      productName: '上衣',
      inbound: i === 20 ? 100 : 1,
      available: 4,
    })) as T
  })
  assert.equal(board.todos[0].count, 20)
  assert.equal(board.summary?.stock.length, 3)
  await assert.rejects(
    overview(account, async () => {
      throw Error('门店库存不可用')
    }),
    /门店库存不可用/,
  )
})

// 第五页的预读行决定是否提示截断，但不能计入金额或待办。
const windowStart = Date.parse('2025-12-28T00:00:00+08:00') / 1000
for (const [scenario, nextTime, limited] of [
  ['恰好 100 笔', undefined, false],
  ['第 101 笔恰在上海七日窗口起点', windowStart, true],
  ['第 101 笔早于窗口一秒', windowStart - 1, false],
] as const) {
  test('总店工作台最多读取五页：' + scenario, async () => {
    const now = Date.parse('2026-01-03T12:00:00+08:00')
    const orders = Array.from({ length: 100 }, (_, i) => ({
      id: String(i + 1),
      placedAt: i === 99 ? windowStart : now / 1000,
      amount: i === 99 ? 2 : 1,
      paid: 1,
      stage: 1,
      accepted: 0,
      disputed: 0,
      pickup: 0,
    }))
    if (nextTime !== undefined) {
      orders.push({ ...orders[0], id: '101', placedAt: nextTime, amount: 999 })
    }

    let page = 0
    const read = async <T>(path: string) => {
      page++
      assert.equal(path, '/Admin/Console/orders?page=' + page)
      assert.ok(page <= 5, '不应继续请求第六页')
      const offset = (page - 1) * 20
      return orders.slice(offset, offset + 21) as T
    }
    const board = await overview({ ...user, permissions: ['orders'] }, read, now)
    assert.equal(page, 5)
    assert.deepEqual(board.sales[0], { date: '2025-12-28', value: 2 })
    assert.deepEqual(board.sales[6], { date: '2026-01-03', value: 99 })
    assert.equal(board.todos.find((item) => item.label === '待接单')?.count, 100)
    assert.equal(board.summary?.scope, limited ? '最近 100 笔内的近 7 日订单' : '近 7 日下单 · 未扣售后')
  })
}
