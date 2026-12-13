import assert from 'node:assert/strict'
import test from 'node:test'
import type { RefundReview } from '@weact/api'
import { dispatch } from '../packages/mocks/src'
import { dashboard } from '../packages/mocks/src/dashboard'
import { profileFor, seedLedger, users } from '../packages/mocks/src/fixtures'
import { authorize, hasOpenOrder } from '../packages/mocks/src/inventory'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { actOnOrder, orderDetail } from '../packages/mocks/src/orders'
import {
  applyRefund,
  claimRefund,
  reviewRefund,
  upgradeRefunds,
  visibleRefunds,
} from '../packages/mocks/src/refunds'
import { MemoryStorage } from './memory'

const admin = profileFor('admin', users.admin[0])
const jinhua = profileFor('subbranch', users.subbranch[0])
const start = Date.parse('2026-12-13T09:00:00+08:00')
const hour = 3600000
const apply = { version: 1, reason: ' 尺码不合适 ' }
const approve = { version: 2, decision: 'approve', amount: 1299 } as const
const reject = { version: 2, decision: 'reject', reason: '请先寄回商品' } as const

function sample(id = 'O-1001') {
  const db = seedLedger()
  const order = db.orders.find((o) => o.id === id)!
  return { db, order }
}

test('原 72 分钟条件不可用，满 72 小时才可申领，原店原规格只回补一次', () => {
  const { db, order } = sample()
  const stock = db.catalog[0].byStore
  const before = structuredClone(stock)
  const due = start + 72 * hour
  applyRefund(order, apply, start)
  assert.equal(order.refund?.claimableAt, new Date(due).toISOString())
  assert.equal(order.refund?.reason, '尺码不合适')
  const pending = structuredClone(db)
  for (const now of [start + 72 * 60000, due - 1]) {
    assert.throws(() => claimRefund(db, order, { version: 2 }, now), /72 小时/)
  }
  assert.throws(() => claimRefund(db, order, { version: 2, amount: 1 }, due), { status: 400 })
  assert.throws(() => applyRefund(order, { ...apply, version: 2 }, due), { status: 409 })
  assert.deepEqual(db, pending)
  const result = claimRefund(db, order, { version: 2 }, due)
  assert.equal(result.status, 'refunded')
  assert.equal(result.refund?.resolution, 'timeout')
  assert.equal(result.refund?.amount, 1299)
  assert.equal(result.refund?.restocked, true)
  assert.equal(result.version, 3)
  assert.throws(() => claimRefund(db, order, { version: 2 }, due), { status: 409 })
  assert.throws(() => reviewRefund(db, admin, order.id, approve, due), { status: 409 })
  assert.throws(() => claimRefund(db, order, { version: 3 }, due), { status: 409 })
  before.jinhua[1].stock++
  assert.deepEqual(stock, before)
})

test('签收后整 7 天允许申请，超出 1 毫秒、缺签收时间或未来签收均拒绝', () => {
  const { db, order } = sample('O-1018')
  const end = start + 7 * 24 * hour
  for (const signedAt of [undefined, 'invalid', new Date(end + 1).toISOString()]) {
    order.signedAt = signedAt
    assert.throws(() => applyRefund(order, apply, end), { status: 409 })
  }
  order.signedAt = new Date(start).toISOString()
  assert.throws(() => applyRefund(order, apply, end + 1), { status: 409 })
  const inventory = structuredClone(db.catalog)
  order.rewardPoints = 20
  order.commission = 64.95
  applyRefund(order, apply, end)
  assert.equal(order.refund?.previousStatus, 'completed')
  // 到期前已申请的售后可继续申领。已交付的实物未经商家验收，不自动增加可售库存。
  const result = claimRefund(db, order, { version: 2 }, end + 72 * hour)
  assert.equal(result.refund?.restocked, false)
  assert.match(result.history.at(-1)!.message, /冲回 20 积分.*取消预计提成 ¥64.95/)
  assert.deepEqual(db.catalog, inventory)
})

test('只允许已付款且可履约的订单申请，顾客不能传入金额、身份、申请时间或非法理由', () => {
  for (const id of ['O-1002', 'O-1017', 'O-1021', 'O-1022']) {
    assert.throws(() => applyRefund(sample(id).order, apply), { status: 409 })
  }
  const { order } = sample()
  for (const input of [
    null,
    {},
    { ...apply, version: -1 },
    { ...apply, amount: 1 },
    { ...apply, customerId: 'other' },
    { ...apply, appliedAt: new Date(start).toISOString() },
    { ...apply, reason: '  ' },
    { ...apply, reason: '长'.repeat(201) },
  ]) {
    assert.throws(() => applyRefund(order, input), { status: 400 })
  }
  assert.equal(order.version, 1)
  assert.equal(order.refund, undefined)
})

