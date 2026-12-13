import assert from 'node:assert/strict'
import test from 'node:test'
import type { Order, ReviewDraft, ReviewReply } from '@weact/api'
import { profileFor, seedLedger, users } from '../packages/mocks/src/fixtures'
import { selectGuide, setGuideActive } from '../packages/mocks/src/guides'
import { dispatch } from '../packages/mocks/src'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { applyRefund, reviewRefund } from '../packages/mocks/src/refunds'
import {
  guideReviews,
  orderReviews,
  productReviews,
  replyReview,
  reviews,
  seedReviews,
  submitReview,
} from '../packages/mocks/src/reviews'
import { MemoryStorage } from './memory'

const admin = profileFor('admin', users.admin[0])
const jinhua = profileFor('subbranch', users.subbranch[0])
const hangzhou = profileFor('subbranch', users.subbranch[1])
const buyer = 'demo-customer'
const coat = 'SC-26103'
const line = { productId: coat, stars: 5, content: '  尺码合适。  ' }
const productOnly: ReviewDraft = { version: 1, anonymous: true, products: [line] }
const draft: ReviewDraft = { ...productOnly, guide: { stars: 4, content: ' 推荐很专业。 ' } }
const reply = { version: 1, reply: '  谢谢支持。  ' }
const reject = (action: () => unknown, status: number) => assert.throws(action, { status })

function purchase() {
  const db = seedLedger()
  const base = db.orders.find(
    (o) => o.storeId === 'jinhua' && o.items[0].productId === coat && o.status === 'paid',
  )!
  const order: Order = {
    ...structuredClone(base),
    id: 'WM-review',
    number: 'WM000012308',
    customerId: buyer,
    customer: '顾客小禾',
    status: 'completed',
    signedAt: new Date().toISOString(),
    guideId: 'jinhua-1',
    guideName: '陈溪',
    version: 1,
  }
  db.orders.unshift(order)
  return { db, order }
}

test('同款不同门店分别展示评价，示例只来自已签收的内置订单，公开结果不含订单信息', () => {
  const { db, order } = purchase()
  const gold = productReviews(db, buyer, 'jinhua', coat)
  const silver = productReviews(db, buyer, 'hangzhou', coat)
  assert.equal(gold.length, 1)
  assert.equal(silver.length, 1)
  assert.equal(gold[0].author, '金**')
  assert.equal(silver[0].author, '匿名顾客')
  assert.notEqual(gold[0].id, silver[0].id)
  assert.equal(guideReviews(db, buyer, 'jinhua', 'jinhua-1')[0].targetName, '陈溪')
  assert.equal(reviews(db, jinhua).length, 2)
  assert.equal(reviews(db, hangzhou).length, 2)
  assert.equal(reviews(db, admin).length, 4)
  for (const key of ['orderId', 'orderNumber', 'version', 'customerId', 'phone', 'customer', 'address'])
    assert.ok(!(key in gold[0]))
  assert.equal(seedReviews([order]).records.length, 0)
  assert.ok(!order.reviewed)
  reject(() => guideReviews(db, buyer, 'jinhua', 'hangzhou-1'), 404)
  reject(() => productReviews(db, buyer, 'shanghai', coat), 404)
})

