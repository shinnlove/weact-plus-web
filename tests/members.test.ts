import assert from 'node:assert/strict'
import test from 'node:test'
import type {
  MallOrder,
  MallQuote,
  MemberDraft,
  MemberProgram,
  MemberProfile,
  Order,
  ProfileUpdate,
} from '@weact/api'
import { profileFor, seedLedger, users } from '../packages/mocks/src/fixtures'
import { dispatch } from '../packages/mocks/src'
import { actOnOrder } from '../packages/mocks/src/orders'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { handleMall } from '../packages/mocks/src/mall'
import { applyRefund, claimRefund, reviewRefund } from '../packages/mocks/src/refunds'
import {
  adjustPoints,
  createMember,
  member,
  memberById,
  memberCenter,
  memberPoints,
  memberProgram,
  members,
  requireActiveMember,
  seedMembers,
  setMemberStatus,
  syncOrderPoints,
  updateMember,
  updateMemberProgram,
  updateProfile,
} from '../packages/mocks/src/members'
import { MemoryStorage } from './memory'

const admin = profileFor('admin', users.admin[0])
const jinhua = profileFor('subbranch', users.subbranch[0])
const customer = 'demo-customer'
const personal: MemberProfile = {
  name: '何晓雨',
  nickname: '小雨',
  phone: '13900005036',
  birthday: '2000-02-29',
  gender: '女',
  email: 'xiaoyu@example.com',
  address: '金华测试路 1 号',
}
const draft: MemberDraft = { ...personal, storeId: 'jinhua', manualLevel: null, cardNumber: '' }
const change = { version: 1, delta: 200, reason: '活动补登' }

test('会员归属只决定可见门店，分店不能访问完整资料或修改品牌信息', () => {
  const db = seedLedger()
  const all = members(db, admin)
  assert.deepEqual(
    new Set(all.map((m) => m.storeId)),
    new Set(['cloud', 'jinhua', 'hangzhou', 'shanghai']),
  )
  const local = members(db, jinhua)
  assert.ok(local.every((m) => m.storeId === 'jinhua' && !('birthday' in m) && !('email' in m)))
  const row = local.find((m) => m.id === customer)!
  assert.match(row.phone, /^138\*{4}\d{4}$/)
  assert.equal(row.name, '顾**')
  assert.equal(row.cardNumber, '****1001')
  assert.deepEqual(Object.keys(row).sort(), [
    'cardNumber',
    'createdAt',
    'enabled',
    'id',
    'level',
    'levelName',
    'name',
    'phone',
    'points',
    'source',
    'storeId',
    'storeName',
  ])
  const forged = { ...jinhua, permissions: admin.permissions }
  for (const actor of [jinhua, forged, { ...admin, permissions: [] }]) {
    assert.throws(() => member(db, actor, customer), { status: 403 })
    assert.throws(() => memberPoints(db, actor, customer), { status: 403 })
    assert.throws(() => createMember(db, actor, draft), { status: 403 })
    assert.throws(() => adjustPoints(db, actor, customer, change), { status: 403 })
    assert.throws(() => memberProgram(db, actor), { status: 403 })
  }
  const reader = { ...admin, permissions: ['member:read'] }
  assert.equal(memberProgram(db, reader).tiers.length, 3)
  assert.throws(() => updateMemberProgram(db, reader, memberProgram(db, reader)), { status: 403 })
  assert.throws(() => memberPoints(db, reader, customer), { status: 403 })
  assert.throws(() => members(db, { ...jinhua, permissions: [] }), { status: 403 })
})

test('新增、转店、卡号去重、手动指定等级，停用后仍可审计，拒绝过期版本', () => {
  const db = seedLedger()
  const created = createMember(db, admin, draft)
  assert.equal(created.source, 'offline')
  assert.equal(created.points, 0)
  assert.match(created.cardNumber, /^SC[A-Z0-9]+$/)
  assert.ok(members(db, jinhua).some((m) => m.id === created.id))
  assert.throws(() => createMember(db, admin, draft), { status: 409 })
  const copy = { ...draft, phone: '13900005037', cardNumber: created.cardNumber.toLowerCase() }
  assert.throws(() => createMember(db, admin, copy), { status: 409 })
  const edited = updateMember(db, admin, created.id, {
    ...draft,
    version: 1,
    storeId: 'cloud',
    manualLevel: 3,
  })
  assert.equal(edited.level, 3)
  assert.equal(edited.cardNumber, created.cardNumber)
  assert.ok(!members(db, jinhua).some((m) => m.id === edited.id))
  assert.equal(adjustPoints(db, admin, edited.id, { ...change, version: 2 }).level, 3)
  const reset = updateMember(db, admin, created.id, { ...draft, version: 3, cardNumber: 'Ab-5' })
  assert.equal(reset.level, 1)
  assert.equal(members(db, jinhua).find((m) => m.id === reset.id)!.cardNumber, '******-5')
  const stopped = setMemberStatus(db, admin, reset.id, { version: 4, enabled: false })
  assert.throws(() => requireActiveMember(db, reset.id), { status: 403 })
  assert.throws(() => setMemberStatus(db, admin, reset.id, { version: 4, enabled: true }), {
    status: 409,
  })
  assert.throws(() => updateMember(db, admin, reset.id, { ...draft, version: 5 }), { status: 409 })
  assert.throws(() => adjustPoints(db, admin, reset.id, { ...change, version: 5 }), { status: 409 })
  assert.equal(memberPoints(db, admin, stopped.id).length, 1)
  assert.equal(setMemberStatus(db, admin, reset.id, { version: 5, enabled: true }).enabled, true)
})

