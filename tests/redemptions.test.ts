import assert from 'node:assert/strict'
import test from 'node:test'
import type { MallRedemptionAction, RedemptionAction, RedemptionDraft } from '@weact/api'
import { dispatch } from '../packages/mocks/src'
import { batchProducts } from '../packages/mocks/src/catalog'
import { profileFor, seedLedger, users, type Ledger } from '../packages/mocks/src/fixtures'
import { authorize, lookup, presentProduct, saveProduct } from '../packages/mocks/src/inventory'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { adjustPoints, memberCenter, memberPoints, setMemberStatus } from '../packages/mocks/src/members'
import {
  actOnMallRedemption,
  actOnRedemption,
  hasOpenRedemption,
  mallRedemptions,
  redeemPoints,
  redemptions,
} from '../packages/mocks/src/redemptions'
import { MemoryStorage } from './memory'

const admin = profileFor('admin', users.admin[0])
const jinhua = profileFor('subbranch', users.subbranch[0])
const hangzhou = profileFor('subbranch', users.subbranch[1])
const customer = 'demo-customer'
const draft: RedemptionDraft = {
  requestId: 'jinhua-001',
  storeId: 'jinhua',
  productId: 'SC-26126',
  skuId: 'SC-26126-OT-M',
  expectedLevel: 1,
  expectedPoints: 200,
  deliveryMethod: 'express',
  receiver: '顾客小禾',
  phone: '13800061001',
  address: '浙江省金华市测试路 1 号',
}
const ship = { type: 'ship', version: 1, carrier: '顺丰', trackingNo: 'SF123456' } as const
const pickup = { type: 'pickup', version: 1, confirmed: true } as const
const cancel = { type: 'cancel', version: 1, reason: ' 需要换码 ' } as const
const receive = { type: 'receive', version: 2 } as const
function sku(db: Ledger, storeId = 'jinhua') {
  return lookup(db, draft.productId).byStore[storeId].find((s) => s.id === draft.skuId)!
}

test('按当前等级及所选门店扣一件，快照不交换颜色和尺码，不产生现金订单或提成', () => {
  const db = seedLedger()
  const original = structuredClone(db.orders)
  assert.equal(memberCenter(db, customer).member.points, 300)
  const order = redeemPoints(db, customer, draft)
  assert.match(order.id, /^RD[A-F0-9]{16}$/)
  assert.equal(order.status, 'pending')
  assert.equal(order.version, 1)
  assert.equal(order.color, '米白')
  assert.equal(order.size, 'M')
  assert.equal(order.levelName, '初见')
  assert.equal(order.points, 200)
  assert.ok(!('customerId' in order || 'requestId' in order || 'payload' in order))
  assert.deepEqual(db.orders, original)
  assert.deepEqual(
    ['jinhua', 'hangzhou', 'online', 'cloud'].map((s) => sku(db, s).stock),
    [4, 5, 8, 32],
  )
  const { member, entries } = memberCenter(db, customer)
  assert.equal(member.points, 100)
  assert.equal(member.version, 2)
  assert.equal(entries[0].type, 'redeem')
  assert.equal(entries[0].delta, -200)
  assert.equal(entries[0].reason, '积分兑换')
  assert.equal(entries[0].orderNumber, order.id)
  assert.ok(!('operator' in entries[0]))
  // 调价、改名、甚至会员停用都不改变已成交的记录，重试也不二次扣分。
  lookup(db, draft.productId).name = '已改名'
  lookup(db, draft.productId).exchangeEnabled = false
  setMemberStatus(db, admin, customer, { version: 2, enabled: false })
  assert.deepEqual(redeemPoints(db, customer, draft), order)
  assert.throws(() => redeemPoints(db, customer, { ...draft, skuId: 'SC-26126-OT-L' }), { status: 409 })
  assert.throws(() => redeemPoints(db, customer, { ...draft, requestId: 'jinhua-002' }), { status: 403 })
  const delivered = actOnRedemption(db, jinhua, order.id, ship)
  assert.equal(delivered.status, 'delivered')
  assert.equal(delivered.trackingNo, ship.trackingNo)
  assert.ok(delivered.deliveredAt)
  const done = actOnMallRedemption(db, customer, order.id, receive)
  assert.equal(done.status, 'completed')
  assert.equal(done.version, 3)
  assert.ok(done.completedAt)
  assert.equal(done.productName, order.productName)
  assert.throws(() => actOnMallRedemption(db, customer, order.id, receive), { status: 409 })
  assert.equal(memberCenter(db, customer).member.points, 100)
  assert.deepEqual(redeemPoints(db, customer, draft), done)
})

