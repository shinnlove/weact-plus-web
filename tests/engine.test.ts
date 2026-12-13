import assert from 'node:assert/strict'
import test from 'node:test'
import type { MerchantApi, ProductInput, Scope } from '@weact/api'
import { createMockApi } from '../packages/mocks/src/engine'

class MemoryStorage implements Storage {
  private readonly data = new Map<string, string>()
  get length() {
    return this.data.size
  }
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
  key(index: number) {
    return Array.from(this.data.keys())[index] ?? null
  }
  clear() {
    this.data.clear()
  }
  removeItem(key: string) {
    this.data.delete(key)
  }
}

async function signIn(storage: Storage, scope: Scope, username: string) {
  let token = ''
  const api = createMockApi(scope, () => token, storage)
  token = (await api.login(username, 'weact123')).token
  return api
}

async function setup() {
  const storage = new MemoryStorage()
  return {
    storage,
    admin: await signIn(storage, 'admin', 'suchuan.ops'),
    jinhua: await signIn(storage, 'subbranch', 'jinhua.chen'),
    hangzhou: await signIn(storage, 'subbranch', 'hangzhou.lin'),
  }
}

const coat = 'SC-26103'
const line = (quantity: number, size = 'M') => ({ skuId: coat + '-OT-' + size, quantity })
const request = (targetId: string, quantity: number) => ({
  productId: coat,
  targetId,
  lines: [line(quantity)],
  note: '新款补货',
})

async function quantity(api: MerchantApi, size = 'M') {
  const product = (await api.products()).find((p) => p.id === coat)!
  const row = product.skus.find((s) => s.size === size)!
  return [row.stock, row.transit]
}

test('登录和注销只作用于当前后台，过期和只读账号有独立限制', async () => {
  const { storage, admin, jinhua } = await setup()
  await assert.rejects(admin.login('jinhua.chen', 'weact123'), { status: 401 })
  await assert.rejects(jinhua.login('jinhua.expired', 'weact123'), { status: 403 })
  const other = await admin.login('suchuan.ops', 'weact123')
  await assert.rejects(createMockApi('subbranch', () => other.token, storage).me(), { status: 401 })
  await admin.logout()
  await assert.rejects(admin.me(), { status: 401 })
  assert.equal((await jinhua.me()).storeId, 'jinhua')
  const read = await signIn(storage, 'admin', 'suchuan.read')
  assert.ok((await read.products()).length)
  assert.ok((await read.dashboard()).todos.every((item) => item.path.startsWith('/products')))
  await assert.rejects(read.movements(), { status: 403 })
  await assert.rejects(read.setActive(coat, false), { status: 403 })
  await assert.rejects(read.reset(), { status: 403 })
})

test('分拨扣除云库，多规格一次到账，收货后不能重复处理', async () => {
  const { admin, jinhua, hangzhou } = await setup()
  const doc = await admin.move({ ...request('jinhua', 12), lines: [line(12), line(4, 'S')] })
  assert.deepEqual(await quantity(admin), [84, 0])
  assert.deepEqual(await quantity(jinhua), [8, 12])
  assert.deepEqual(await quantity(jinhua, 'S'), [6, 4])
  await assert.rejects(hangzhou.receive(doc.id), { status: 403 })
  await assert.rejects(jinhua.cancel(doc.id), { status: 403 })
  const outcomes = await Promise.allSettled([jinhua.receive(doc.id), jinhua.receive(doc.id)])
  assert.equal(outcomes.filter((item) => item.status === 'fulfilled').length, 1)
  await assert.rejects(admin.cancel(doc.id), { status: 409 })
  assert.deepEqual(await quantity(jinhua), [20, 0])
  assert.deepEqual(await quantity(jinhua, 'S'), [10, 0])
  assert.deepEqual(await quantity(admin, 'S'), [140, 0])
})