test('资料拒绝无效日期和越权字段，顾客更新不改卡号、归属店和积分，后台可见', () => {
  const db = seedLedger()
  const initial = memberCenter(db, customer)
  for (const extra of [
    { phone: '139' },
    { birthday: '2001-02-29' },
    { birthday: '9999-12-31' },
    { email: 'a@b' },
    { name: ' ' },
    { name: 'x'.repeat(31) },
    { gender: '其他' },
    { enabled: true },
    { storeId: 'cloud' },
    { manualLevel: 3 },
    { cardNumber: 'FAKE' },
    { id: 'M1003' },
    { points: 9999 },
  ]) {
    assert.throws(
      () => updateProfile(db, customer, { ...personal, version: 1, ...extra } as ProfileUpdate),
      { status: 400 },
    )
  }
  assert.throws(() => createMember(db, admin, { ...draft, storeId: 'unknown' }), { status: 400 })
  assert.throws(() => createMember(db, admin, { ...draft, cardNumber: '不合法' }), { status: 400 })
  assert.deepEqual(memberCenter(db, customer), initial)
  const updated = updateProfile(db, customer, { ...personal, version: 1 })
  assert.deepEqual(updated.member, { ...initial.member, ...personal, version: 2 })
  assert.deepEqual(member(db, admin, customer), updated.member)
  assert.throws(() => updateProfile(db, customer, { ...personal, version: 1 }), { status: 409 })
  assert.throws(() => memberCenter(db, 'missing'), { status: 404 })
  setMemberStatus(db, admin, customer, { version: 2, enabled: false })
  assert.throws(() => updateProfile(db, customer, { ...personal, version: 3 }), { status: 409 })
  assert.equal(memberCenter(db, customer).member.enabled, false)
})

test('调分须有原因并校验账户版本，精确跨级，顾客流水不泄露内部调整内容', () => {
  const db = seedLedger()
  const before = memberCenter(db, customer)
  assert.equal(before.member.points, 300)
  for (const data of [
    { delta: 0 },
    { delta: 0.5 },
    { delta: 1000000 },
    { delta: -1000000 },
    { reason: ' ' },
    { version: 0 },
  ]) {
    assert.throws(() => adjustPoints(db, admin, customer, { ...change, ...data }), { status: 400 })
  }
  assert.throws(() => adjustPoints(db, admin, customer, { ...change, delta: -301 }), { status: 409 })
  assert.deepEqual(memberCenter(db, customer), before)
  const adjusted = adjustPoints(db, admin, customer, change)
  assert.equal(adjusted.level, 2)
  assert.equal(adjusted.points, 500)
  assert.throws(() => adjustPoints(db, admin, customer, change), { status: 409 })
  const [entry] = memberPoints(db, admin, customer)
  assert.equal(entry.operator, admin.name)
  assert.equal(entry.reason, change.reason)
  const { entries } = memberCenter(db, customer)
  assert.equal(entries[0].reason, '品牌调整')
  assert.ok(entries.every((e) => !('operator' in e) && !('memberId' in e)))
  const spent = adjustPoints(db, admin, customer, { ...change, version: 2, delta: -1 })
  assert.equal(spent.level, 1)
  assert.equal(
    adjustPoints(db, admin, customer, { ...change, version: 3, delta: 999999 }).points,
    1000498,
  )
})

