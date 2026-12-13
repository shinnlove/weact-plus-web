import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  createMallClient,
  type MallCheckout,
  type CouponTicket,
  type CouponWallet,
  type MallOrder,
  type MallProduct,
  type MallQuote,
  type MallSelection,
} from '@weact/api'
import { profileFor, seedLedger, users, type Ledger } from '../packages/mocks/src/fixtures'
import { handleMall } from '../packages/mocks/src/mall'
import { actOnOrder, orderDetail } from '../packages/mocks/src/orders'

const admin = profileFor('admin', users.admin[0])
const jinhua = profileFor('subbranch', users.subbranch[0])
const hangzhou = profileFor('subbranch', users.subbranch[1])
const coat = { productId: 'SC-26103', skuId: 'SC-26103-OT-M', quantity: 2 }
const jeans = { productId: 'SC-26086', skuId: 'SC-26086-OT-L', quantity: 1 }
const knit = { productId: 'SC-26115', skuId: 'SC-26115-OT-M', quantity: 1 }
const selection: MallSelection = {
  storeId: 'jinhua',
  guideId: 'jinhua-1',
  deliveryMethod: 'express',
  items: [coat],
}
const call = (db: Ledger, path: string, data?: unknown) =>
  handleMall(db, data === undefined ? 'GET' : 'POST', path, data, 'wemall-demo')
const error = (run: () => unknown, status: number) => assert.throws(run, { status })
const quote = (db: Ledger, selected = selection) => call(db, '/quote', selected) as MallQuote
function checkout(db: Ledger, selected = selection): MallCheckout {
  return {
    ...selected,
    requestId: 'request-001',
    quoteKey: quote(db, selected).quoteKey,
    phone: '13900000000',
    receiver: '顾客甲',
    address: '浙江省金华市示例路 1 号',
    buyerNote: '周末送达',
  }
}
const submit = (db: Ledger, input = checkout(db)) => call(db, '/orders', input) as MallOrder
const pay = (db: Ledger, o: MallOrder) =>
  call(db, '/orders/' + o.id + '/mock-pay', { version: o.version }) as MallOrder
const receive = (db: Ledger, o: MallOrder) =>
  call(db, '/orders/' + o.id + '/receive', { version: o.version }) as MallOrder

test('顾客会话与商户隔离，仅显示所选门店已授权上架商品与该店可售库存', () => {
  const db = seedLedger()
  for (const token of ['', 'suchuan.ops', 'jinhua.chen'])
    error(() => handleMall(db, 'GET', '/orders', {}, token), 401)
  assert.deepEqual(call(db, '/orders'), [])
  error(() => call(db, '/orders/O-1001'), 404)
  error(() => call(db, '/orders/O-1002/mock-pay', { version: 1 }), 404)
  for (const store of ['cloud', '__proto__'])
    error(() => call(db, '/stores/' + store + '/products'), 404)
  const path = '/stores/jinhua/products/SC-26103'
  const p = call(db, path) as MallProduct
  assert.equal(p.skus[1].stock, 8)
  assert.equal((call(db, '/stores/hangzhou/products/SC-26103') as MallProduct).skus[1].stock, 3)
  for (const key of [
    'byStore',
    'authorizedStoreIds',
    'branchActive',
    'commission',
    'exchangeRules',
    'warningThreshold',
  ])
    assert.ok(!(key in p))
  for (const key of ['transit', 'lastReceipt', 'barcode']) assert.ok(!(key in p.skus[1]))
  p.skus[1].stock = 0
  assert.equal(db.catalog[0].byStore.jinhua[1].stock, 8)
  error(() => call(db, '/stores/shanghai/products/SC-26103'), 404)
  db.catalog[0].active = false
  assert.ok(call(db, path))
  db.catalog[0].branchActive.jinhua = false
  error(() => call(db, path), 404)
  assert.ok(!(call(db, '/stores/jinhua/products') as MallProduct[]).some((p) => p.id === coat.productId))
  assert.ok(call(db, '/stores/hangzhou/products/SC-26103'))
  db.catalog[0].recycledAt = new Date().toISOString()
  error(() => call(db, '/stores/hangzhou/products/SC-26103'), 404)
})

