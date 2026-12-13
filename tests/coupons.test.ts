import assert from 'node:assert/strict'
import test from 'node:test'
import type {
  CouponDraft,
  CouponTicket,
  CouponWallet,
  MallOrder,
  MallQuote,
  MallSelection,
  Scope,
} from '@weact/api'
import {
  checkCoupon,
  claimCoupon,
  couponRecords,
  coupons,
  createCoupon,
  redeemCoupon,
  stopCoupon,
} from '../packages/mocks/src/coupons'
import { domainDispatch as dispatch } from './domain'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { createMockApi } from '../packages/mocks/src/engine'
import { profileFor, seedLedger, users, type Ledger } from '../packages/mocks/src/fixtures'
import { handleMall } from './domain'
import { actOnOrder } from '../packages/mocks/src/orders'
import { reviewRefund } from '../packages/mocks/src/refunds'
import { MemoryStorage } from './memory'

const admin = profileFor('admin', users.admin[0])
const jinhua = profileFor('subbranch', users.subbranch[0])
const hangzhou = profileFor('subbranch', users.subbranch[1])
const coat = { productId: 'SC-26103', skuId: 'SC-26103-OT-M', quantity: 1 }
const jeans = { productId: 'SC-26086', skuId: 'SC-26086-OT-L', quantity: 1 }
const iso = (ms: number) => new Date(ms).toISOString()
const draft = (overrides: Partial<CouponDraft> = {}): CouponDraft => ({
  name: '冬日限定',
  kind: 'cash',
  value: 50,
  threshold: 500,
  limit: 100,
  startsAt: iso(Date.now() - 60000),
  endsAt: iso(Date.now() + 3600000),
  channel: 'both',
  storeIds: [],
  productIds: [],
  originalOnly: false,
  ownStoreOnly: false,
  ...overrides,
})
const mall = (db: Ledger, path: string, data?: unknown) =>
  handleMall(db, data === undefined ? 'GET' : 'POST', path, data, 'wemall-demo')
const wallet = (db: Ledger, store = 'jinhua') =>
  mall(db, '/stores/' + store + '/coupons') as CouponWallet
const claim = (db: Ledger, id = 'new', storeId = 'jinhua') =>
  mall(db, '/coupons/' + id + '/claim', { storeId }) as CouponTicket
const selection = (couponId: string, overrides: Partial<MallSelection> = {}): MallSelection => ({
  storeId: 'jinhua',
  guideId: '',
  deliveryMethod: 'express',
  items: [coat],
  couponId,
  ...overrides,
})
const quote = (db: Ledger, input: MallSelection) => mall(db, '/quote', input) as MallQuote
function checkout(db: Ledger, couponId: string) {
  const input = selection(couponId)
  return {
    ...input,
    requestId: 'order-001',
    payment: quote(db, input).payable,
    receiver: '小禾',
    phone: '13900000000',
    address: '浙江省金华市示例路 1 号',
  }
}
const check = (ticket: CouponTicket) => ({
  code: ticket.code!,
  pin: ticket.pin!,
  productId: coat.productId,
  quantity: 1,
})
const rejects = (run: () => unknown, status: number) => assert.throws(run, { status })

test('总店管理、分店核销与套餐权限分离，不从请求体接受操作人或门店', async () => {
  const store = new MemoryStorage()
  async function login(scope: Scope, user: string) {
    let token = ''
    const api = createMockApi(scope, () => token, store)
    token = (await api.login(user, 'weact123')).token
    return api
  }
  const cloud = await login('admin', 'suchuan.ops')
  const branch = await login('subbranch', 'jinhua.chen')
  const limited = await login('admin', 'suchuan.read')
  const clerk = await login('subbranch', 'jinhua.plus')
  const campaign = await cloud.createCoupon(draft())
  assert.equal((await cloud.coupons())[0].id, campaign.id)
  await assert.rejects(branch.createCoupon(draft()), { status: 403 })
  await assert.rejects(branch.stopCoupon(campaign.id), { status: 403 })
  await assert.rejects(limited.couponRecords(), { status: 403 })
  await assert.rejects(limited.createCoupon(draft()), { status: 403 })
  await assert.rejects(clerk.couponRecords(), { status: 403 })
  const form = {
    code: '0000012345',
    pin: '098765',
    productId: coat.productId,
    quantity: 1,
    storeId: 'hangzhou',
  }
  await assert.rejects(cloud.checkCoupon(form), { status: 403 })
  await assert.rejects(branch.checkCoupon(form), { status: 400 })
  assert.equal((await cloud.stopCoupon(campaign.id)).status, 'stopped')
})