test('不信任客户端的积分、等级、商品与规格；拒绝非法、失效及超额兑换，失败不留下任何扣减', () => {
  const db = seedLedger()
  const tryDraft = (extra: Record<string, unknown>, status = 400) =>
    assert.throws(() => redeemPoints(db, customer, { ...draft, ...extra }), { status })
  const original = structuredClone(db)
  for (const input of [
    { quantity: 2 },
    { customerId: 'M1002' },
    { points: 1 },
    { couponId: 'fake' },
    { guideId: 'fake' },
    { expectedLevel: 4 },
    { expectedPoints: 0 },
    { expectedPoints: 0.1 },
    { expectedPoints: 1000000 },
    { phone: '11000000000' },
    { address: ' ' },
    { address: 'x'.repeat(181) },
    { receiver: ' ' },
    { skuId: 'SC-26103-OT-M' },
    { deliveryMethod: 'drone' },
    { requestId: 'bad id!' },
    { requestId: ' jinhua-001' },
  ])
    tryDraft(input)
  tryDraft({ storeId: 'cloud' }, 404)
  tryDraft({ expectedLevel: 2 }, 409)
  tryDraft({ expectedPoints: 1 }, 409)
  tryDraft({ productId: 'SC-26103', skuId: 'SC-26103-OT-M', expectedPoints: 1000 }, 409)
  assert.deepEqual(db, original)
  const p = lookup(db, draft.productId)
  p.delivery = 'pickup'
  tryDraft({})
  tryDraft({ storeId: 'online' }, 404)
  p.delivery = 'both'
  p.branchActive.jinhua = false
  tryDraft({}, 404)
  p.branchActive.jinhua = true
  p.exchangeEnabled = false
  tryDraft({}, 409)
  p.exchangeEnabled = true
  p.exchangeRules![0].enabled = false
  tryDraft({}, 409)
  p.exchangeRules![0].enabled = true
  sku(db).stock = 0
  tryDraft({}, 409)
  p.recycledAt = new Date().toISOString()
  tryDraft({}, 404)
  assert.deepEqual(db.members, original.members)
  assert.deepEqual(mallRedemptions(db, customer), [])
})

test('兑换触发降级后按原积分和原规格退回，规则失效、会员停用不会阻塞取消', () => {
  const db = seedLedger()
  adjustPoints(db, admin, customer, { version: 1, delta: 200, reason: '会员活动' })
  const current = { ...draft, expectedLevel: 2, expectedPoints: 160 } as const
  assert.throws(() => redeemPoints(db, customer, draft), { status: 409 })
  const order = redeemPoints(db, customer, current)
  const { member } = memberCenter(db, customer)
  assert.equal(member.points, 340)
  assert.equal(member.level, 1)
  assert.equal(order.levelName, '知己')
  assert.deepEqual(redeemPoints(db, customer, current), order)
  setMemberStatus(db, admin, customer, { version: member.version, enabled: false })
  lookup(db, draft.productId).exchangeRules![1].points = 99
  lookup(db, draft.productId).branchActive.jinhua = false
  const result = actOnRedemption(db, admin, order.id, cancel)
  assert.equal(result.reason, '需要换码')
  assert.equal(result.status, 'cancelled')
  assert.ok(result.cancelledAt)
  assert.equal(result.version, 2)
  assert.deepEqual(redeemPoints(db, customer, current), result)
  assert.throws(() => actOnMallRedemption(db, customer, order.id, cancel), { status: 409 })
  assert.throws(() => actOnRedemption(db, admin, order.id, { ...cancel, version: 2 }), { status: 409 })
  assert.equal(sku(db).stock, 5)
  const center = memberCenter(db, customer)
  assert.equal(center.member.points, 500)
  assert.equal(center.member.level, 2)
  assert.equal(center.entries[0].reason, '兑换退回')
  const entries = memberPoints(db, admin, customer).filter((e) => e.orderNumber === order.id)
  assert.deepEqual(
    entries.map((e) => [e.type, e.delta, e.balance]),
    [
      ['return', 160, 500],
      ['redeem', -160, 340],
    ],
  )
  assert.equal(entries[0].operator, admin.name)
})