test('报价与下单共用金额规则，按整单收取模板运费，商户行保留提成和返分', () => {
  const db = seedLedger()
  const cart = { ...selection, items: [coat, jeans, { ...jeans, skuId: 'SC-26086-OT-M' }] }
  const q = quote(db, cart)
  assert.equal(q.subtotal, 3596)
  assert.equal(q.freight, 8)
  assert.equal(q.payable, 3604)
  assert.equal(q.rewardPoints, 60)
  assert.equal(quote(db, { ...cart, deliveryMethod: 'pickup' }).freight, 0)
  assert.equal(quote(db).freight, 0)
  assert.equal(db.catalog[0].byStore.jinhua[1].stock, 8)
  assert.ok(!('commission' in q.items[0]))
  const order = submit(db, checkout(db, cart))
  const internal = orderDetail(db, jinhua, order.id)
  assert.equal(internal.guideName, '陈溪')
  assert.equal(internal.commission, 149.9)
  assert.equal(internal.items[0].commission, 129.9)
  assert.equal(internal.items[1].commission, 10)
  assert.equal(internal.items[0].rewardPoints, 40)
  assert.equal(internal.buyerNote, '周末送达')
  assert.equal(order.payable, q.payable)
  assert.equal(order.paidAmount, 0)
  assert.equal(order.status, 'unpaid')
  assert.equal(db.catalog[0].byStore.jinhua[1].stock, 6)
  assert.equal(db.catalog[0].byStore.hangzhou[1].stock, 3)
  assert.equal(db.catalog[0].byStore.cloud[1].stock, 96)
  assert.equal(db.catalog[0].byStore.online[1].stock, 24)
  assert.equal(db.catalog[1].byStore.jinhua[1].transit, 6)
  error(() => orderDetail(db, hangzhou, order.id), 404)
  db.catalog[0].price = 1000
  assert.equal(orderDetail(db, admin, order.id).items[0].unitPrice, 1299)
})

test('金额以分汇总，按行取整，未选导购不生成提成', () => {
  const db = seedLedger()
  db.catalog[0].price = 10.15
  db.catalog[1].price = 20.29
  const cart = { ...selection, items: [coat, jeans] }
  const o = submit(db, checkout(db, cart))
  assert.equal(o.payable, 48.59)
  assert.equal(orderDetail(db, admin, o.id).items[0].commission, 1.02)
  const other = submit(db, { ...checkout(db, { ...selection, guideId: '' }), requestId: 'request-002' })
  assert.equal(orderDetail(db, admin, other.id).commission, 0)
  assert.equal(other.guideName, '')
})

test('校验门店、导购、规格、仅自提混单及恶意字段，拒绝部分扣减', () => {
  const db = seedLedger()
  const before = structuredClone(db)
  for (const data of [
    null,
    {},
    { ...selection, guideId: 'hangzhou-1' },
    { ...selection, items: [coat, coat] },
    { ...selection, items: [{ ...coat, skuId: jeans.skuId }] },
    { ...selection, items: [knit] },
    { ...selection, deliveryMethod: 'pickup', items: [coat, knit] },
    { ...selection, deliveryMethod: 'courier' },
    { ...selection, items: [{ ...coat, unitPrice: 0.01 }] },
    ...[0, -1, 1.5, 100, '2', null, NaN].map((quantity) => ({
      ...selection,
      items: [{ ...coat, quantity }],
    })),
  ])
    error(() => call(db, '/quote', data), 400)
  const data = checkout(db)
  for (const injected of [
    { receiver: '  ' },
    { address: '' },
    { phone: '123' },
    { requestId: 'a' },
    { buyerNote: 'a'.repeat(201) },
    { customerId: 'other' },
    { paidAmount: 0.01 },
    { commission: 1000 },
    { status: 'paid' },
    { payable: 0.01 },
    { freight: 0 },
  ]) {
    error(() => call(db, '/orders', { ...data, ...injected }), 400)
  }
  error(() => submit(db, { ...data, quoteKey: 'stale' }), 409)
  error(() => submit(db, { ...data, items: [coat, { ...jeans, quantity: 99 }] }), 409)
  assert.deepEqual(db, before)
})