test('建券拒绝异常日期、精度、门店、商品、发行量及越权字段，失败不写入活动', () => {
  const db = seedLedger()
  const before = coupons(db, admin)
  for (const bad of [
    { name: ' ' },
    { name: '券'.repeat(37) },
    { kind: 'unknown' },
    { channel: 'all' },
    { storeIds: ['cloud'] },
    { productIds: ['missing'] },
    { storeIds: ['jinhua', 'jinhua'] },
    { productIds: [coat.productId, coat.productId] },
    { claimed: 30 },
    { value: 0 },
    { value: 0.001 },
    { threshold: -0.01 },
    { threshold: NaN },
    { limit: 0 },
    { limit: 1.5 },
    { limit: 100001 },
    { value: '15' },
    { originalOnly: 0 },
    { kind: 'discount', value: 10 },
    { kind: 'discount', value: 8.88 },
    { startsAt: '2026-02-30T00:00:00Z' },
    { endsAt: 'bad' },
    { startsAt: iso(Date.now() + 7200000) },
    { endsAt: iso(Date.now() - 1) },
  ])
    rejects(() => createCoupon(db, admin, { ...draft(), ...bad } as CouponDraft), 400)
  assert.deepEqual(coupons(db, admin), before)
})

test('活动按开始时刻和截止时刻判断，过期凭证不可核销，禁止冒领、重复和超发', (t) => {
  const now = Date.now()
  t.mock.timers.enable({ apis: ['Date'], now })
  const db = seedLedger()
  const id = createCoupon(
    db,
    admin,
    draft({ startsAt: iso(now + 1), endsAt: iso(now + 100), limit: 1 }),
  ).id
  assert.equal(coupons(db, admin)[0].status, 'upcoming')
  rejects(() => claim(db, id), 409)
  t.mock.timers.tick(1)
  rejects(() => mall(db, '/coupons/' + id + '/claim', { storeId: 'jinhua', customerId: 'other' }), 400)
  const ticket = claim(db, id)
  assert.equal(ticket.campaign.status, 'exhausted')
  for (const field of ['limit', 'used', 'claimed', 'locked']) {
    assert.ok(!(field in ticket.campaign))
    assert.ok(wallet(db).campaigns.every((c) => !(field in c)))
  }
  rejects(() => claim(db, id), 409)
  rejects(() => claimCoupon(db, 'other', id, 'hangzhou'), 409)
  assert.equal(coupons(db, admin)[0].claimed, 1)
  t.mock.timers.tick(98)
  assert.equal(checkCoupon(db, jinhua, check(ticket)).payable, 1249)
  t.mock.timers.tick(1)
  assert.equal(coupons(db, admin)[0].status, 'ended')
  assert.equal(wallet(db).tickets[0].status, 'expired')
  assert.ok(!('code' in wallet(db).tickets[0]))
  rejects(() => checkCoupon(db, jinhua, check(ticket)), 409)
  rejects(() => quote(db, selection(ticket.id)), 409)
})

test('停发不影响既有权益，全店可领但仅限领取店使用，个人券不可借给其他账号', () => {
  const db = seedLedger()
  assert.ok(!wallet(db, 'hangzhou').campaigns.some((c) => c.id === 'new'))
  rejects(() => claim(db, 'new', 'hangzhou'), 403)
  const id = createCoupon(db, admin, draft({ ownStoreOnly: true })).id
  const ticket = claim(db, id)
  const other = claimCoupon(db, 'other', id, 'jinhua')
  assert.equal(wallet(db).tickets.length, 1)
  assert.ok(!wallet(db).campaigns.some((c) => c.id === id))
  rejects(() => quote(db, selection(other.id)), 404)
  rejects(() => claim(db, id, 'hangzhou'), 409)
  stopCoupon(db, admin, id)
  rejects(() => claimCoupon(db, 'third', id, 'jinhua'), 409)
  rejects(() => checkCoupon(db, hangzhou, check(ticket)), 403)
  rejects(() => quote(db, selection(ticket.id, { storeId: 'hangzhou' })), 403)
  assert.equal(quote(db, selection(ticket.id)).payable, 1249)
})