test('同一请求号按顾客隔离，商户按权限和门店隔离，线上只扣线上仓且仅总店履约', () => {
  const db = seedLedger()
  const online = { ...draft, storeId: 'online' }
  assert.throws(() => redeemPoints(db, customer, { ...online, deliveryMethod: 'pickup' }), {
    status: 400,
  })
  const order = redeemPoints(db, customer, online)
  const local = redeemPoints(db, 'M1002', { ...draft, expectedLevel: 2, expectedPoints: 160 })
  assert.deepEqual(mallRedemptions(db, customer), [order])
  assert.deepEqual(redemptions(db, jinhua), [local])
  assert.deepEqual(redemptions(db, hangzhou), [])
  assert.deepEqual(redemptions(db, admin), [local, order])
  assert.throws(() => actOnMallRedemption(db, 'M1002', order.id, cancel), { status: 404 })
  assert.throws(() => actOnRedemption(db, hangzhou, local.id, ship), { status: 404 })
  assert.throws(() => actOnRedemption(db, jinhua, order.id, ship), { status: 404 })
  assert.throws(() => actOnRedemption(db, { ...jinhua, storeId: 'online' }, order.id, ship), {
    status: 404,
  })
  const reader = profileFor('admin', users.admin[4])
  assert.equal(redemptions(db, reader).length, 2)
  assert.throws(() => actOnRedemption(db, reader, order.id, ship), { status: 403 })
  assert.throws(() => redemptions(db, profileFor('admin', users.admin[3])), { status: 403 })
  assert.equal(actOnRedemption(db, admin, order.id, ship).status, 'delivered')
  assert.deepEqual(
    ['jinhua', 'hangzhou', 'online', 'cloud'].map((s) => sku(db, s).stock),
    [4, 5, 7, 32],
  )
  const result = actOnMallRedemption(db, 'M1002', local.id, cancel)
  assert.equal(result.status, 'cancelled')
  assert.deepEqual(
    ['jinhua', 'hangzhou', 'online', 'cloud'].map((s) => sku(db, s).stock),
    [5, 5, 7, 32],
  )
})

test('严格核验动作、版本和物流信息；待签收时不能再取消', () => {
  const db = seedLedger()
  const order = redeemPoints(db, customer, draft)
  for (const action of [
    { ...ship, version: 0 },
    { ...ship, trackingNo: '------' },
    { ...ship, trackingNo: '12345' },
    { ...ship, trackingNo: ' SF123456' },
    { ...ship, carrier: ' ' },
    { ...ship, points: 1 },
    { ...cancel, reason: ' ' },
    { ...cancel, reason: '字'.repeat(121) },
    { type: 'receive', version: 1 },
  ])
    assert.throws(() => actOnRedemption(db, jinhua, order.id, action as RedemptionAction), {
      status: 400,
    })
  assert.throws(
    () => actOnMallRedemption(db, customer, order.id, ship as unknown as MallRedemptionAction),
    { status: 400 },
  )
  assert.throws(() => actOnMallRedemption(db, customer, order.id, { type: 'receive', version: 1 }), {
    status: 409,
  })
  assert.throws(() => actOnRedemption(db, jinhua, order.id, pickup), { status: 409 })
  assert.deepEqual(redemptions(db, jinhua), [order])
  actOnRedemption(db, jinhua, order.id, ship)
  assert.throws(() => actOnRedemption(db, jinhua, order.id, ship), { status: 409 })
  assert.throws(() => actOnMallRedemption(db, customer, order.id, { ...cancel, version: 2 }), {
    status: 409,
  })
  assert.throws(() => actOnRedemption(db, admin, order.id, { ...cancel, version: 2 }), { status: 409 })
  assert.equal(sku(db).stock, 4)
  assert.equal(memberCenter(db, customer).member.points, 100)
})