test('三档门槛严格递增，更新同步到会员卡与自动等级，拒绝半套配置和旧版本', () => {
  const db = seedLedger()
  const initial = memberProgram(db, admin)
  for (const invalid of [
    { tiers: [] },
    { theme: 'invalid' },
    { benefits: '' },
    { tiers: initial.tiers.map((t) => ({ ...t, minPoints: 0 })) },
    { tiers: initial.tiers.map((t) => ({ ...t, minPoints: t.minPoints + 1 })) },
    { tiers: initial.tiers.map((t) => ({ ...t, name: '重复' })) },
    { tiers: initial.tiers.map((t) => ({ ...t, minPoints: t.level === 3 ? 1000000 : t.minPoints })) },
  ]) {
    assert.throws(() => updateMemberProgram(db, admin, { ...initial, ...invalid } as MemberProgram), {
      status: 400,
    })
  }
  assert.deepEqual(memberProgram(db, admin), initial)
  const input = structuredClone(initial)
  input.tiers[1].minPoints = 300
  input.tiers[1].name = '青瓷'
  input.cardName = '山茶会员卡'
  input.theme = 'jade'
  input.benefits = '新品提前预览'
  const saved = updateMemberProgram(db, admin, input)
  assert.throws(() => updateMemberProgram(db, admin, input), { status: 409 })
  assert.throws(() => adjustPoints(db, admin, customer, change), { status: 409 })
  const center = memberCenter(db, customer)
  assert.deepEqual(center.program, saved)
  assert.equal(center.member.levelName, '青瓷')
  assert.equal(center.member.level, 2)
  assert.equal(center.entries.length, 1)
})

test('按等级展示各店在架换购规则，隔离云仓、门店库存及停用规则', () => {
  const db = seedLedger()
  const product = db.catalog[0]
  const offers = () =>
    memberCenter(db, customer).exchangeOffers.filter((x) => x.productId === product.id)
  assert.deepEqual(
    offers(),
    ['jinhua', 'hangzhou', 'online'].map((storeId) => ({
      storeId,
      productId: product.id,
      points: 1000,
    })),
  )
  adjustPoints(db, admin, customer, change)
  assert.equal(offers()[0].points, 800)
  product.branchActive.jinhua = false
  assert.deepEqual(
    offers().map((x) => x.storeId),
    ['hangzhou', 'online'],
  )
  product.exchangeRules![1].enabled = false
  assert.deepEqual(offers(), [])
  product.exchangeRules![1].enabled = true
  product.recycledAt = new Date().toISOString()
  assert.deepEqual(offers(), [])
  delete product.recycledAt
  product.exchangeEnabled = false
  assert.deepEqual(offers(), [])
})

function shipment() {
  const db = seedLedger()
  const post = (path: string, payload: unknown) => handleMall(db, 'POST', path, payload, 'wemall-demo')
  const selection = {
    storeId: 'jinhua',
    guideId: '',
    deliveryMethod: 'express',
    items: [{ productId: 'SC-26103', skuId: 'SC-26103-OT-M', quantity: 2 }],
  }
  const quote = post('/quote', selection) as MallQuote
  const created = post('/orders', {
    ...selection,
    requestId: 'member-order-01',
    quoteKey: quote.quoteKey,
    receiver: personal.name,
    phone: personal.phone,
    address: personal.address,
  }) as MallOrder
  const paid = post('/orders/' + created.id + '/mock-pay', { version: created.version }) as MallOrder
  const accepted = actOnOrder(db, jinhua, paid.id, { type: 'accept', version: paid.version })
  actOnOrder(db, jinhua, paid.id, {
    type: 'ship',
    version: accepted.version,
    carrier: '顺丰',
    trackingNo: 'SF12345678',
  })
  const order = db.orders.find((o) => o.id === paid.id)!
  assert.equal(order.rewardPoints, 40)
  return { db, order }
}

test('订单买两件合计返 40 分，签收及协商退款各记一次；积分已花完也不阻塞退款', () => {
  const { db, order } = shipment()
  const before = memberById(db, customer)
  const version = order.version
  const receive = () =>
    handleMall(db, 'POST', '/orders/' + order.id + '/receive', { version }, 'wemall-demo')
  receive()
  assert.equal(memberById(db, customer).points, before.points + 40)
  assert.throws(receive, { status: 409 })
  syncOrderPoints(db, order)
  assert.equal(memberPoints(db, admin, customer).length, 2)
  const current = memberById(db, customer)
  adjustPoints(db, admin, customer, { version: current.version, delta: -340, reason: '模拟消费' })
  applyRefund(order, { version: order.version, reason: '尺寸不合适' })
  assert.equal(memberById(db, customer).points, 0)
  const review = {
    version: order.version,
    decision: 'approve',
    received: true,
    amount: order.paidAmount - 10,
  } as const
  reviewRefund(db, admin, order.id, review)
  assert.equal(memberById(db, customer).points, -40)
  assert.throws(() => reviewRefund(db, admin, order.id, review), { status: 409 })
  syncOrderPoints(db, order)
  const center = memberCenter(db, customer)
  assert.equal(center.member.level, 1)
  assert.deepEqual(
    center.entries.map((e) => [e.type, e.delta, e.balance]),
    [
      ['refund', -40, -40],
      ['adjust', -340, 0],
      ['earn', 40, 340],
      ['opening', 300, 300],
    ],
  )
  assert.equal(center.entries[0].orderNumber, order.number)
  assert.ok(!('orderId' in center.entries[0]))
  assert.throws(
    () => adjustPoints(db, admin, customer, { ...change, version: center.member.version, delta: -1 }),
    { status: 409 },
  )
  assert.equal(
    adjustPoints(db, admin, customer, { ...change, version: center.member.version, delta: 10 }).points,
    -30,
  )
})