test('未签收、退款中、非本人及旧版本订单均不可评，非法字段失败不落流水', () => {
  const { db, order } = purchase()
  const send = (data: ReviewDraft) => submitReview(db, buyer, order.id, data)
  reject(() => orderReviews(db, 'another', order.id), 404)
  reject(() => submitReview(db, 'another', order.id, draft), 404)
  for (const status of [
    'unpaid',
    'paid',
    'shipped',
    'cancelled',
    'refund_pending',
    'refunded',
  ] as const) {
    order.status = status
    reject(() => send(draft), 409)
  }
  order.status = 'completed'
  const previous = structuredClone(order)
  reject(() => send({ ...draft, version: 2 }), 409)
  for (const update of [
    { version: 0 },
    { anonymous: 0 },
    { customerId: 'another' },
    { storeId: 'hangzhou' },
    { products: [] },
    { guide: null },
    { products: [{ ...line, stars: 0 }] },
    { products: [{ ...line, content: ' \t' }] },
    { products: [{ ...line, stars: 2.5 }] },
    { products: [{ ...line, productId: 'not-ordered' }] },
    { products: [{ ...line, targetName: '伪造' }] },
    { guide: { ...draft.guide, stars: 6 } },
    { guide: { ...draft.guide, content: '好'.repeat(301) } },
    { guide: { ...draft.guide, guideId: 'jinhua-2' } },
  ])
    reject(() => send({ ...draft, ...update } as ReviewDraft), 400)
  reject(() => send(productOnly), 400)
  assert.deepEqual(orderReviews(db, buyer, order.id), [])
  assert.deepEqual(order, previous)
})

test('每款商品仅评价一次，多个规格合并，商品与导购必须同时校验成功才落账', () => {
  const { db, order } = purchase()
  const jeans = db.orders.flatMap((o) => o.items).find((item) => item.productId === 'SC-26086')!
  order.items.push({ ...order.items[0], skuId: 'SC-26103-OT-S', size: 'S' }, { ...jeans })
  const send = (data: ReviewDraft) => submitReview(db, buyer, order.id, data)
  reject(() => send(draft), 400)
  reject(() => send({ ...draft, products: [line, line] }), 400)
  const rating = { ...line, productId: jeans.productId, content: '好'.repeat(300) }
  reject(() => send({ ...draft, products: [line, rating], guide: { stars: 0, content: '无效' } }), 400)
  assert.equal(orderReviews(db, buyer, order.id).length, 0)
  const written = send({ ...draft, products: [rating, line] })
  assert.equal(written.length, 3)
  assert.equal(written[1].content, '尺码合适。')
  assert.equal(written[2].content, '推荐很专业。')
  assert.ok(written.every((r) => r.author === '匿名顾客'))
  assert.equal(order.status, 'completed')
  assert.equal(order.reviewed, true)
  assert.equal(order.version, 2)
  assert.match(order.history.at(-1)!.message, /评价/)
  written[0].content = '篡改返回值'
  assert.equal(orderReviews(db, buyer, order.id)[0].content, rating.content)
  reject(() => send({ ...draft, products: [rating, line], version: 2 }), 409)
})

test('线上云总店与历史云仓订单即使携带脏导购编号也只评价商品，分店不可见', () => {
  for (const storeId of ['online', 'cloud']) {
    const { db, order } = purchase()
    order.storeId = storeId
    order.storeName = '云总店'
    reject(() => submitReview(db, buyer, order.id, draft), 400)
    assert.equal(orderReviews(db, buyer, order.id).length, 0)
    const [result] = submitReview(db, buyer, order.id, productOnly)
    assert.equal(result.kind, 'product')
    assert.equal(result.storeId, 'online')
    assert.deepEqual(productReviews(db, buyer, 'online', coat), [result])
    assert.ok(reviews(db, admin).some((r) => r.id === result.id))
    assert.ok(!reviews(db, jinhua).some((r) => r.id === result.id))
    reject(() => replyReview(db, jinhua, result.id, reply), 404)
    reject(() => guideReviews(db, buyer, storeId, 'jinhua-1'), 404)
    db.catalog.find((p) => p.id === coat)!.active = false
    reject(() => productReviews(db, buyer, 'online', coat), 404)
    assert.deepEqual(orderReviews(db, buyer, order.id), [result])
  }
})

test('无导购的实体店订单即使评价时已绑定也不能补评导购', () => {
  const { db, order } = purchase()
  order.guideId = ''
  order.guideName = ''
  reject(() => submitReview(db, buyer, order.id, draft), 400)
  const rows = submitReview(db, buyer, order.id, { ...productOnly, anonymous: false })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].author, '顾**')
  assert.equal(rows[0].kind, 'product')
})