test('同区调拨对无关门店及云库不可见，撤销只回补一次，收货后库存守恒', async () => {
  const { admin, jinhua, hangzhou, storage } = await setup()
  const other = await signIn(storage, 'subbranch', 'shanghai.wu')
  const doc = await jinhua.move(request('hangzhou', 2))
  assert.deepEqual(await quantity(jinhua), [6, 0])
  assert.deepEqual(await quantity(hangzhou), [3, 2])
  for (const api of [admin, other]) assert.ok(!(await api.movements()).some((row) => row.id === doc.id))
  await jinhua.cancel(doc.id)
  await assert.rejects(jinhua.cancel(doc.id), { status: 409 })
  await assert.rejects(hangzhou.receive(doc.id), { status: 409 })
  assert.deepEqual(await quantity(jinhua), [8, 0])
  assert.deepEqual(await quantity(hangzhou), [3, 0])
  const next = await jinhua.move(request('hangzhou', 2))
  await hangzhou.receive(next.id)
  assert.deepEqual(await quantity(jinhua), [6, 0])
  assert.deepEqual(await quantity(hangzhou), [5, 0])
  assert.deepEqual(await quantity(admin), [96, 0])
})

test('跨区、本店、未授权、重复规格及超卖都不写入，整单无部分扣减', async () => {
  const { jinhua, admin, hangzhou } = await setup()
  const before = await jinhua.movements()
  await assert.rejects(jinhua.move(request('shanghai', 1)), { status: 403 })
  await assert.rejects(jinhua.move(request('jinhua', 1)), { status: 400 })
  await assert.rejects(admin.move(request('shanghai', 1)), { status: 403 })
  for (const lines of [[line(1), line(2)], [line(1), line(7, 'S')], [line(-1)], [line(1.5)], []]) {
    await assert.rejects(jinhua.move({ ...request('hangzhou', 1), lines }))
  }
  assert.deepEqual(await jinhua.movements(), before)
  assert.deepEqual(await quantity(jinhua), [8, 0])
  assert.deepEqual(await quantity(hangzhou), [3, 0])
})

test('门店仅可改本店上下架，新增授权从零开始，撤权保护在途和现货', async () => {
  const { admin, jinhua, hangzhou } = await setup()
  const product: ProductInput = {
    code: 'SKU-2026',
    name: '测试外套',
    category: '外套',
    image: '',
    description: '',
    active: true,
    price: 59,
    skus: [{ color: '黑', size: 'S', stock: 10 }],
  }
  await assert.rejects(jinhua.createProduct(product), { status: 403 })
  await assert.rejects(jinhua.updateProduct(coat, product), { status: 403 })
  await assert.rejects(jinhua.authorize(coat, []), { status: 403 })
  const item = await admin.createProduct(product)
  await assert.rejects(jinhua.setActive(item.id, false), { status: 403 })
  await admin.authorize(item.id, ['jinhua', 'hangzhou'])
  const read = async (api: MerchantApi) => (await api.products()).find((p) => p.id === item.id)!
  assert.equal((await read(jinhua)).skus[0].stock, 0)
  assert.equal((await read(admin)).skus[0].stock, 10)
  await jinhua.setActive(item.id, false)
  assert.ok((await read(admin)).active && (await read(hangzhou)).active)
  assert.equal((await read(jinhua)).active, false)
  const move = await admin.move({
    productId: item.id,
    targetId: 'jinhua',
    lines: [{ skuId: item.skus[0].id, quantity: 2 }],
    note: '',
  })
  await assert.rejects(admin.authorize(item.id, []), { status: 409 })
  await jinhua.receive(move.id)
  await assert.rejects(admin.authorize(item.id, []), { status: 409 })
  await assert.rejects(admin.updateProduct(item.id, product), { status: 409 })
  await admin.authorize(item.id, ['jinhua'])
  assert.equal(await read(hangzhou), undefined)
  assert.equal((await read(jinhua)).skus[0].stock, 2)
})
