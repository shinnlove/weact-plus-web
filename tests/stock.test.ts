import assert from 'node:assert/strict'
import test from 'node:test'
import type { ImportRow, Scope } from '@weact/api'
import { createMockApi } from '../packages/mocks/src/engine'
import { seedLedger } from '../packages/mocks/src/fixtures'
import { MemoryStorage } from './memory'

async function login(storage: Storage, username = 'suchuan.ops', scope: Scope = 'admin') {
  let token = ''
  const api = createMockApi(scope, () => token, storage)
  token = (await api.login(username, 'weact123')).token
  return api
}

const coat = 'SC-26103'
const skuId = coat + '-OT-M'
async function balance(api: ReturnType<typeof createMockApi>, storeId: string) {
  const product = (await api.erpProducts(storeId)).find((p) => p.id === coat)!
  return product.skus.find((s) => s.id === skuId)!
}

test('线上、云库、门店独立入账。旧数量、负数、分店请求均不改变实存', async () => {
  const storage = new MemoryStorage()
  const api = await login(storage)
  const branch = await login(storage, 'jinhua.chen', 'subbranch')
  const data = { storeId: 'online', skuId, quantity: 12, expectedStock: 24, reason: '补货' } as const
  await assert.rejects(branch.receiveStock(coat, data), { status: 403 })
  await assert.rejects(api.receiveStock(coat, { ...data, quantity: -1 }), { status: 400 })
  await api.receiveStock(coat, data)
  await assert.rejects(api.receiveStock(coat, data), { status: 409 })
  assert.equal((await balance(api, 'online')).stock, 36)
  assert.equal((await balance(api, 'online')).lastReceipt?.quantity, 12)
  assert.equal((await balance(api, 'cloud')).stock, 96)
  assert.equal((await balance(api, 'jinhua')).stock, 8)
  await api.receiveStock(coat, { ...data, storeId: 'cloud', expectedStock: 96 })
  await api.authorize(coat, ['jinhua', 'hangzhou', 'shanghai'])
  const newStore = await balance(api, 'shanghai')
  assert.equal(newStore.stock, 0)
  assert.equal(newStore.lastReceipt, undefined)
  assert.equal((await balance(api, 'cloud')).stock, 108)
})

test('批量新增按货号聚合多行，任何一行不合法均回滚，回收站货号仍占用', async () => {
  const api = await login(new MemoryStorage())
  const line: ImportRow = {
    code: '00021',
    name: '长外套',
    sex: '通用',
    material: '羊毛',
    weight: 1.1,
    price: 400,
    originalPrice: 600,
    unit: '件',
    color: '黑',
    size: 'M',
    stock: 9,
    barcode: '000001',
  }
  const count = (await api.products()).length
  await assert.rejects(api.importProducts([line, { ...line, code: coat }]), { status: 409 })
  await assert.rejects(api.importProducts([line, { ...line, size: 'm' }]), { status: 400 })
  await assert.rejects(api.importProducts([line, { ...line, size: 'L', price: 405 }]), { status: 400 })
  await assert.rejects(api.importProducts([line, { ...line, code: '0022', weight: -1 }]), {
    status: 400,
  })
  assert.equal((await api.products()).length, count)
  assert.deepEqual(await api.importProducts([line, { ...line, size: 'L', barcode: '000002' }]), {
    created: 1,
    skuCount: 2,
  })
  const [product] = await api.products()
  assert.equal(product.code, line.code)
  assert.equal(product.active, false)
  assert.equal(product.skus[0].barcode, line.barcode)
  assert.equal((await api.erpProducts('online'))[0].skus[0].stock, 0)
  const assign = (categoryId: string) =>
    api.batchProducts({ type: 'assign', categoryId, ids: [product.id] })
  await assert.rejects(assign('nav-clothing'), { status: 400 })
  await assert.rejects(assign('bags'), { status: 400 })
  assert.equal((await api.erpProducts('cloud'))[0].active, false)
  const [assigned] = await assign('coat')
  assert.equal(assigned.active, true)
  assert.equal(assigned.categoryId, 'coat')
  assert.equal(assigned.skus[0].stock, 9)
  assert.equal((await api.erpProducts('online'))[0].categoryId, 'coat')
  await api.batchProducts({ type: 'recycle', ids: [product.id] })
  await assert.rejects(api.importProducts([line]), { status: 409 })
})

test('预警使用任一 SKU 的边界值。批量回收被订单或在途单阻止时，第一款也不落库', async () => {
  const storage = new MemoryStorage()
  const api = await login(storage)
  const shop = await login(storage, 'jinhua.chen', 'subbranch')
  const alerts = async () =>
    (await api.dashboard()).todos.find((t) => t.path === '/products?low=1')!.count
  const before = await alerts()
  await api.batchProducts({ type: 'warning', ids: [coat], threshold: 96 })
  assert.equal(await alerts(), before + 1)
  await api.batchProducts({ type: 'warning', ids: [coat], threshold: 0 })
  assert.equal(await alerts(), before)
  const id = 'SC-26125'
  const quantity = async () => (await shop.products()).find((p) => p.id === id)?.skus[0].stock
  const original = await quantity()
  for (const blocked of [coat, 'SC-26123']) {
    await assert.rejects(api.batchProducts({ type: 'recycle', ids: [id, blocked] }), { status: 409 })
    assert.equal(await quantity(), original)
  }
  await api.batchProducts({ type: 'recycle', ids: [id] })
  assert.equal(await quantity(), undefined)
  await assert.rejects(api.setActive(id, true), { status: 404 })
  await assert.rejects(shop.batchProducts({ type: 'restore', ids: [id] }), { status: 403 })
  await api.batchProducts({ type: 'restore', ids: [id] })
  assert.equal(await quantity(), original)
  assert.equal((await shop.products()).find((p) => p.id === id)?.active, false)
})

test('初次升级保留上版修改的货号和分拨单，重置后不会再次导入', async () => {
  const storage = new MemoryStorage()
  const { catalog, documents, sequence } = seedLedger()
  catalog[0].code = 'OLD-001'
  const v1 = JSON.stringify({ catalog, documents, sequence }, (key, value) =>
    ['online', 'tags', 'warningThreshold'].includes(key) ? undefined : value,
  )
  storage.setItem('weact:demo:stock:v1', v1)
  const api = await login(storage)
  assert.equal((await api.products())[0].code, 'OLD-001')
  assert.equal((await balance(api, 'online')).stock, 0)
  assert.ok((await api.movements()).length)
  await api.reset()
  assert.equal((await api.products())[0].code, coat)
  assert.equal(storage.getItem('weact:demo:stock:v1'), v1)
})