test('驳回后恢复履约，保留物流和历史理由；再次申请使用新的 72 小时时钟', () => {
  for (const id of ['O-1001', 'O-1006', 'O-1018']) {
    const { db, order } = sample(id)
    if (order.status === 'completed') order.signedAt = new Date(start).toISOString()
    const before = orderDetail(db, admin, id)
    applyRefund(order, apply, start)
    assert.deepEqual(orderDetail(db, admin, id).actions, ['remark'])
    const reviewed = reviewRefund(db, admin, id, reject, start + hour)
    assert.equal(reviewed.status, before.status)
    assert.equal(reviewed.signedAt, before.signedAt)
    assert.deepEqual(reviewed.logistics, before.logistics)
    assert.deepEqual(reviewed.actions, before.actions)
    assert.equal(reviewed.refund?.rejectionReason, reject.reason)
    assert.equal(reviewed.cancelReason, '')
    assert.throws(() => claimRefund(db, order, { version: 3 }, start + 72 * hour), { status: 409 })
    applyRefund(order, { ...apply, version: 3 }, start + 2 * hour)
    assert.match(order.history.at(-2)!.message, /请先寄回商品/)
    assert.equal(order.refund?.rejectionReason, undefined)
    assert.throws(() => claimRefund(db, order, { version: 4 }, start + 72 * hour), { status: 409 })
  }
})

test('分店只读本店售后，伪造审核权限也不得批准，商家发起的申请不开放顾客申领', () => {
  const { db, order } = sample()
  actOnOrder(db, admin, order.id, { ...apply, type: 'cancel' })
  const records = visibleRefunds(db, jinhua)
  assert.ok(records.some((o) => o.id === order.id && o.refund?.source === 'merchant'))
  assert.ok(records.every((o) => o.storeId === 'jinhua'))
  assert.equal(order.refund?.claimableAt, undefined)
  assert.throws(() => claimRefund(db, order, { version: 2 }, Date.now() + 100 * hour), { status: 409 })
  assert.throws(() => visibleRefunds(db, { ...admin, permissions: ['order:read'] }), { status: 403 })
  for (const actor of [
    jinhua,
    { ...jinhua, permissions: admin.permissions },
    { ...admin, permissions: ['order:read', 'refund:read'] },
    { ...admin, permissions: ['refund:read', 'refund:review'] },
  ]) {
    assert.throws(() => reviewRefund(db, actor, order.id, approve), { status: 403 })
  }
  assert.equal(reviewRefund(db, admin, order.id, approve).status, 'refunded')
})

test('同意可以扣除邮费，工作台只冲减实际退款额；金额、理由、版本不合法均不改变账本', () => {
  const { db, order } = sample()
  const sales = () => dashboard(db, jinhua).sales.at(-1)!.value
  const before = sales()
  applyRefund(order, apply)
  assert.equal(sales(), before)
  const pending = structuredClone(db)
  for (const payload of [
    ...[NaN, Infinity, 0, -1, 0.001, 1299.01, '10'].map((amount) => ({ ...approve, amount })),
    { ...reject, reason: ' ' },
    { ...reject, reason: 'x'.repeat(201) },
    { ...approve, reason: '多余参数' },
    { ...reject, decision: 'other' },
  ]) {
    assert.throws(() => reviewRefund(db, admin, order.id, payload as RefundReview), { status: 400 })
  }
  assert.throws(() => reviewRefund(db, admin, order.id, { ...approve, version: 1 }), { status: 409 })
  assert.deepEqual(db, pending)
  const done = reviewRefund(db, admin, order.id, { ...approve, amount: 1290.99 })
  assert.equal(done.refund?.amount, 1290.99)
  assert.equal(done.paidAmount, 1299)
  assert.equal(sales(), before - 1290.99)
  assert.throws(() => reviewRefund(db, admin, order.id, { ...reject, version: 3 }), { status: 409 })
})

test('整单回补前检查所有规格，后续行缺失不会造成部分回补或错误退款', () => {
  const { db, order } = sample('O-1004')
  applyRefund(order, apply)
  order.items[1].skuId = 'missing'
  const before = structuredClone(db)
  assert.throws(() => reviewRefund(db, admin, order.id, approve), { status: 409 })
  assert.deepEqual(db, before)
})