test('最后一件自提兑换在签收前保护原规格、授权及商品，签收后解除占用', () => {
  const db = seedLedger()
  // 演示款已有多笔 L 码普通订单，此处单独验证 M 码兑换对仓位的保护。
  db.orders = db.orders.filter((o) => !o.items.some((i) => i.productId === draft.productId))
  const p = lookup(db, draft.productId)
  p.delivery = 'pickup'
  for (const rows of Object.values(p.byStore)) for (const row of rows) row.stock = 0
  sku(db).stock = 1
  const order = redeemPoints(db, customer, { ...draft, deliveryMethod: 'pickup', address: '' })
  assert.equal(order.address, '到店自提')
  assert.equal(sku(db).stock, 0)
  assert.throws(() => actOnRedemption(db, jinhua, order.id, ship), { status: 409 })
  assert.throws(
    () =>
      actOnRedemption(db, jinhua, order.id, {
        ...pickup,
        confirmed: false,
      } as unknown as RedemptionAction),
    { status: 400 },
  )
  assert.equal(hasOpenRedemption(db, p.id, 'hangzhou'), false)
  assert.equal(hasOpenRedemption(db, p.id, 'jinhua', 'SC-26126-OT-L'), false)
  const remove = () =>
    saveProduct(
      db,
      {
        ...presentProduct(p, admin),
        skus: p.byStore.cloud.filter((s) => s.id !== draft.skuId),
        removedSkuIds: [draft.skuId],
      },
      p,
    )
  const revoke = () => authorize(db, p, ['hangzhou', 'shanghai'])
  const recycle = () => batchProducts(db, admin, { type: 'recycle', ids: [p.id] })
  function protectedRecord() {
    assert.equal(hasOpenRedemption(db, p.id, 'jinhua', draft.skuId), true)
    for (const action of [remove, revoke, recycle]) assert.throws(action, { status: 409 })
  }
  protectedRecord()
  actOnRedemption(db, jinhua, order.id, pickup)
  protectedRecord()
  actOnMallRedemption(db, customer, order.id, receive)
  assert.equal(hasOpenRedemption(db, p.id), false)
  remove()
  revoke()
  recycle()
  assert.equal(mallRedemptions(db, customer)[0].size, 'M')
})

test('原规格或积分流水损坏时不单独退分，也不重复回补库存', () => {
  const db = seedLedger()
  const { id } = redeemPoints(db, customer, draft)
  const rows = lookup(db, draft.productId).byStore.jinhua
  const line = sku(db)
  rows.splice(rows.indexOf(line), 1)
  const attempt = () => actOnMallRedemption(db, customer, id, cancel)
  assert.throws(attempt, { status: 409 })
  rows.push(line)
  const entry = db.members!.entries[0]
  entry.delta = -201
  assert.throws(attempt, { status: 409 })
  entry.delta = -200
  db.members!.entries.unshift({ ...entry, type: 'return', delta: 200 })
  assert.throws(attempt, { status: 409 })
  assert.equal(line.stock, 4)
  assert.equal(memberCenter(db, customer).member.points, 100)
  assert.equal(mallRedemptions(db, customer)[0].status, 'pending')
})

