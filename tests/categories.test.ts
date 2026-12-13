import assert from 'node:assert/strict'
import test from 'node:test'
import { visibleCategories, type CategoryDraft, type MallProduct } from '@weact/api'
import { createMockApi } from '../packages/mocks/src/engine'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { dispatch } from '../packages/mocks/src'
import { MemoryStorage } from './memory'

async function connect(storage: Storage, name = 'suchuan.ops') {
  let token = ''
  const api = createMockApi(name.startsWith('suchuan') ? 'admin' : 'subbranch', () => token, storage)
  token = (await api.login(name, 'weact123')).token
  return api
}
const data: CategoryDraft = { kind: 'apparel', name: '冬装', description: '冬装外套', sortOrder: 5 }
const item = {
  name: '新品',
  code: 'T1',
  category: '冬装',
  image: '',
  description: '',
  price: 20,
  active: true,
  skus: [{ color: '白', size: 'M', stock: 1 }],
}
test('只允许总店按权限管理分类，旧商品接口不能插入自定义分类、跨类型或占用系统名', async () => {
  const storage = new MemoryStorage()
  const admin = await connect(storage)
  const plus = await connect(storage, 'suchuan.plus')
  const branch = await connect(storage, 'jinhua.chen')
  await assert.rejects(branch.categories(), { status: 403 })
  for (const user of [plus, branch]) {
    await assert.rejects(user.createCategory(data), { status: 403 })
    await assert.rejects(user.updateCategory('coat', { ...data, version: 1 }), { status: 403 })
    await assert.rejects(user.deleteCategory('coat', { version: 1 }), { status: 403 })
  }
  for (const category of ['全部', '未分类', '家居用品', '冬装']) {
    await assert.rejects(plus.createProduct({ ...item, category }), { status: 400 })
  }
  const category = await admin.createCategory(data)
  assert.deepEqual((await plus.categories())[0], category)
  const product = await plus.createProduct(item)
  assert.equal(product.categoryId, category.id)
  await admin.batchProducts({ type: 'recycle', ids: [product.id] })
  assert.equal((await admin.categories())[0].recycled, 1)
  await assert.rejects(admin.deleteCategory(category.id, { version: 1 }), { status: 409 })
  await admin.updateCategory(category.id, { ...data, name: '外穿冬装', version: 1 })
  assert.equal((await admin.recycledProducts()).find((p) => p.id === product.id)?.category, '外穿冬装')
})
test('同一分类的改名、删除与旧版本冲突，保留名称、同名、跨类型、排序异常均拒绝', async () => {
  const admin = await connect(new MemoryStorage())
  for (const patch of [
    { kind: 'brand' },
    { sortOrder: 1.5 },
    { sortOrder: -1 },
    { sortOrder: 1000000 },
    { name: '  ' },
    { name: '未分类' },
    { name: '服装' },
    { name: 'a'.repeat(33) },
    { description: 'A'.repeat(251) },
    { id: 'coat' },
  ]) {
    await assert.rejects(admin.createCategory({ ...data, ...patch } as CategoryDraft), { status: 400 })
  }
  const c = await admin.createCategory({ ...data, name: 'ABC' })
  await assert.rejects(admin.createCategory({ ...data, name: ' Ａbc ', kind: 'general' }), {
    status: 409,
  })
  await assert.rejects(admin.updateCategory(c.id, { ...data, kind: 'general', version: 1 }), {
    status: 409,
  })
  await assert.rejects(admin.deleteCategory('apparel', { version: 1 }), { status: 404 })
  const updated = await admin.updateCategory(c.id, { ...data, version: 1 })
  await assert.rejects(admin.updateCategory(c.id, { ...data, version: 1 }), { status: 409 })
  await assert.rejects(admin.deleteCategory(c.id, { version: 1 }), { status: 409 })
  await admin.deleteCategory(c.id, { version: updated.version })
  await assert.rejects(admin.deleteCategory(c.id, { version: updated.version }), { status: 404 })
  await assert.rejects(admin.createProduct(item), { status: 400 })
})
test('改分类同步现货、门店与线上货架，不改订单、库存或商品默认排序', async () => {
  const storage = new MemoryStorage()
  const admin = await connect(storage)
  const branch = await connect(storage, 'jinhua.chen')
  const { snapshot, persist } = sharedLedger(storage)
  const db = snapshot()
  const before = db.catalog.find((p) => p.id === 'SC-26103')!
  delete before.categoryId
  delete db.categories
  persist(db)
  const coat = (await admin.categories()).find((c) => c.id === 'coat')!
  assert.ok(coat.references > 0)
  await assert.rejects(admin.deleteCategory('coat', { version: 1 }), { status: 409 })
  const saved = await admin.updateCategory('coat', { ...data, sortOrder: 999, version: 1 })
  assert.equal(saved.references, coat.references)
  const current = snapshot()
  assert.deepEqual(current.orders, db.orders)
  assert.deepEqual(current.catalog.find((p) => p.id === before.id)?.byStore, before.byStore)
  assert.equal((await branch.products()).find((p) => p.id === before.id)?.category, '冬装')
  for (const shop of ['online', 'jinhua']) {
    const response = await dispatch(
      'wemall',
      { method: 'GET', path: '/stores/' + shop + '/products', authorization: 'Bearer wemall-demo' },
      storage,
    )
    const products = response.data as MallProduct[]
    const ids = products.map((p) => p.id)
    assert.equal(visibleCategories(products).at(-1), '冬装')
    assert.deepEqual(
      products.map((p) => p.id),
      ids,
    )
    assert.ok(!products.some((p) => p.category === '大衣'))
  }
})

test('相同排序值统一按名称，新增商品不会改变分类导航顺序', async () => {
  const admin = await connect(new MemoryStorage())
  await admin.updateCategory('knit', { ...data, name: '针织衫', sortOrder: 20, version: 1 })
  await admin.createProduct({ ...item, category: '针织衫' })
  const names = (await admin.categories()).filter((c) => c.references > c.recycled).map((c) => c.name)
  assert.deepEqual(visibleCategories(await admin.products()), names)
})