test('提交重新检查价格、上架状态和整单库存，报价不预扣', () => {
  const db = seedLedger()
  const data = checkout(db, { ...selection, items: [coat, jeans] })
  db.catalog[1].price += 1
  error(() => submit(db, data), 409)
  db.catalog[1].price -= 1
  db.catalog[1].branchActive.jinhua = false
  error(() => submit(db, data), 404)
  db.catalog[1].branchActive.jinhua = true
  db.catalog[1].byStore.jinhua[2].stock = 0
  error(() => submit(db, data), 409)
  assert.equal(db.catalog[0].byStore.jinhua[1].stock, 8)
  assert.deepEqual(call(db, '/orders'), [])
})

test('最后一件重试只扣一次，同键异参冲突，未付款撤单仅回补原店一次', () => {
  const db = seedLedger()
  const stock = db.catalog[0].byStore.jinhua[1]
  stock.stock = 2
  const data = checkout(db)
  const o = submit(db, data)
  assert.equal(stock.stock, 0)
  assert.deepEqual(submit(structuredClone(db), data), o)
  error(() => submit(db, { ...data, buyerNote: '新的留言' }), 409)
  error(() => submit(db, { ...data, requestId: 'different-request' }), 409)
  assert.equal((call(db, '/orders') as MallOrder[]).length, 1)
  const cancelled = actOnOrder(db, admin, o.id, {
    type: 'cancel',
    version: o.version,
    reason: '顾客修改尺码',
  })
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(submit(db, data).status, 'cancelled')
  error(() => pay(db, submit(db, data)), 409)
  assert.equal(stock.stock, 2)
  assert.equal(db.catalog[0].byStore.hangzhou[1].stock, 3)
})

test('顾客按商户最新版本支付，商户发货，顾客查看物流并签收一次', () => {
  const db = seedLedger()
  const o = submit(db)
  const path = '/orders/' + o.id
  error(() => receive(db, o), 409)
  error(() => call(db, path + '/mock-pay', { version: o.version, amount: 1 }), 400)
  const changed = actOnOrder(db, jinhua, o.id, {
    type: 'price',
    version: o.version,
    reason: '内部折让',
    amount: 1800.05,
  })
  error(() => pay(db, o), 409)
  const paid = pay(db, call(db, path) as MallOrder)
  assert.equal(paid.paidAmount, changed.payable)
  error(() => pay(db, paid), 409)
  error(() => receive(db, paid), 409)
  const note = actOnOrder(db, jinhua, o.id, {
    type: 'remark',
    version: paid.version,
    remark: '内部备注',
  })
  const accepted = actOnOrder(db, jinhua, o.id, { type: 'accept', version: note.version })
  actOnOrder(db, jinhua, o.id, {
    type: 'ship',
    version: accepted.version,
    carrier: '顺丰',
    trackingNo: 'SF000123',
  })
  const shipped = call(db, path) as MallOrder
  assert.equal(shipped.logistics?.trackingNo, 'SF000123')
  for (const key of [
    'remark',
    'actions',
    'history',
    'customerId',
    'commission',
    'cancelReason',
    'requestId',
  ])
    assert.ok(!(key in shipped))
  assert.ok(!('commission' in shipped.items[0]))
  const completed = receive(db, shipped)
  assert.equal(completed.status, 'completed')
  assert.equal(completed.rewardPoints, 40)
  error(() => receive(db, completed), 409)
  assert.equal(orderDetail(db, admin, o.id).history.filter((h) => h.message.includes('获得')).length, 1)
  assert.equal(db.catalog[0].byStore.jinhua[1].stock, 6)
})

test('自提单须商户先确认交付，不生成虚构物流', () => {
  const db = seedLedger()
  const data = checkout(db, { ...selection, deliveryMethod: 'pickup', items: [knit] })
  const order = submit(db, { ...data, address: '' })
  assert.equal(order.address, '到店自提')
  const paid = pay(db, order)
  const accepted = actOnOrder(db, jinhua, order.id, { version: paid.version, type: 'accept' })
  error(() => receive(db, call(db, '/orders/' + order.id) as MallOrder), 409)
  actOnOrder(db, admin, order.id, { version: accepted.version, type: 'pickup', confirmed: true })
  const done = receive(db, call(db, '/orders/' + order.id) as MallOrder)
  assert.equal(done.logistics, null)
  assert.equal(done.status, 'completed')
})

