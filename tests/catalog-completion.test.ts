import test from 'node:test'
import assert from 'node:assert/strict'
import { createClient } from '@weact/api'
import { dispatch } from '../packages/mocks/src'
import { createMockApi } from '../packages/mocks/src/engine'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { directory } from '../packages/mocks/src/directory'
import { lowStock, matchesInventory } from '../apps/subbranch/src/pages/inventory'
import { MemoryStorage } from './memory'
async function setup() {
  const storage = new MemoryStorage()
  let token = ''
  const actor = createMockApi('admin', () => token, storage)
  token = (await actor.login('suchuan.ops', 'weact123')).token
  const recorded: Parameters<typeof dispatch>[1][] = []
  const client = createClient('admin', {
    token: () => token,
    expired: () => {},
    adapter: async (config) => {
      const req = {
        path: config.url!,
        method: config.method!.toUpperCase(),
        csrf: config.headers.get('X-CSRF-Token')?.toString(),
        contentType: config.headers.get('Content-Type')?.toString(),
        authorization: config.headers.Authorization?.toString(),
        body: config.data,
      }
      recorded.push(req)
      const res = await dispatch('admin', req, storage)
      if (res.status >= 400)
        throw Object.assign(new Error(JSON.stringify(res.data)), { status: res.status })
      return { ...res, headers: {}, statusText: '', config }
    },
  })
  return { storage, actor, token, recorded, client, ...sharedLedger(storage) }
}

