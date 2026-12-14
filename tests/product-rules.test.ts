import assert from 'node:assert/strict'
import test from 'node:test'
import { productCategories, type MallProduct, type Product, type ProductInput } from '@weact/api'
import { createMockApi } from '../packages/mocks/src/engine'
import { seedLedger } from '../packages/mocks/src/fixtures'
import { productImage } from '../packages/mocks/src/images'
import { saveProduct } from '../packages/mocks/src/inventory'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { handleMall } from '../packages/mocks/src/mall'
import { scoreRequest } from '../packages/mocks/src/score'
import { changeScoreShelf } from '../packages/mocks/src/scoreShelf'
import { MemoryStorage } from './memory'

async function clients() {
  const storage = new MemoryStorage()
  async function session(user: string) {
    let token = ''
    const api = createMockApi(user.startsWith('suchuan.') ? 'admin' : 'subbranch', () => token, storage)
    token = (await api.login(user, 'weact123')).token
    return api
  }
  return { storage, api: await session('suchuan.ops'), branch: await session('jinhua.chen') }
}

function apparel(): ProductInput {
  return {
    code: '0007-T',
    name: '短款棉衣',
    categoryId: 'coat',
    category: '大衣',
    kind: 'apparel',
    sex: '通用',
    unit: '件',
    material: '棉',
    weight: 0.7,
    price: 128.99,
    originalPrice: 168,
    active: true,
    image: productImage(0),
    images: [productImage(0), productImage(2)],
    description: '秋冬常备',
    content: [
      { type: 'heading', value: '洗护' },
      { type: 'text', value: '轻柔清洗' },
      { type: 'image', value: productImage(3) },
    ],
    commission: { type: 'percent', value: 3.25 },
    postage: 'template',
    delivery: 'both',
    rewardPoints: 20,
    exchangeEnabled: true,
    exchangeRules: [
      { level: 3, enabled: true, points: 70 },
      { level: 2, enabled: false, points: 0 },
      { level: 1, enabled: true, points: 100 },
    ],
    skus: [
      { color: '灰', size: 'L', stock: 0, barcode: '00022', sortOrder: 20 },
      { color: '灰', size: 'M', stock: 7, barcode: '00021', sortOrder: 10 },
    ],
  }
}

test('两类商品各自选择末级分类，普通商品固定默认颜色，图集、图文和三级规则随授权可读', async () => {
  const { api, branch } = await clients()
  const basic = apparel()
  const p = await api.createProduct(basic)
  assert.equal(p.skus[0].size, 'M')
  assert.deepEqual(
    p.exchangeRules?.map((r) => r.level),
    [1, 2, 3],
  )
  assert.equal(
    (await branch.products()).some((it) => it.id === p.id),
    false,
  )
  await api.authorize(p.id, ['jinhua'])
  const item = (await branch.products()).find((it) => it.id === p.id)!
  assert.deepEqual(item.content, basic.content)
  assert.deepEqual(item.images, basic.images)
  assert.deepEqual(item.commission, basic.commission)
  assert.equal(item.rewardPoints, 20)
  assert.deepEqual(
    item.skus.map((s) => s.stock),
    [0, 0],
  )
  const general: ProductInput = {
    ...basic,
    code: '0008',
    name: '收纳袋',
    kind: 'general',
    category: '家居用品',
    categoryId: 'home',
    sex: undefined,
    unit: '个',
    postage: 'free',
    delivery: 'pickup',
    commission: { type: 'fixed', value: 12.99 },
    skus: [{ color: '默认', size: '30 cm', stock: 1 }],
  }
  const created = await api.createProduct(general)
  assert.equal(created.kind, 'general')
  assert.equal(created.skus[0].color, '默认')
  assert.equal(created.sex, undefined)
  await assert.rejects(api.updateProduct(created.id, { ...basic, code: '0008' }), { status: 409 })
  await assert.rejects(api.createProduct({ ...general, code: '0009', skus: basic.skus }), {
    status: 400,
  })
  const categories = productCategories.flatMap((t) => t.children)
  for (const p of seedLedger().catalog) assert.ok(categories.some((c) => c.label === p.category))
})

