import assert from 'node:assert/strict'
import test from 'node:test'
import type { CouponTicket, MallOrder, MallQuote } from '@weact/api'
import { createMockApi } from '../packages/mocks/src/engine'
import { domainDispatch as dispatch } from './domain'
import { ledgerKey, sharedLedger } from '../packages/mocks/src/ledger'
import { MemoryStorage } from './memory'

async function session() {
  const storage = new MemoryStorage()
  const { snapshot } = sharedLedger(storage)
  let token = ''
  const admin = createMockApi('admin', () => token, storage)
  token = (await admin.login('suchuan.ops', 'weact123')).token
  const post = (path: string, data: unknown) =>
    dispatch(
      'wemall',
      { method: 'POST', path, authorization: 'Bearer wemall-demo', body: JSON.stringify(data) },
      storage,
    )
  const ticket = (await post('/coupons/new/claim', { storeId: 'jinhua' })).data as CouponTicket
  const selected = {
    storeId: 'jinhua',
    guideId: 'jinhua-1',
    deliveryMethod: 'express',
    items: [{ productId: 'SC-26103', skuId: 'SC-26103-OT-M', quantity: 1 }],
    couponId: ticket.id,
  }
  const quote = (await post('/quote', selected)).data as MallQuote
  assert.equal(quote.payable, 1249)
  const send = (requestId: string) =>
    post('/orders', {
      ...selected,
      requestId,
      payment: quote.payable,
      receiver: '演示顾客',
      phone: '13900000000',
      address: '演示路 1 号',
    })
  const stock = () => snapshot().catalog[0].byStore.jinhua[1].stock
  return { admin, post, storage, snapshot, stock, send, selected, ticket }
}

test('顾客关闭待付订单会同时释放原店库存和优惠券，旧请求重试不占用新单的券', async () => {
  const { post, stock, send, snapshot, selected, ticket } = await session()
  const before = stock()
  const first = (await send('order-0001')).data as MallOrder
  assert.equal(stock(), before - 1)
  const cancel = '/orders/' + first.id + '/cancel'
  assert.equal((await post(cancel, { version: 1, storeId: 'hangzhou' })).status, 400)
  assert.equal((await post('/orders/O-1002/cancel', { version: 1 })).status, 404)
  assert.equal((await post(cancel, { version: 2 })).status, 409)
  assert.equal(stock(), before - 1)
  assert.equal(snapshot().coupons!.tickets[0].lockedBy, first.id)
  assert.equal(((await post(cancel, { version: 1 })).data as MallOrder).status, 'cancelled')
  assert.equal(stock(), before)
  assert.equal(snapshot().coupons!.tickets[0].lockedBy, undefined)
  const other = (
    await post('/quote', { ...selected, storeId: 'hangzhou', guideId: '', couponId: undefined })
  ).data as MallQuote
  assert.equal(other.couponOptions?.[0].id, ticket.id)
  assert.match(other.couponOptions?.[0].unavailable ?? '', /门店|本店/)
  const next = (await send('order-0002')).data as MallOrder
  assert.equal(((await send('order-0001')).data as MallOrder).status, 'cancelled')
  assert.equal((await post(cancel, { version: 2 })).status, 409)
  assert.equal(snapshot().coupons!.tickets[0].lockedBy, next.id)
  assert.equal(stock(), before - 1)
})

test('用券后按实付审核，协商退款按实际金额冲减工作台，保持已用记录与原单快照', async () => {
  const { admin, post, send, stock, snapshot } = await session()
  const sold = async () => Math.round((await admin.dashboard()).sales.at(-1)!.value * 100)
  const start = await sold()
  const before = stock()
  const order = (await send('order-0003')).data as MallOrder
  const base = '/orders/' + order.id
  assert.equal((await post(base + '/mock-pay', { version: 1 })).status, 200)
  assert.equal((await post(base + '/cancel', { version: 2 })).status, 409)
  const submitted = (await post(base + '/refund', { version: 2, reason: '尺码选错了' }))
    .data as MallOrder
  assert.equal(submitted.refund?.previousStatus, 'paid')
  assert.equal(await sold(), start + 124900)
  const approval = { version: 3, decision: 'approve' as const, amount: 1299 }
  await assert.rejects(admin.reviewRefund(order.id, approval), { status: 400 })
  assert.equal(stock(), before - 1)
  const closed = await admin.reviewRefund(order.id, { ...approval, amount: 1238.99 })
  assert.equal(await sold(), start + 1001)
  assert.equal(closed.paidAmount, 1249)
  assert.equal(closed.coupon?.amount, 50)
  assert.equal(closed.commission, 64.95)
  assert.equal(stock(), before)
  assert.equal((await admin.couponRecords()).filter((r) => r.orderId === order.id).length, 1)
  assert.equal(snapshot().coupons!.tickets[0].record?.orderId, order.id)
  assert.equal((await send('order-0004')).status, 409)
})

test('升级第三版保留签收、历史订单、库存与幂等记录，后续旧页面写入不覆盖新版', async () => {
  const { storage, snapshot, send } = await session()
  const db = snapshot()
  delete db.members
  delete db.guides
  delete db.coupons
  for (const row of db.orders) {
    delete row.refund
    delete row.signedAt
  }
  db.mallSubmissions = [
    { requestId: 'v3-request', orderId: 'O-1001', customerId: 'demo-customer', payload: '{}' },
  ]
  db.catalog[0].byStore.jinhua[1].stock = 27
  const legacy = JSON.stringify(db)
  storage.setItem('weact:demo:stock:v3', legacy)
  storage.removeItem(ledgerKey)
  const v4 = snapshot()
  assert.ok(v4.orders.find((o) => o.status === 'completed')?.signedAt)
  assert.equal(v4.orders.find((o) => o.status === 'refund_pending')?.refund?.status, 'pending')
  assert.equal(v4.coupons!.tickets.length, 0)
  assert.equal(v4.mallSubmissions?.[0].requestId, 'v3-request')
  assert.equal(storage.getItem('weact:demo:stock:v3'), legacy)
  storage.setItem('weact:demo:stock:v3', '{}')
  assert.equal(snapshot().catalog[0].byStore.jinhua[1].stock, 27)
  assert.equal((await send('order-0005')).status, 404)
})