test('上级与商品类型分开，拒绝跨类型、三级、无效图标；唯一子类移回上级及重新归类均需确认款数', async () => {
  const { actor, snapshot } = await setup()
  const list = await actor.categories()
  const root = list.find((c) => c.id === 'nav-bottoms')!
  const entry = list.find((c) => c.id === 'jeans')!
  const other = list.find((c) => c.id === 'trousers')!
  const base = {
    name: other.name,
    description: '',
    sortOrder: 1,
    kind: other.kind,
    version: other.version,
  }
  await assert.rejects(actor.deleteCategory(root.id, { version: 1 }), { status: 409 })
  for (const parentId of ['nav-living', 'coat', 'missing'])
    await assert.rejects(actor.updateCategory(other.id, { ...base, parentId }), { status: 400 })
  await assert.rejects(
    actor.updateCategory(other.id, { ...base, icon: 'data:image/png;base64,broken' }),
    { status: 400 },
  )
  await actor.updateCategory(other.id, { ...base, parentId: 'nav-clothing' })
  const before = snapshot()
  const matched = before.catalog.filter((p) => p.categoryId === entry.id)
  assert.ok(matched.length > 0)
  await assert.rejects(actor.deleteCategory(entry.id, { version: 1 }), { status: 409 })
  await actor.deleteCategory(entry.id, { version: 1, moveProducts: matched.length })
  const row = () => snapshot().catalog.find((p) => p.id === matched[0].id)!
  assert.equal(row().categoryId, root.id)
  const draft = { kind: entry.kind, name: '丹宁', description: '', sortOrder: 1, parentId: root.id }
  await assert.rejects(actor.createCategory(draft), { status: 409 })
  const next = await actor.createCategory({ ...draft, moveProducts: matched.length })
  assert.equal(row().categoryId, next.id)
  assert.deepEqual(row().byStore, matched[0].byStore)
  assert.deepEqual(snapshot().orders, before.orders)
})
test('按商品取两级库存。表单提交门店全集保留撤权前库存与 SKU，恢复资格不会二次加货', async () => {
  const { client, actor, recorded, storage } = await setup()
  const pid = 'SC-26103'
  const before = await client.distribution.read(pid)
  assert.equal(recorded[0].path, '/Admin/SubbranchProduct/distributeProduct?pid=SC-26103')
  assert.deepEqual(Object.keys(before).sort(), ['branch_sku', 'branches', 'head_sku'])
  const shops = before.branches.filter((b) => b.distribution_enabled).map((b) => b.subbranch_id)
  assert.ok(shops.includes('jinhua'))
  const sku = before.branch_sku.find((s) => s.subbranch_id === 'jinhua')!
  assert.ok(sku.available > 0)
  assert.ok(before.head_sku.some((s) => s.sizecolor_id === sku.sizecolor_id))
  await client.distribution.save([pid], [])
  assert.deepEqual(
    recorded.slice(1).map((p) => [p.method, p.path]),
    [
      ['GET', '/auth/status'],
      ['POST', '/Admin/SubbranchProductRequest/handleDistributor'],
    ],
  )
  assert.equal(recorded[2].csrf, 'mock-csrf-admin')
  assert.match(recorded[2].contentType!, /^application\/x-www-form-urlencoded/)
  assert.equal(recorded[2].body, 'pid=SC-26103&sidlist=')
  assert.deepEqual((await client.distribution.read(pid)).branch_sku, before.branch_sku)
  let branchToken = ''
  const branch = createMockApi('subbranch', () => branchToken, storage)
  branchToken = (await branch.login('jinhua.chen', 'weact123')).token
  assert.ok(!(await branch.products()).some((p) => p.id === pid))
  await assert.rejects(branch.setActive(pid, true), { status: 403 })
  await assert.rejects(
    actor.move({
      productId: pid,
      targetId: 'jinhua',
      lines: [{ skuId: sku.sizecolor_id, quantity: 1 }],
      note: '',
    }),
    { status: 403 },
  )
  await client.distribution.save([pid], shops)
  assert.deepEqual((await client.distribution.read(pid)).branch_sku, before.branch_sku)
  assert.equal(
    (await branch.products()).find((p) => p.id === pid)?.skus.find((s) => s.id === sku.sizecolor_id)
      ?.stock,
    sku.available,
  )
})
test('批量授权表单、停业重授、失效 CSRF、账号越权和整批回滚', async () => {
  const { client, actor, recorded, storage, token, snapshot, persist } = await setup()
  const ids = ['SC-26103', 'SC-26086']
  await client.distribution.save(ids, ['hangzhou'])
  assert.equal(recorded[1].path, '/Admin/SubbranchProductRequest/batchAllocateProduct')
  assert.equal(recorded[1].body, 'pidlist=SC-26103%2CSC-26086&sidlist=hangzhou')
  const db = snapshot()
  db.shopDirectory = directory(db)
  db.shopDirectory.find((s) => s.subbranch_id === 'jinhua')!.closed_status = 1
  persist(db)
  await assert.rejects(client.distribution.save(ids, ['jinhua']), { status: 409 })
  await assert.rejects(client.distribution.save(ids, ['wrong']), { status: 400 })
  const readToken = (await actor.login('suchuan.read', 'weact123')).token
  for (const patch of [
    { csrf: '' },
    { authorization: 'Bearer ' + readToken },
    { contentType: 'application/json' },
  ]) {
    const res = await dispatch(
      'admin',
      { ...recorded[1], authorization: 'Bearer ' + token, ...patch },
      storage,
    )
    assert.equal(res.status, 'contentType' in patch ? 415 : 403)
  }
  assert.deepEqual(snapshot().catalog, db.catalog)
})
test('按仓保留实际手动入库历史，数量不会带入新授权的分店仓位', async () => {
  const { actor, client } = await setup()
  const product = await actor.createProduct({
    name: '试穿样衣',
    code: 'WK-90',
    price: 99,
    description: '',
    category: '大衣',
    image: '',
    active: true,
    skus: [{ color: '白', size: 'L', stock: 5 }],
  })
  for (const [i, q] of [2, 3].entries())
    await actor.receiveStock(product.id, {
      storeId: 'cloud',
      skuId: product.skus[0].id,
      quantity: q,
      expectedStock: i ? 7 : 5,
      reason: '补货',
    })
  await client.distribution.save([product.id], ['jinhua'])
  const sku = async (store: string) =>
    (await actor.erpProducts(store)).find((p) => p.id === product.id)!.skus[0]
  assert.equal((await sku('cloud')).stock, 10)
  assert.deepEqual(
    (await sku('cloud')).receipts?.map((r) => r.quantity),
    [3, 2],
  )
  assert.equal((await sku('jinhua')).stock, 0)
  assert.equal((await sku('jinhua')).receipts, undefined)
})
test('编辑器按 Java getAllCategory 的 2 / 5 及上级读取顶层数组，closed 节点再请求下级', async () => {
  const { client, recorded } = await setup()
  const roots = await client.distribution.categories('apparel')
  assert.equal(recorded[0].path, '/Admin/ProductManageRequest/getAllCategory?id=-1&type=2')
  assert.deepEqual(roots[0], { id: 'nav-clothing', text: '成衣系列', state: 'closed' })
  const rows = await client.distribution.categories('apparel', roots[0].id)
  assert.ok(rows.some((r) => r.id === 'coat' && r.state === 'open'))
  assert.deepEqual(await client.distribution.categories('general', roots[0].id), [])
  assert.equal(recorded[2].path, '/Admin/ProductManageRequest/getAllCategory?id=nav-clothing&type=5')
})
test('新授权复制总店当前预警值，之后总店调值不覆盖现有门店。库存和工作台使用同一门槛', async () => {
  const { actor, client, storage } = await setup()
  const code = 'BR-CHECK'
  const item = await actor.createProduct({
    name: '示例服装',
    code,
    price: 99,
    description: '',
    category: '大衣',
    image: '',
    active: true,
    skus: [{ color: '红', size: 'M', stock: 60, barcode: '001426710' }],
  })
  const threshold = (value: number) =>
    actor.batchProducts({ ids: [item.id], type: 'warning', threshold: value })
  await threshold(13)
  await client.distribution.save([item.id], ['jinhua'])
  await threshold(2)
  await client.distribution.save([item.id], ['jinhua', 'hangzhou'])
  let token = ''
  const branch = createMockApi('subbranch', () => token, storage)
  token = (await branch.login('jinhua.chen', 'weact123')).token
  const move = await actor.move({
    productId: item.id,
    targetId: 'jinhua',
    note: '',
    lines: [{ skuId: item.skus[0].id, quantity: 12 }],
  })
  await branch.receive(move.id)
  const products = await branch.products()
  const p = products.find((row) => row.id === item.id)!
  assert.equal(p.warningThreshold, 13)
  assert.equal(
    (await actor.erpProducts('hangzhou')).find((row) => row.id === item.id)!.warningThreshold,
    2,
  )
  assert.ok(lowStock(p))
  assert.ok(!lowStock({ ...p, warningThreshold: 0 }))
  assert.ok(matchesInventory(p, '0014267'))
  assert.ok(matchesInventory(p, p.skus[0].id))
  assert.equal(
    (await branch.dashboard()).todos.find((t) => t.path === '/products?low=1')!.count,
    products.filter(lowStock).length,
  )
})
test('规格数量及颜色、尺码和条码边界与 Java ProductStockService 一致', async () => {
  const { actor } = await setup()
  const sku = { color: '红'.repeat(50), size: 'M'.repeat(50), barcode: '1'.repeat(50), stock: 0 }
  const draft = {
    name: '试样',
    code: 'SIZE-001',
    category: '大衣',
    description: '',
    price: 10,
    image: '',
    active: false,
    skus: [sku],
  }
  for (const key of ['color', 'size', 'barcode'] as const) {
    await assert.rejects(actor.createProduct({ ...draft, skus: [{ ...sku, [key]: sku[key] + 'X' }] }), {
      status: 400,
    })
  }
  await assert.rejects(
    actor.createProduct({
      ...draft,
      skus: Array.from({ length: 501 }, (_, i) => ({ ...sku, size: String(i) })),
    }),
    /最多添加 500/,
  )
  assert.equal((await actor.createProduct(draft)).skus[0].barcode, sku.barcode)
})