test('新款在各授权门店上架后同步至顾客商城，仅返回各店可售库存且不公开提成', async () => {
  const { api, branch, storage } = await clients()
  const image =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const p = await api.createProduct({ ...apparel(), image, images: [image, productImage(1)] })
  const storeIds = (await api.stores()).map((s) => s.id)
  const read = (id: string) =>
    handleMall(
      sharedLedger(storage).snapshot(),
      'GET',
      '/stores/' + id + '/products/' + p.id,
      undefined,
      'wemall-demo',
    ) as MallProduct
  assert.throws(() => read('jinhua'), { status: 404 })
  await api.authorize(p.id, storeIds)
  const move = await api.move({
    productId: p.id,
    targetId: 'jinhua',
    note: '新款上架',
    lines: [{ skuId: p.skus[0].id, quantity: 3 }],
  })
  await branch.receive(move.id)
  const updated = await api.updateProduct(p.id, {
    ...p,
    name: '秋冬短款棉衣',
    skus: [{ ...p.skus[0], stock: 4 }, p.skus[1]],
  })
  for (const id of storeIds) {
    const item = read(id)
    assert.equal(item.name, updated.name)
    assert.deepEqual(item.images, updated.images)
    assert.deepEqual(item.content, updated.content)
    assert.equal(item.skus[0].stock, id === 'jinhua' ? 3 : 0)
    assert.ok(!('commission' in item) && !('exchangeRules' in item))
  }
})

test('Mock 校验图片、分类、金额、配送和积分，不可信输入不会写入目录', async () => {
  const { api } = await clients()
  const p = apparel()
  const invalid: Partial<ProductInput>[] = [
    { categoryId: 'apparel' },
    { categoryId: 'home', category: '家居用品' },
    { categoryId: undefined },
    { category: '短袖' },
    { sex: undefined },
    { unit: '' },
    { weight: -1 },
    { originalPrice: 1.009 },
    { images: [] },
    { images: Array(6).fill(p.image) },
    { images: [productImage(1)] },
    { content: [{ type: 'image', value: 'data:image/svg+xml,<svg/>' }] },
    { content: [{ type: 'image', value: 'data:image/png;base64,SGVsbG8=' }] },
    { content: [{ type: 'heading', value: '字'.repeat(81) }] },
    { content: [{ type: 'text', value: '字'.repeat(2001) }] },
    { content: Array(21).fill({ type: 'text', value: '正文' }) },
    { delivery: 'pickup' },
    { commission: { type: 'percent', value: 100.01 } },
    { commission: { type: 'fixed', value: 129 } },
    { commission: { type: 'none', value: 1 } },
    { rewardPoints: 1.5 },
    { exchangeRules: [] },
    { exchangeEnabled: false },
    { exchangeRules: [p.exchangeRules![0], p.exchangeRules![0], p.exchangeRules![1]] },
    { exchangeRules: p.exchangeRules!.map((rule) => ({ ...rule, points: 0 })) },
    { skus: [{ ...p.skus[0], sortOrder: -1 }] },
    { skus: [p.skus[0], { ...p.skus[0], size: 'l' }] },
  ]
  for (const patch of invalid)
    await assert.rejects(
      api.createProduct({ ...p, ...patch }),
      { status: 400 },
      Object.keys(patch).join(),
    )
  assert.ok(!(await api.products()).some((it) => it.code === p.code))
})

test('调整条码与排序时同步所有仓位，保持库存、在途和最近入库，新增规格只给云库初始量', async () => {
  const { api, branch } = await clients()
  const p = await api.createProduct(apparel())
  const [m, l] = p.skus
  await api.authorize(p.id, ['jinhua'])
  await api.receiveStock(p.id, {
    storeId: 'online',
    skuId: m.id,
    expectedStock: 0,
    quantity: 4,
    reason: '补货',
  })
  const doc = await api.move({
    productId: p.id,
    targetId: 'jinhua',
    lines: [{ skuId: m.id, quantity: 2 }],
    note: '',
  })
  await assert.rejects(api.updateProduct(p.id, p), { status: 409 })
  const input = {
    ...p,
    skus: [
      { ...m, stock: 5, barcode: '00099', sortOrder: 30 },
      l,
      { color: '灰', size: 'XL', stock: 10, sortOrder: 40 },
    ],
  }
  const edited = await api.updateProduct(p.id, input)
  const online = (await api.erpProducts('online')).find((r) => r.id === p.id)!
  const store = (await branch.products()).find((r) => r.id === p.id)!
  for (const view of [edited, online, store]) {
    assert.deepEqual(
      view.skus.map((s) => s.size),
      ['L', 'M', 'XL'],
    )
    assert.equal(view.skus[1].id, m.id)
    assert.equal(view.skus[1].barcode, '00099')
  }
  assert.deepEqual(
    edited.skus.map((s) => s.stock),
    [0, 5, 10],
  )
  assert.deepEqual(
    online.skus.map((s) => s.stock),
    [0, 4, 0],
  )
  assert.equal(online.skus[1].lastReceipt?.reason, '补货')
  assert.equal(store.skus[1].transit, 2)
  assert.equal(store.skus[2].stock, 0)
  await branch.receive(doc.id)
  assert.equal((await branch.products()).find((r) => r.id === p.id)!.skus[1].stock, 2)
})