test('签收后七天保留分店的零库存仓位，到期才可取消该门店授权', () => {
  const { db, order } = sample('O-1018')
  const product = db.catalog.find((p) => p.id === order.items[0].productId)!
  db.orders = [order]
  db.documents = []
  product.byStore.jinhua.forEach((s) => {
    s.stock = 0
    s.transit = 0
  })
  order.signedAt = new Date().toISOString()
  assert.equal(hasOpenOrder(db, product.id, 'jinhua'), true)
  assert.throws(() => authorize(db, product, ['hangzhou', 'shanghai']), { status: 409 })
  order.signedAt = new Date(Date.now() - 8 * 24 * hour).toISOString()
  authorize(db, product, ['hangzhou', 'shanghai'])
  assert.equal(product.byStore.jinhua, undefined)
})

test('v3 补录签收时间及旧退款记录，可重复迁移，不重复回补或生成自助退款资格', () => {
  const { db } = sample()
  const original = structuredClone(db)
  for (const order of db.orders) {
    delete order.signedAt
    delete order.refund
  }
  upgradeRefunds(db.orders)
  upgradeRefunds(db.orders)
  assert.deepEqual(db, original)
})

test('商城只可操作自己的订单，顾客超时申领与商户审批同时提交只有一笔成功', async () => {
  const storage = new MemoryStorage()
  const { snapshot, persist } = sharedLedger(storage)
  const { db, order } = sample()
  const original = db.catalog[0].byStore.jinhua[1]
  const post = (id: string, action: string, version: number) =>
    dispatch(
      'wemall',
      {
        method: 'POST',
        path: '/orders/' + id + '/' + action,
        authorization: 'Bearer wemall-demo',
        body: JSON.stringify(action === 'refund' ? { ...apply, version } : { version }),
      },
      storage,
    )
  persist(db)
  assert.equal((await post(order.id, 'refund', 1)).status, 404)
  order.customerId = 'demo-customer'
  applyRefund(order, apply, Date.now() - 73 * hour)
  persist(db)
  assert.equal((await post('O-1017', 'claim-refund', 1)).status, 404)
  const session = await dispatch(
    'admin',
    {
      method: 'POST',
      path: '/login',
      body: JSON.stringify({ username: 'suchuan.ops', password: 'weact123' }),
    },
    storage,
  )
  const { token } = session.data as { token: string }
  const results = await Promise.all([
    post(order.id, 'claim-refund', 2),
    dispatch(
      'admin',
      {
        method: 'POST',
        path: '/refunds/' + order.id + '/review',
        authorization: 'Bearer ' + token,
        body: JSON.stringify(approve),
      },
      storage,
    ),
  ])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
  const resolved = snapshot()
  assert.equal(resolved.orders.find((o) => o.id === order.id)!.version, 3)
  const sku = resolved.catalog[0].byStore.jinhua[1]
  assert.equal(sku.stock, original.stock + 1)
  assert.equal(sku.sold, original.sold! - 1)
})

test('已交付或已签收商品仅在商家明确确认验收后回补，绕过界面提交无效', () => {
  for (const id of ['O-1006', 'O-1018']) {
    const { db, order } = sample(id)
    const payload = { ...approve, amount: order.paidAmount }
    applyRefund(order, apply)
    const before = structuredClone(db)
    for (const received of [undefined, 1, 'true', false]) {
      const request = { ...payload, received } as RefundReview
      assert.throws(() => reviewRefund(db, admin, order.id, request), { status: 400 })
    }
    assert.deepEqual(db, before)
    const line = order.items[0]
    const sku = db.catalog
      .find((p) => p.id === line.productId)!
      .byStore[order.storeId].find((s) => s.id === line.skuId)!
    const expected = sku.stock + line.quantity
    const done = reviewRefund(db, admin, order.id, { ...payload, received: true })
    assert.equal(done.refund?.restocked, true)
    assert.equal(sku.stock, expected)
  }
})

test('未付款关单发现券锁异常时，不会先把订单中的商品退回货架', () => {
  const { db, order } = sample('O-1002')
  order.coupon = { id: 'missing', name: '已失效的券锁', amount: 50 }
  const before = structuredClone(db)
  assert.throws(() => actOnOrder(db, admin, order.id, { ...apply, type: 'cancel' }), { status: 404 })
  assert.deepEqual(db, before)
})
