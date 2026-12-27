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