test('签收前不发积分，已发货未签收订单直接退款不扣积分', () => {
  const { db, order } = shipment()
  const before = memberCenter(db, customer)
  syncOrderPoints(db, order)
  applyRefund(order, { version: order.version, reason: '退货' })
  reviewRefund(db, admin, order.id, {
    version: order.version,
    decision: 'approve',
    received: true,
    amount: order.paidAmount,
  })
  syncOrderPoints(db, order)
  assert.deepEqual(memberCenter(db, customer), before)
})

test('停用后仍可完成既有订单，退款驳回不扣分，重新申请并超时申领按原积分冲回', () => {
  const { db, order } = shipment()
  setMemberStatus(db, admin, customer, { version: 1, enabled: false })
  handleMall(db, 'POST', '/orders/' + order.id + '/receive', { version: order.version }, 'wemall-demo')
  const at = Date.now()
  const submit = () => applyRefund(order, { version: order.version, reason: '不适合' }, at)
  submit()
  reviewRefund(
    db,
    admin,
    order.id,
    { version: order.version, decision: 'reject', reason: '核对订单' },
    at,
  )
  assert.equal(memberById(db, customer).points, 340)
  submit()
  claimRefund(db, order, { version: order.version }, at + 72 * 3600000)
  assert.equal(memberById(db, customer).points, 300)
  assert.deepEqual(
    memberCenter(db, customer).entries.map((e) => e.delta),
    [-40, 40, 300],
  )
})

test('v04 同源升级只补签收及已签收退款，重复读取或收到迟到事件不重放', () => {
  const { db, order } = shipment()
  const signedAt = '2026-12-10T01:00:00.000Z'
  const signed: Order = { ...order, id: 'WM1', number: 'WM1', status: 'completed', signedAt }
  const pending: Order = {
    ...signed,
    id: 'WM2',
    number: 'WM2',
    status: 'refund_pending',
    refund: {
      source: 'customer',
      previousStatus: 'completed',
      status: 'pending',
      appliedAt: '2026-12-10T02:00:00.000Z',
      reason: '退货',
    },
  }
  const refunded: Order = {
    ...pending,
    id: 'WM3',
    number: 'WM3',
    status: 'refunded',
    refund: {
      ...pending.refund!,
      status: 'refunded',
      resolvedAt: '2026-12-10T03:00:00.000Z',
    },
  }
  db.orders = [refunded, pending, signed, order]
  delete db.members
  const storage = new MemoryStorage()
  const legacy = JSON.stringify(db)
  storage.setItem('weact:demo:stock:v4', legacy)
  const { snapshot, persist } = sharedLedger(storage)
  const migrated = snapshot()
  const center = memberCenter(migrated, customer)
  assert.equal(center.member.points, 380)
  assert.deepEqual(
    center.entries.map((e) => e.delta),
    [-40, 40, 40, 40, 300],
  )
  syncOrderPoints(migrated, signed)
  syncOrderPoints(migrated, refunded)
  persist(migrated)
  assert.deepEqual(memberCenter(snapshot(), customer), center)
  assert.equal(storage.getItem('weact:demo:stock:v4'), legacy)
  const repeated = seedMembers([...db.orders, ...db.orders])
  assert.equal(repeated.records.find((m) => m.id === customer)?.points, 380)
})

test('同一账户两个窗口并发调分仅一笔生效，顾客跨端查账不可读取内部操作说明', async () => {
  const storage = new MemoryStorage()
  const login = await dispatch(
    'admin',
    {
      method: 'POST',
      path: '/login',
      body: JSON.stringify({ username: 'suchuan.ops', password: 'weact123' }),
    },
    storage,
  )
  const authorization = 'Bearer ' + (login.data as { token: string }).token
  const adjust = () =>
    dispatch(
      'admin',
      {
        method: 'POST',
        path: '/members/' + customer + '/points',
        body: JSON.stringify(change),
        authorization,
      },
      storage,
    )
  const results = await Promise.all([adjust(), adjust()])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
  const center = await dispatch(
    'wemall',
    { method: 'GET', path: '/member-center', authorization: 'Bearer wemall-demo' },
    storage,
  )
  assert.equal(center.status, 200)
  const body = center.data as { member: { points: number }; entries: { reason: string }[] }
  assert.equal(body.member.points, 500)
  assert.equal(body.entries.length, 2)
  assert.equal(body.entries[0].reason, '品牌调整')
  assert.ok(!('operator' in body.entries[0]))
})
