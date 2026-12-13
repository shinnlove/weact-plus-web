import assert from 'node:assert/strict'
import test from 'node:test'
import type { DeliveryAddress, ExchangeSettings, MallOrder, MallQuote } from '@weact/api'
import { domainDispatch as dispatch } from './domain'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { createMockApi } from '../packages/mocks/src/engine'
import { MemoryStorage } from './memory'

const draft = {
  receiver: '小禾',
  phone: '13800009999',
  province: '上海市',
  city: '上海市',
  district: '静安区',
  detail: '示例路 1 号',
  isDefault: false,
}
function setup() {
  const storage = new MemoryStorage()
  const send = (method: string, path: string, body?: unknown, token = 'wemall-demo') =>
    dispatch(
      'wemall',
      { method, path, body: JSON.stringify(body), authorization: 'Bearer ' + token },
      storage,
    )
  return { storage, send, ...sharedLedger(storage) }
}
test('地址按会话归属，默认地址始终唯一，切换和删除时旧版本无法覆盖', async () => {
  const { send, snapshot, persist } = setup()
  const db = snapshot()
  db.addresses = { other: [{ ...draft, id: 'not-mine', version: 1, isDefault: true }] }
  persist(db)
  assert.deepEqual((await send('GET', '/addresses')).data, [])
  assert.equal((await send('GET', '/addresses', undefined, 'merchant')).status, 401)
  assert.equal((await send('PUT', '/addresses/not-mine', { ...draft, version: 1 })).status, 404)
  assert.equal((await send('POST', '/addresses/not-mine/delete', { version: 1 })).status, 404)
  const [first] = (await send('POST', '/addresses', draft)).data as DeliveryAddress[]
  assert.equal(first.isDefault, true)
  const [second, original] = (
    await send('POST', '/addresses', { ...draft, detail: '示例路 2 号', isDefault: true })
  ).data as DeliveryAddress[]
  assert.equal(original.isDefault, false)
  assert.equal(original.version, 2)
  assert.equal(second.isDefault, true)
  assert.equal((await send('PUT', '/addresses/' + first.id, { ...draft, version: 1 })).status, 409)
  const [last] = (await send('POST', '/addresses/' + second.id + '/delete', { version: 1 }))
    .data as DeliveryAddress[]
  assert.equal(last.id, first.id)
  assert.equal(last.version, 3)
  assert.equal(last.isDefault, true)
  assert.equal((await send('POST', '/addresses/' + last.id + '/delete', { version: 2 })).status, 409)
  assert.deepEqual((await send('POST', '/addresses/' + last.id + '/delete', { version: 3 })).data, [])
  assert.deepEqual(snapshot().addresses!.other, db.addresses.other)
})
test('地址上限、手机号、必填项、总长度、额外字段都在 Mock 服务校验', async () => {
  const { send } = setup()
  for (const changes of [
    { phone: '111' },
    { phone: 123 },
    { province: ' ' },
    { customerId: 'other' },
    { id: 'fake' },
    { version: 1 },
    { isDefault: 'false' },
    { city: 'a'.repeat(30), province: 'b'.repeat(30), detail: 'c'.repeat(120) },
  ]) {
    assert.equal((await send('POST', '/addresses', { ...draft, ...changes })).status, 400)
  }
  for (let i = 0; i < 10; i++)
    assert.equal((await send('POST', '/addresses', { ...draft, detail: '示例路' + i })).status, 200)
  assert.equal((await send('POST', '/addresses', draft)).status, 409)
  assert.equal(((await send('GET', '/addresses')).data as DeliveryAddress[]).length, 10)
})
test('收货地址修改与删除不改变已下单的收货快照', async () => {
  const { send } = setup()
  const [row] = (await send('POST', '/addresses', draft)).data as DeliveryAddress[]
  const selection = {
    storeId: 'jinhua',
    guideId: '',
    deliveryMethod: 'express',
    items: [{ skuId: 'SC-26103-OT-M', productId: 'SC-26103', quantity: 1 }],
  }
  const { payable } = (await send('POST', '/quote', selection)).data as MallQuote
  const address = '上海市静安区示例路 1 号'
  const { id } = (
    await send('POST', '/orders', {
      ...selection,
      payment: payable,
      requestId: 'delivery-case-1',
      receiver: row.receiver,
      phone: row.phone,
      address,
    })
  ).data as MallOrder
  assert.equal(
    (await send('PUT', '/addresses/' + row.id, { ...draft, version: 1, detail: '示例路 88 号' })).status,
    200,
  )
  assert.equal((await send('POST', '/addresses/' + row.id + '/delete', { version: 2 })).status, 200)
  assert.equal(((await send('GET', '/orders/' + id)).data as MallOrder).address, address)
})
test('积分商品只更新三级换购规则，拒绝旧值和越权提交，保留已变更的售价、库存和返分', async () => {
  const { storage, snapshot, persist } = setup()
  let token = ''
  const api = createMockApi('admin', () => token, storage)
  token = (await api.login('suchuan.ops', 'weact123')).token
  const id = 'SC-26103'
  const db = snapshot()
  const product = db.catalog.find((p) => p.id === id)!
  const previous: ExchangeSettings = { exchangeEnabled: true, exchangeRules: product.exchangeRules! }
  const changes = {
    previous,
    exchangeEnabled: true,
    exchangeRules: previous.exchangeRules.map((r) => ({ ...r, points: r.points + 10 })),
  }
  product.price = 1333
  product.byStore.cloud[0].stock = 111
  persist(db)
  await assert.rejects(api.setExchangeRules(id, { ...changes, exchangeEnabled: false }), { status: 400 })
  await assert.rejects(api.setExchangeRules(id, { ...changes, ...{ rewardPoints: 0 } }), { status: 400 })
  const saved = await api.setExchangeRules(id, changes)
  assert.equal(saved.price, 1333)
  assert.equal(saved.skus[0].stock, 111)
  assert.equal(saved.rewardPoints, 20)
  assert.equal(saved.exchangeRules![1].points, 810)
  await assert.rejects(api.setExchangeRules(id, changes), { status: 409 })
  const disabled = {
    ...saved,
    exchangeEnabled: false,
    exchangeRules: previous.exchangeRules.map((r) => ({ ...r, enabled: false, points: 0 })),
  }
  await assert.rejects(api.updateProduct(id, { ...disabled, previousExchange: previous }), {
    status: 409,
  })
  const previousExchange = { exchangeEnabled: true, exchangeRules: changes.exchangeRules }
  token = (await api.login('suchuan.pro200', 'weact123')).token
  await assert.rejects(api.setExchangeRules(id, changes), { status: 403 })
  await assert.rejects(api.updateProduct(id, { ...disabled, previousExchange }), { status: 403 })
  await assert.rejects(api.createProduct({ ...saved, code: 'DENIED-X' }), { status: 403 })
  token = (await api.login('suchuan.ops', 'weact123')).token
  assert.equal((await api.updateProduct(id, { ...disabled, previousExchange })).exchangeEnabled, false)
  const branch = createMockApi('subbranch', () => token, storage)
  token = (await branch.login('jinhua.chen', 'weact123')).token
  await assert.rejects(branch.setExchangeRules(id, changes), { status: 403 })
})