test('换绑后只评价成交时导购，停用导购或商品下架不丢历史，后续退款不回滚评价', () => {
  const { db, order } = purchase()
  selectGuide(db, buyer, 'jinhua', { guideId: 'jinhua-2', previousGuideId: 'jinhua-1' })
  const entries = submitReview(db, buyer, order.id, draft)
  assert.equal(entries[1].targetId, 'jinhua-1')
  assert.equal(guideReviews(db, buyer, 'jinhua', 'jinhua-1')[0].id, entries[1].id)
  assert.ok(!guideReviews(db, buyer, 'jinhua', 'jinhua-2').some((r) => r.id === entries[1].id))
  setGuideActive(db, admin, 'jinhua-1', { version: 1, active: false })
  reject(() => guideReviews(db, buyer, 'jinhua', 'jinhua-1'), 404)
  const product = db.catalog.find((p) => p.id === coat)!
  product.branchActive.jinhua = false
  reject(() => productReviews(db, buyer, 'jinhua', coat), 404)
  applyRefund(order, { version: order.version, reason: '尺码不符' })
  reviewRefund(db, admin, order.id, {
    version: order.version,
    decision: 'approve',
    amount: order.paidAmount,
    received: true,
  })
  assert.equal(order.status, 'refunded')
  assert.deepEqual(orderReviews(db, buyer, order.id), entries)
  assert.ok(reviews(db, jinhua).some((r) => r.id === entries[1].id))
})

test('总店和本店共享一次回复机会，拒绝越店、只读、旧版本与非法字段', () => {
  const { db, order } = purchase()
  const [{ id }] = submitReview(db, buyer, order.id, draft)
  reject(() => reviews(db, { ...admin, permissions: [] }), 403)
  reject(() => replyReview(db, { ...admin, permissions: ['review:read'] }, id, reply), 403)
  reject(() => replyReview(db, hangzhou, id, reply), 404)
  reject(() => replyReview(db, admin, id, { ...reply, version: 2 }), 409)
  for (const patch of [
    { reply: '   ' },
    { reply: '好'.repeat(301) },
    { version: 0 },
    { operator: '某商家' },
  ])
    reject(() => replyReview(db, jinhua, id, { ...reply, ...patch } as ReviewReply), 400)
  const done = replyReview(db, jinhua, id, reply)
  assert.equal(done.version, 2)
  assert.equal(done.reply, '谢谢支持。')
  assert.ok(done.repliedAt)
  assert.equal(done.orderNumber, order.number)
  assert.equal(orderReviews(db, buyer, order.id)[0].reply, done.reply)
  assert.equal(productReviews(db, buyer, 'jinhua', coat)[0].reply, done.reply)
  reject(() => replyReview(db, admin, id, { ...reply, version: 2 }), 409)
})

test('并发评价只写入一组结果，返回的订单同步评价标记，重试不改库存与积分', async () => {
  const storage = new MemoryStorage()
  const { db, order } = purchase()
  const { snapshot, persist } = sharedLedger(storage)
  persist(db)
  const path = '/orders/' + order.id
  const submit = () =>
    dispatch(
      'wemall',
      {
        method: 'POST',
        path: path + '/reviews',
        authorization: 'Bearer wemall-demo',
        body: JSON.stringify(draft),
      },
      storage,
    )
  const outcomes = await Promise.all([submit(), submit()])
  assert.deepEqual(outcomes.map((r) => r.status).sort(), [200, 409])
  const result = await dispatch(
    'wemall',
    { method: 'GET', path, authorization: 'Bearer wemall-demo' },
    storage,
  )
  assert.equal((result.data as Order).reviewed, true)
  const after = snapshot()
  assert.equal(orderReviews(after, buyer, order.id).length, 2)
  assert.deepEqual(after.members, db.members)
  assert.equal(after.catalog[0].byStore.jinhua[1].stock, db.catalog[0].byStore.jinhua[1].stock)
})