test('升级旧账本不加期初积分、不覆盖兑换设置；重新启用后仍校验余额', () => {
  const db = seedLedger()
  adjustPoints(db, admin, customer, { version: 1, delta: -300, reason: '活动积分已使用' })
  const p = lookup(db, draft.productId)
  p.exchangeEnabled = false
  p.exchangeRules = p.exchangeRules!.map(({ level }) => ({ level, enabled: false, points: 0 }))
  const storage = new MemoryStorage()
  storage.setItem('weact:demo:stock:v5', JSON.stringify(db))
  const restored = sharedLedger(storage).snapshot()
  const center = memberCenter(restored, customer)
  assert.equal(center.member.points, 0)
  assert.equal(center.entries.length, 2)
  assert.ok(!center.exchangeOffers.some((o) => o.productId === draft.productId))
  assert.deepEqual(mallRedemptions(restored, customer), [])
  const product = lookup(restored, draft.productId)
  product.exchangeEnabled = true
  product.exchangeRules![0] = { level: 1, enabled: true, points: 200 }
  assert.throws(() => redeemPoints(restored, customer, draft), { status: 409 })
  assert.equal(sku(restored).stock, 5)
  assert.equal(memberCenter(restored, customer).member.points, 0)
})

test('不同请求争抢最后一件，余额充足时仍只能成交一单', async () => {
  const storage = new MemoryStorage()
  const { snapshot, persist } = sharedLedger(storage)
  const db = snapshot()
  // 保持等级不变，让第二笔只能因库存不足被拒绝。
  adjustPoints(db, admin, customer, { version: 1, delta: 100, reason: '活动加分' })
  sku(db).stock = 1
  persist(db)
  const attempt = (requestId: string) =>
    dispatch(
      'wemall',
      {
        path: '/redemptions',
        method: 'POST',
        authorization: 'Bearer wemall-demo',
        body: JSON.stringify({ ...draft, requestId }),
      },
      storage,
    )
  const results = await Promise.all([attempt('stock-001'), attempt('stock-002')])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
  const after = snapshot()
  assert.equal(sku(after).stock, 0)
  assert.equal(memberCenter(after, customer).member.points, 200)
  assert.equal(redemptions(after, admin).length, 1)
})

test('两个窗口重试同一请求只记一笔，余额不足拒绝第二单，商家和顾客同时取消仅一方成功', async () => {
  const storage = new MemoryStorage()
  const login = await dispatch(
    'admin',
    {
      method: 'POST',
      path: '/login',
      body: JSON.stringify({ username: admin.username, password: 'weact123' }),
    },
    storage,
  )
  const merchant = 'Bearer ' + (login.data as { token: string }).token
  const post = (data: unknown, path = '/redemptions', scope: 'admin' | 'wemall' = 'wemall') =>
    dispatch(
      scope,
      {
        method: 'POST',
        path,
        authorization: scope === 'admin' ? merchant : 'Bearer wemall-demo',
        body: JSON.stringify(data),
      },
      storage,
    )
  const [result, retry, other] = await Promise.all([
    post(draft),
    post(draft),
    post({ ...draft, requestId: 'jinhua-002' }),
  ])
  assert.equal(result.status, 200)
  assert.deepEqual(result, retry)
  assert.equal(other.status, 409)
  const { snapshot } = sharedLedger(storage)
  const db = snapshot()
  assert.equal(sku(db).stock, 4)
  assert.equal(memberCenter(db, customer).member.points, 100)
  const orders = redemptions(db, admin)
  assert.equal(orders.length, 1)
  const path = '/redemptions/' + orders[0].id + '/actions'
  const outcomes = await Promise.all([post(cancel, path), post(cancel, path, 'admin')])
  assert.deepEqual(outcomes.map((o) => o.status).sort(), [200, 409])
  const restored = snapshot()
  assert.equal(sku(restored).stock, 5)
  const center = memberCenter(restored, customer)
  assert.equal(center.member.points, 300)
  assert.deepEqual(
    center.entries.map((e) => e.type),
    ['return', 'redeem', 'opening'],
  )
})