test('门槛只计适用商品，运费不参与，折扣按分计算，正价限制由商品表确定', () => {
  const db = seedLedger()
  const create = (data: Partial<CouponDraft>) => claim(db, createCoupon(db, admin, draft(data)).id)
  const restricted = create({ productIds: [jeans.productId] })
  rejects(() => quote(db, selection(restricted.id, { items: [jeans] })), 409)
  rejects(() => quote(db, selection(restricted.id, { items: [coat, jeans] })), 409)
  const discount = create({
    kind: 'discount',
    value: 8.5,
    threshold: 499,
    productIds: [jeans.productId],
  })
  const q = quote(db, selection(discount.id, { items: [coat, jeans] }))
  assert.equal(q.freight, 8)
  assert.equal(q.coupon?.amount, 74.85)
  assert.equal(q.payable, 1731.15)
  const cash = create({ value: 600, threshold: 0, productIds: [jeans.productId] })
  assert.equal(quote(db, selection(cash.id, { items: [coat, jeans] })).payable, 1307.01)
  const original = create({ originalOnly: true })
  rejects(() => checkCoupon(db, jinhua, check(original)), 409)
  db.catalog[0].originalPrice = db.catalog[0].price
  assert.equal(checkCoupon(db, jinhua, check(original)).amount, 50)
  assert.equal(quote(db, selection(original.id)).payable, 1249)
})

test('核销重验券码、门店商品、现价和渠道，登记 POS 成交不重复扣库存，记录仅本店可见', () => {
  const db = seedLedger()
  const ticket = claim(db, 'store')
  const online = claim(db, 'spring')
  assert.ok(!('pin' in online))
  const options = quote(db, selection(online.id)).couponOptions!
  assert.equal(options.find((o) => o.id === online.id)?.amount, 129.9)
  assert.match(options.find((o) => o.id === ticket.id)!.unavailable!, /门店/)
  rejects(() => quote(db, selection(ticket.id)), 409)
  const form = check(ticket)
  const wrong = form.pin === '000000' ? '111111' : '000000'
  rejects(() => checkCoupon(db, jinhua, { ...form, pin: wrong }), 404)
  rejects(() => checkCoupon(db, hangzhou, { ...form, productId: 'SC-26115' }), 404)
  rejects(() => checkCoupon(db, jinhua, { ...form, quantity: 0 }), 400)
  const preview = checkCoupon(db, hangzhou, form)
  const receipt = { ...form, expectedPayable: preview.payable, remark: '门店小票 132' }
  db.catalog[0].price -= 5
  rejects(() => redeemCoupon(db, hangzhou, receipt), 409)
  assert.equal(couponRecords(db, admin).length, 0)
  receipt.expectedPayable = checkCoupon(db, hangzhou, form).payable
  const stock = structuredClone(db.catalog[0].byStore)
  const record = redeemCoupon(db, hangzhou, receipt)
  assert.deepEqual(db.catalog[0].byStore, stock)
  assert.equal(record.operator, hangzhou.name)
  assert.ok(!('pin' in record || 'code' in record))
  assert.deepEqual(couponRecords(db, admin), [record])
  assert.deepEqual(couponRecords(db, hangzhou), [record])
  assert.deepEqual(couponRecords(db, jinhua), [])
  assert.equal(wallet(db).tickets.find((t) => t.id === ticket.id)?.usedStoreId, hangzhou.storeId)
  rejects(() => redeemCoupon(db, hangzhou, receipt), 409)
})

test('提交锁券与请求重放、禁止二次改价、关单解锁、门店先核销后旧报价不可再提交', () => {
  const db = seedLedger()
  const ticket = claim(db)
  const input = checkout(db, ticket.id)
  const receipt = { ...check(ticket), expectedPayable: 1249, remark: '' }
  const order = mall(db, '/orders', input) as MallOrder
  assert.equal(order.coupon?.amount, 50)
  assert.equal(order.payable, 1249)
  assert.deepEqual(mall(db, '/orders', input), order)
  assert.equal(wallet(db).tickets[0].status, 'locked')
  assert.equal(coupons(db, admin)[0].locked, 1)
  rejects(() => redeemCoupon(db, jinhua, receipt), 409)
  rejects(() => mall(db, '/orders', { ...input, requestId: 'order-002' }), 409)
  rejects(
    () => actOnOrder(db, admin, order.id, { type: 'price', version: 1, amount: 10, reason: '降价' }),
    409,
  )
  actOnOrder(db, admin, order.id, { type: 'cancel', version: 1, reason: '选错规格' })
  assert.equal(wallet(db).tickets[0].status, 'available')
  assert.equal(coupons(db, admin)[0].locked, 0)
  redeemCoupon(db, jinhua, receipt)
  rejects(() => mall(db, '/orders', { ...input, requestId: 'order-002' }), 409)
  assert.equal(db.catalog[0].byStore.jinhua[1].stock, 8)
})

