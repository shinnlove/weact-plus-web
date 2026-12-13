import type { Account, Dashboard, MerchantApi, Product, Profile, Scope } from '@weact/api'
import { demoPassword, loginChoices, profileFor, seedLedger, users } from './fixtures'
import type { Ledger } from './fixtures'
import {
  authorize,
  destinations,
  fail,
  finalize,
  lookup,
  presentProduct,
  saveProduct,
  submit,
  visibleMovements,
  visibleProducts,
} from './inventory'

export const accounts: Record<Scope, Account[]> = {
  admin: loginChoices('admin'),
  subbranch: loginChoices('subbranch'),
}

const ledgerKey = 'weact:demo:stock:v1'
const countStock = (product: Product) => product.skus.reduce((n, item) => n + item.stock, 0)

function dashboard(db: Ledger, actor: Profile): Dashboard {
  const admin = actor.scope === 'admin'
  const products = visibleProducts(db, actor)
  const stock = products.reduce((n, product) => n + countStock(product), 0)
  const low = products.filter((product) => countStock(product) <= 10).length
  const pending = visibleMovements(db, actor).filter(
    (row) => row.status === 'pending' && (admin || row.targetId === actor.storeId),
  )
  const totals = admin
    ? [71200, 90860, 81500, 104600, 128980, 108670, 126890]
    : [14500, 17100, 11800, 18800, 20200, 15700, 18620]
  const today = Date.now() + 8 * 3600000
  const sales = totals.map((value, i) => ({
    date: new Date(today - (6 - i) * 86400000).toISOString().slice(0, 10),
    value,
  }))
  const pendingLabel = admin ? '待收货分拨单' : '本店待收货'
  const todos = [
    { label: '低库存商品', count: low, path: '/products?low=1' },
    {
      label: '已下架商品',
      count: products.filter((p) => !p.active).length,
      path: '/products?status=inactive',
    },
    { label: admin ? '全部商品' : '本店商品', count: products.length, path: '/products' },
  ]
  if (actor.permissions.includes('movement:read')) {
    todos.unshift({ label: pendingLabel, count: pending.length, path: '/movements?status=pending' })
  }
  const counts = admin ? [56, 41, 37] : [9, 6, 4]
  return {
    sales,
    todos,
    metrics: [
      {
        label: admin ? '今日销售额（元）' : '今日实收（元）',
        value: admin ? '126,890.00' : '18,620.00',
        comparison: admin ? '+12.8%' : '+8.2%',
        trend: totals,
      },
      {
        label: '今日订单（笔）',
        value: admin ? '268' : '38',
        comparison: admin ? '+7.4%' : '+5.6%',
        trend: [2, 3, 6, 5, 7, 8],
      },
      {
        label: admin ? '云总库可用库存（件）' : '本店可用库存（件）',
        value: stock.toLocaleString('zh-CN'),
        comparison: admin ? '-2.1%' : '-1.2%',
        trend: [4, 6, 2, 3, 1, 0],
      },
      {
        label: pendingLabel + '（笔）',
        value: String(pending.length),
        comparison: '+1 笔',
        trend: [2, 5, 4, 6, 2, 8],
      },
    ],
    bestsellers: products
      .filter((p) => p.active && p.id.startsWith('SC-'))
      .slice(0, 3)
      .map(({ id, name, code, image }, i) => ({ id, name, code, image, count: counts[i] })),
  }
}

export function createMockApi(scope: Scope, token: () => string, storage: Storage): MerchantApi {
  const sessionKey = (id: string) => 'weact:demo:session:' + scope + ':' + id

  function current(permission?: string) {
    const username = storage.getItem(sessionKey(token()))
    const user = users[scope].find((item) => item.username === username)
    if (!user) fail(401, '登录已失效，请重新登录')
    if (user.plan === '已过期') fail(403, '品牌服务已过期，请联系管理员续期')
    const actor = profileFor(scope, user)
    if (permission && !actor.permissions.includes(permission)) fail(403, '当前账号无此操作权限')
    return actor
  }

  function persist(db: Ledger) {
    try {
      storage.setItem(ledgerKey, JSON.stringify(db))
    } catch {
      fail(400, '浏览器存储空间不足，未保存本次操作。请减少图片大小后重试')
    }
  }

  function snapshot(): Ledger {
    const stored = storage.getItem(ledgerKey)
    if (stored) return JSON.parse(stored)
    const db = seedLedger()
    persist(db)
    return db
  }

  // 每次都重新读取共同账本。校验失败直接丢弃副本，全部规格一起写入。
  function change<T>(permission: string, operation: (db: Ledger, actor: Profile) => T) {
    const actor = current(permission)
    const db = snapshot()
    const result = operation(db, actor)
    persist(db)
    return result
  }

  return {
    async login(username, password) {
      if (typeof username !== 'string' || !username.trim() || !password) fail(400, '请填写账号和密码')
      const user = users[scope].find((item) => item.username === username.trim())
      if (!user || password !== demoPassword) fail(401, '账号或密码不正确，请确认登录入口')
      if (user.plan === '已过期') fail(403, '品牌服务已过期，请联系管理员续期')
      const id = crypto.randomUUID()
      storage.setItem(sessionKey(id), user.username)
      return { token: id, profile: profileFor(scope, user) }
    },
    async me() {
      return current()
    },
    async logout() {
      current()
      storage.removeItem(sessionKey(token()))
    },
    async dashboard() {
      const actor = current('product:read')
      return dashboard(snapshot(), actor)
    },
    async products() {
      const actor = current('product:read')
      return visibleProducts(snapshot(), actor)
    },
    async stores() {
      return destinations(current('product:read')).map((store) => ({ ...store }))
    },
    async createProduct(data) {
      return change('product:write', (db, actor) => {
        if (scope !== 'admin') fail(403, '只有云总店可以新增商品')
        return presentProduct(saveProduct(db, data), actor)
      })
    },
    async updateProduct(id, data) {
      return change('product:write', (db, actor) => {
        if (scope !== 'admin') fail(403, '只有云总店可以编辑商品资料')
        return presentProduct(saveProduct(db, data, lookup(db, id)), actor)
      })
    },
    async setActive(id, active) {
      return change('product:write', (db, actor) => {
        if (typeof active !== 'boolean') fail(400, '请选择商品状态')
        const product = lookup(db, id)
        if (scope === 'admin') product.active = active
        else product.branchActive[actor.storeId] = active
        return presentProduct(product, actor)
      })
    },
    async authorize(id, storeIds) {
      return change('product:authorize', (db, actor) => {
        const product = lookup(db, id)
        authorize(db, product, storeIds)
        return presentProduct(product, actor)
      })
    },
    async movements() {
      const actor = current('movement:read')
      return visibleMovements(snapshot(), actor)
    },
    async move(data) {
      return change('movement:create', (db, actor) => submit(db, actor, data))
    },
    async receive(id) {
      return change('movement:receive', (db, actor) => finalize(db, actor, id, 'received'))
    },
    async cancel(id) {
      return change('movement:cancel', (db, actor) => finalize(db, actor, id, 'cancelled'))
    },
    async reset() {
      current('movement:create')
      persist(seedLedger())
    },
  }
}