test('删除必须显式声明，跨仓核对库存、已售与单据，过期页面无法删掉其他人新加的规格', async () => {
  const { api } = await clients()
  const p = await api.createProduct(apparel())
  await api.authorize(p.id, ['jinhua'])
  const [m, l] = p.skus
  await assert.rejects(api.updateProduct(p.id, { ...p, skus: [m] }), { status: 409 })
  await assert.rejects(api.updateProduct(p.id, { ...p, skus: [l], removedSkuIds: [m.id] }), {
    status: 409,
  })
  await assert.rejects(api.updateProduct(p.id, { ...p, skus: [{ ...m, size: 'S' }, l] }), {
    status: 409,
  })
  const remove = { ...p, skus: [m], removedSkuIds: [l.id] }
  const updated = await api.updateProduct(p.id, remove)
  assert.deepEqual(
    updated.skus.map((s) => s.id),
    [m.id],
  )
  for (const id of ['jinhua', 'online']) {
    const rows = (await api.erpProducts(id)).find((it) => it.id === p.id)!.skus
    assert.deepEqual(
      rows.map((s) => s.id),
      [m.id],
    )
  }
  const newSku = await api.updateProduct(p.id, {
    ...updated,
    skus: [m, { color: l.color, size: l.size, stock: 0 }],
  })
  assert.ok(!newSku.skus.some((s) => s.id === l.id))
  await assert.rejects(api.updateProduct(p.id, remove), { status: 409 })
  await assert.rejects(api.updateProduct(p.id, updated), { status: 409 })
})

test('单个仓位或历史订单、调拨单引用均可阻止删除，失败不影响原始对象', () => {
  const db = seedLedger()
  const item = saveProduct(db, apparel())
  const [m, l] = item.byStore.cloud
  const input = { ...apparel(), skus: [m], removedSkuIds: [l.id] }
  const blocked = () => {
    const before = structuredClone(item)
    assert.throws(() => saveProduct(db, input, item), { status: 409 })
    assert.deepEqual(item, before)
  }
  const line = item.byStore.online.find((s) => s.id === l.id)!
  for (const key of ['stock', 'transit', 'sold'] as const) {
    line[key] = 1
    blocked()
    line[key] = 0
  }
  const order = db.orders[0]
  order.items[0] = { ...order.items[0], productId: item.id, skuId: l.id }
  order.status = 'cancelled'
  blocked()
  order.items = []
  const doc = db.documents[0]
  doc.productId = item.id
  doc.lines[0].skuId = l.id
  blocked()
})

test('旧客户端按原色码匹配，保留图集、返分、条码与规则，禁止遗漏已有规格', async () => {
  const { api } = await clients()
  const p = await api.createProduct(apparel())
  const legacy = (p: Product): ProductInput => ({
    code: p.code,
    name: p.name,
    image: p.image,
    price: p.price,
    category: p.category,
    description: p.description,
    active: p.active,
    skus: p.skus.map(({ color, size, stock }) => ({ color, size, stock })),
  })
  const updated = await api.updateProduct(p.id, { ...legacy(p), name: '棉衣' })
  assert.deepEqual(updated.images, p.images)
  assert.deepEqual(updated.commission, p.commission)
  assert.deepEqual(updated.rewardPoints, p.rewardPoints)
  assert.deepEqual(updated.exchangeRules, p.exchangeRules)
  assert.deepEqual(updated.skus, p.skus)
  await assert.rejects(api.updateProduct(p.id, { ...legacy(p), skus: [legacy(p).skus[0]] }), {
    status: 409,
  })
})

test('新增换购商品或更改规则都不会自行上架，积分商城单独上架后保留该状态', async () => {
  const { api, storage } = await clients()
  const fresh = await api.createProduct({ ...apparel(), active: false })
  assert.equal(fresh.exchangeEnabled, true)
  assert.equal(fresh.score_onshelf, 0)
  const db = sharedLedger(storage).snapshot()
  const product = db.catalog.find((p) => p.id === fresh.id)!
  const detail = () =>
    scoreRequest(db, undefined, 'demo-customer', 'GET', {
      path: '/Home/ProductView/scoreProductShow?product_id=' + fresh.id + '&member_level=1',
    })
  assert.equal(detail()?.errCode, 10004)
  saveProduct(db, { ...fresh, active: true }, product)
  assert.equal(detail()?.errCode, 10004)
  const result = changeScoreShelf(
    db,
    await api.me(),
    'POST',
    '/Admin/ScoreExchangeRequest/onShelf',
    'proid=' + fresh.id,
    'application/x-www-form-urlencoded',
  )
  assert.equal(result.errCode, 0)
  assert.equal(detail()?.errCode, 0)
  saveProduct(db, { ...fresh, active: false }, product)
  assert.equal(product.score_onshelf, 1)
  assert.equal(detail()?.errCode, 0)
})