test('更换抵扣金额不同的券须重报价，锁券后跨过失效时刻仍可按原单付款，退款按实付且不返券', (t) => {
  const now = Date.now()
  t.mock.timers.enable({ apis: ['Date'], now })
  const db = seedLedger()
  const ticket = claim(db, createCoupon(db, admin, draft({ endsAt: iso(now + 1) })).id)
  const input = checkout(db, ticket.id)
  const other = claim(db, createCoupon(db, admin, draft({ value: 30 })).id)
  rejects(() => mall(db, '/orders', { ...input, couponId: other.id }), 409)
  const order = mall(db, '/orders', input) as MallOrder
  t.mock.timers.tick(1)
  const paid = mall(db, '/orders/' + order.id + '/mock-pay', { version: order.version }) as MallOrder
  assert.equal(paid.paidAmount, 1249)
  assert.equal(couponRecords(db, jinhua)[0].orderId, order.id)
  assert.equal(coupons(db, admin).find((c) => c.id === ticket.campaign.id)!.used, 1)
  assert.equal(coupons(db, admin).find((c) => c.id === ticket.campaign.id)!.locked, 0)
  const pending = mall(db, '/orders/' + order.id + '/refund', {
    version: paid.version,
    reason: '撤单',
  }) as MallOrder
  const review = (amount: number) =>
    reviewRefund(db, admin, order.id, { decision: 'approve', version: pending.version, amount })
  assert.throws(() => review(1299))
  assert.equal(review(1249).status, 'refunded')
  const used = wallet(db).tickets.find((t) => t.id === ticket.id)!
  assert.equal(used.status, 'used')
  assert.ok(!('pin' in used || 'code' in used))
  assert.equal(couponRecords(db, admin).length, 1)
  rejects(() => checkCoupon(db, jinhua, check(ticket)), 409)
})

test('同券线上下单和线下核销同时到达，先提交者独占，失败方不再扣库存或记账', async () => {
  for (const onlineFirst of [true, false]) {
    const storage = new MemoryStorage()
    const ledger = sharedLedger(storage)
    const db = ledger.snapshot()
    const ticket = claim(db)
    const data = checkout(db, ticket.id)
    ledger.persist(db)
    const branch = createMockApi('subbranch', () => '', storage)
    const { token } = await branch.login('jinhua.chen', 'weact123')
    const web = () =>
      dispatch(
        'wemall',
        {
          method: 'POST',
          path: '/orders',
          authorization: 'Bearer wemall-demo',
          body: JSON.stringify(data),
        },
        storage,
      )
    const pos = () =>
      dispatch(
        'subbranch',
        {
          method: 'POST',
          path: '/coupons/redeem',
          authorization: 'Bearer ' + token,
          body: JSON.stringify({ ...check(ticket), expectedPayable: 1249, remark: '' }),
        },
        storage,
      )
    const result = await Promise.all(onlineFirst ? [web(), pos()] : [pos(), web()])
    assert.deepEqual(
      result.map((r) => r.status),
      [200, 409],
    )
    const after = ledger.snapshot()
    assert.equal(wallet(after).tickets[0].status, onlineFirst ? 'locked' : 'used')
    assert.equal(after.catalog[0].byStore.jinhua[1].stock, onlineFirst ? 7 : 8)
    assert.equal(couponRecords(after, admin).length, onlineFirst ? 0 : 1)
  }
})

test('过期后顾客取消未付订单，归还库存且优惠券失效，不可再次核销', (t) => {
  const now = Date.now()
  t.mock.timers.enable({ apis: ['Date'], now })
  const db = seedLedger()
  const ticket = claim(db, createCoupon(db, admin, draft({ endsAt: iso(now + 1) })).id)
  const order = mall(db, '/orders', checkout(db, ticket.id)) as MallOrder
  t.mock.timers.tick(1)
  assert.equal(wallet(db).tickets[0].status, 'locked')
  mall(db, '/orders/' + order.id + '/cancel', { version: order.version })
  assert.equal(db.catalog[0].byStore.jinhua[1].stock, 8)
  assert.equal(wallet(db).tickets[0].status, 'expired')
  assert.equal(coupons(db, admin)[0].locked, 0)
  rejects(() => checkCoupon(db, jinhua, check(ticket)), 409)
})