test('API 模式默认禁止调用模拟支付，不发送任何请求', async () => {
  let calls = 0
  const api = createMallClient({
    token: () => '',
    adapter: async () => {
      calls++
      throw new Error('无效网络请求')
    },
  })
  await assert.rejects(api.mockPay('O-1001', 1), /仅演示环境/)
  assert.equal(calls, 0)
})

test('线上云总店只用线上仓，禁止绑定、伪传导购和到店自提，保留实体店绑定', () => {
  const db = seedLedger()
  const online: MallSelection = { ...selection, storeId: 'online', guideId: '' }
  const guides = structuredClone(call(db, '/stores/jinhua/guides'))
  assert.deepEqual(call(db, '/stores/online/guides'), [])
  error(
    () => call(db, '/stores/online/guides/select', { guideId: 'jinhua-1', previousGuideId: '' }),
    400,
  )
  error(() => call(db, '/stores/online/products/SC-26115'), 404)
  error(() => quote(db, { ...online, deliveryMethod: 'pickup' }), 400)
  const input = checkout(db, online)
  error(() => submit(db, { ...input, guideId: 'jinhua-1' }), 400)
  const products = db.catalog[0].byStore
  const stock = () => [products.cloud[1].stock, products.online[1].stock, products.jinhua[1].stock]
  assert.deepEqual(stock(), [96, 24, 8])
  const order = submit(db, input)
  assert.deepEqual(stock(), [96, 22, 8])
  assert.equal(order.guideId, '')
  const detail = orderDetail(db, admin, order.id)
  assert.equal(detail.commission, 0)
  assert.equal(detail.items[0].commission, 0)
  error(() => orderDetail(db, jinhua, order.id), 404)
  const legacy = db.orders.find((o) => o.id === order.id)!
  Object.assign(legacy, { guideId: 'jinhua-1', guideName: '陈溪', commission: 50 })
  legacy.items[0].commission = 50
  assert.equal((call(db, '/orders/' + order.id) as MallOrder).guideName, '')
  assert.equal(orderDetail(db, admin, order.id).guideId, undefined)
  assert.equal(orderDetail(db, admin, order.id).items[0].commission, 0)
  assert.equal(legacy.commission, 50)
  call(db, '/orders/' + order.id + '/cancel', { version: order.version })
  assert.deepEqual(stock(), [96, 24, 8])
  assert.deepEqual(call(db, '/stores/jinhua/guides'), guides)
})

test('线上云总店不可领到店券，通用线上折扣可用于线上仓的商品', () => {
  const db = seedLedger()
  const wallet = call(db, '/stores/online/coupons') as CouponWallet
  assert.ok(!wallet.campaigns.some((c) => c.id === 'store' || c.id === 'new'))
  error(() => call(db, '/coupons/store/claim', { storeId: 'online' }), 403)
  const ticket = call(db, '/coupons/spring/claim', { storeId: 'online' }) as CouponTicket
  const online = { ...selection, storeId: 'online', guideId: '', couponId: ticket.id }
  assert.equal(quote(db, online).coupon?.amount, 259.8)
  assert.equal(submit(db, checkout(db, online)).payable, 2338.2)
})

test('兼容旧分店订单的 -1 未绑定标记，隐藏遗留姓名与分成，保留商品返分', () => {
  const db = seedLedger()
  const order = submit(db)
  const legacy = db.orders.find((o) => o.id === order.id)!
  legacy.guideId = '-1'
  const merchant = orderDetail(db, admin, order.id)
  assert.equal(merchant.guideName, undefined)
  assert.equal(merchant.commission, 0)
  assert.equal(merchant.items[0].commission, 0)
  assert.equal(merchant.items[0].rewardPoints, 40)
  const mall = call(db, '/orders/' + order.id) as MallOrder
  assert.equal(mall.guideId, '')
  assert.equal(mall.guideName, '')
  assert.equal(mall.rewardPoints, 40)
})
