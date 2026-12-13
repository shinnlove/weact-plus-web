import assert from 'node:assert/strict'
import test from 'node:test'
import { MemoryStorage } from './memory'
import { seedLedger } from '../packages/mocks/src/fixtures'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { domainDispatch as dispatch } from './domain'
import type { MallOrder, MallQuote } from '@weact/api'

test('v2 同源升级保留历史订单、授权、门店库存，不从旧页面重复复制或套用新品政策', () => {
  const storage = new MemoryStorage()
  const db = seedLedger()
  const sample = db.catalog[0]
  sample.name = '上版改款'
  sample.byStore.jinhua[1].stock = 27
  sample.branchActive.hangzhou = false
  db.orders[1].remark = '上版订单备注'
  const legacy = JSON.stringify(db, (key, value) =>
    [
      'kind',
      'content',
      'categoryId',
      'images',
      'delivery',
      'postage',
      'commission',
      'rewardPoints',
      'exchangeRules',
      'exchangeEnabled',
      'sold',
      'sortOrder',
    ].includes(key)
      ? undefined
      : value,
  )
  storage.setItem('weact:demo:stock:v2', legacy)
  storage.setItem('weact:demo:stock:v1', '{}')
  const { snapshot, persist } = sharedLedger(storage)
  const migrated = snapshot()
  assert.equal(migrated.orders[1].remark, '上版订单备注')
  assert.equal(migrated.catalog[0].branchActive.hangzhou, false)
  assert.equal(migrated.catalog[0].byStore.jinhua[1].stock, 27)
  assert.equal(migrated.catalog[0].commission, undefined)
  migrated.catalog[0].name = '本次改款'
  persist(migrated)
  assert.equal(snapshot().catalog[0].name, '本次改款')
  assert.equal(storage.getItem('weact:demo:stock:v2'), legacy)
})

test('支付仅增加成交门店销量，不重复扣货。写盘失败不会部分占用库存，重试仅成一单', async () => {
  class LimitedStorage extends MemoryStorage {
    full = false
    override setItem(key: string, value: string) {
      if (this.full) throw new Error('QuotaExceededError')
      super.setItem(key, value)
    }
  }
  const storage = new LimitedStorage()
  const { snapshot } = sharedLedger(storage)
  const productId = 'SC-26103',
    skuId = productId + '-OT-M'
  const get = (store: string) => {
    const sku = snapshot()
      .catalog.find((p) => p.id === productId)!
      .byStore[store].find((s) => s.id === skuId)!
    return [sku.stock, sku.sold!]
  }
  const initial = get('jinhua')
  const other = get('hangzhou')
  const post = (path: string, body: unknown) =>
    dispatch(
      'wemall',
      { method: 'POST', path, body: JSON.stringify(body), authorization: 'Bearer wemall-demo' },
      storage,
    )
  const req = {
    storeId: 'jinhua',
    guideId: 'jinhua-1',
    items: [{ productId, skuId, quantity: 1 }],
    deliveryMethod: 'express',
  }
  const quote = (await post('/quote', req)).data as MallQuote
  const data = {
    ...req,
    payment: quote.payable,
    requestId: 'test-order-0001',
    receiver: '演示',
    phone: '13900000000',
    address: '示例路一号',
  }
  storage.full = true
  assert.equal((await post('/orders', data)).status, 400)
  assert.deepEqual(get('jinhua'), initial)
  storage.full = false
  const result = await Promise.all([post('/orders', data), post('/orders', data)])
  assert.deepEqual(result[0], result[1])
  const order = result[0].data as MallOrder
  assert.equal(order.status, 'unpaid')
  assert.deepEqual(get('jinhua'), [initial[0] - 1, initial[1]])
  assert.equal((await post('/orders/' + order.id + '/mock-pay', { version: 1 })).status, 200)
  assert.deepEqual(get('jinhua'), [initial[0] - 1, initial[1] + 1])
  assert.deepEqual(get('hangzhou'), other)
  assert.equal(snapshot().mallSubmissions?.length, 1)
})

test('v5 升级延续旧会员、导购与交易，既不补写示例评价，也不回写旧账本', () => {
  const storage = new MemoryStorage()
  const db = seedLedger()
  delete db.reviews
  delete db.redemptions
  for (const order of db.orders) delete order.reviewed
  db.orders[0].remark = 'v05 已确认快递'
  db.catalog[0].byStore.online[1].stock = 4
  const original = JSON.stringify(db)
  storage.setItem('weact:demo:stock:v5', original)
  const { snapshot, persist } = sharedLedger(storage)
  const next = snapshot()
  assert.deepEqual(next.reviews ?? [], [])
  assert.deepEqual(next.redemptions ?? [], [])
  assert.ok(!next.orders.some((order) => order.reviewed))
  assert.equal(next.orders[0].remark, 'v05 已确认快递')
  assert.equal(next.catalog[0].byStore.online[1].stock, 4)
  for (const key of ['members', 'guides', 'coupons'] as const)
    assert.deepEqual(next[key], JSON.parse(original)[key])
  next.orders[0].remark = 'v06 已确认收件'
  persist(next)
  assert.equal(snapshot().orders[0].remark, 'v06 已确认收件')
  assert.equal(storage.getItem('weact:demo:stock:v5'), original)
})
