import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import Ajv, { type SchemaObject, type ValidateFunction } from 'ajv'
import formats from 'ajv-formats'
import { parse } from 'yaml'
import type { AxiosAdapter } from 'axios'
import { createClient, createMallClient, type ProductInput, type Scope } from '@weact/api'
import { dispatch, type MockScope } from '../packages/mocks/src'
import { MemoryStorage } from './memory'

type JsonBody = {
  schema: SchemaObject & { $ref?: string; example?: unknown }
  example?: unknown
  examples?: Record<string, { value?: unknown; $ref?: string }>
}
type Body = { content?: { 'application/json'?: JsonBody }; $ref?: string }
type Operation = { operationId: string; requestBody?: Body; responses: Record<string, Body> }
type PathItem = Record<string, Operation>
const spec = parse(readFileSync(new URL('../contracts/openapi.yaml', import.meta.url), 'utf8'))
const paths: Record<string, PathItem> = spec.paths
const ajv = formats(new Ajv({ strict: false, multipleOfPrecision: 8 })).addFormat('password', true)
const validators = new Map<SchemaObject, ValidateFunction>()

function resolve<T extends { $ref?: string }>(item: T): T {
  if (!item.$ref) return item
  assert.ok(item.$ref.startsWith('#/'), '契约只使用本地引用')
  const target = item.$ref
    .slice(2)
    .split('/')
    .reduce((value, key) => value[key], spec)
  assert.ok(target, '未找到 ' + item.$ref)
  return target
}

function checkBody(body: Body | undefined, data: unknown, label: string) {
  const schema = body && resolve(body).content?.['application/json']?.schema
  if (!schema) return assert.equal(data, undefined, label + ' 不应有 JSON 正文')
  let validate = validators.get(schema)
  if (!validate) {
    // 将内部 $ref 绑定到文档本身，保留 OpenAPI 的 nullable、oneOf 和 allOf。
    validate = ajv.compile({ components: spec.components, allOf: [schema] })
    validators.set(schema, validate)
  }
  assert.ok(validate(data), label + ' ' + ajv.errorsText(validate.errors))
}

test('Prism 使用的请求示例与各状态码响应示例均符合 OpenAPI', () => {
  function checkExamples(body: Body, label: string) {
    const media = resolve(body).content?.['application/json']
    if (!media) return
    if (media.examples) {
      for (const [name, example] of Object.entries(media.examples)) {
        checkBody(body, resolve(example).value, label + ' ' + name)
      }
      return
    }
    const example = media.example ?? resolve(media.schema).example
    assert.notEqual(example, undefined, label + ' 缺少示例')
    checkBody(body, example, label)
  }
  for (const item of Object.values(paths)) {
    for (const op of Object.values(item)) {
      if (!op.operationId) continue
      if (op.requestBody) checkExamples(op.requestBody, op.operationId + ' 请求')
      for (const [status, body] of Object.entries(op.responses)) {
        checkExamples(body, op.operationId + ' ' + status)
      }
    }
  }
})

test('Axios 序列化、Mock HTTP 路由与 OpenAPI 的每个操作逐一对照', async () => {
  const storage = new MemoryStorage()
  const seen = new Set<string>()
  // 顾客与商户有同名路径。先区分调用入口，避免把 /wemall/orders 当成 /{scope}/orders。
  function adapter(scope: MockScope): AxiosAdapter {
    return async (config) => {
      const url = config.baseURL! + config.url!
      const method = config.method!
      const path = Object.keys(paths).find(
        (template) =>
          template.startsWith('/api/wemall/') === (scope === 'wemall') &&
          paths[template][method] &&
          new RegExp('^' + template.replace(/\{\w+\}/g, '[^/]+') + '$').test(url),
      )
      assert.ok(path, method + ' ' + url + ' 未声明')
      const op = paths[path][method]
      const body = config.data as string | undefined
      checkBody(op.requestBody, body && JSON.parse(body), op.operationId + ' 请求')
      const packet = await dispatch(
        scope,
        { method, path: config.url!, authorization: config.headers.Authorization?.toString(), body },
        storage,
      )
      const response = op.responses[packet.status]
      assert.ok(response, op.operationId + ' 未声明响应 ' + packet.status)
      checkBody(response, packet.data, op.operationId + ' 响应')
      assert.ok(packet.status < 300, op.operationId + ' ' + ('HTTP ' + packet.status))
      seen.add(op.operationId)
      return { ...packet, config, headers: {}, statusText: 'OK' }
    }
  }
  async function connect(scope: Scope, username: string) {
    let token = ''
    const api = createClient(scope, {
      token: () => token,
      expired: () => assert.fail('会话过期'),
      adapter: adapter(scope),
    })
    token = (await api.login(username, 'weact123')).token
    await api.me()
    await api.dashboard()
    return api
  }
  const admin = await connect('admin', 'suchuan.ops')
  const branch = await connect('subbranch', 'jinhua.chen')
  const [product] = await admin.products()
  const [sku] = product.skus
  await admin.stores()
  const item = {
    code: '001-A',
    name: '测试上衣',
    price: 398.29,
    category: '上衣',
    description: '',
    image: '',
    active: false,
    skus: [{ color: '白', size: 'M', stock: 1 }],
  }
  // 旧版基础表单和新版商品详情必须都可提交。
  const full: ProductInput = { ...spec.components.schemas.ProductInput.example, code: 'CONTRACT-001' }
  const detailed = await admin.createProduct(full)
  const updated = await admin.updateProduct(detailed.id, {
    ...full,
    skus: full.skus.map((row, i) => ({ ...row, id: detailed.skus[i].id, sortOrder: 3 })),
    removedSkuIds: [],
  })
  assert.equal(updated.skus[0].sortOrder, 3)
  assert.deepEqual(updated.content, full.content)
  assert.deepEqual(updated.exchangeRules, full.exchangeRules)
  const created = await admin.createProduct(item)
  await admin.updateProduct(created.id, { ...item, name: '新名称' })
  await admin.authorize(created.id, ['jinhua'])
  await branch.setActive(created.id, true)
  await admin.receiveStock(created.id, {
    storeId: 'cloud',
    skuId: created.skus[0].id,
    quantity: 2,
    expectedStock: 1,
    reason: '验收',
  })
  await admin.erpProducts('online')
  await admin.batchProducts({ ids: [created.id], type: 'recycle' })
  await admin.recycledProducts()
  await admin.batchProducts({ ids: [created.id], type: 'restore' })
  await admin.importProducts([
    {
      code: '002',
      name: '风衣',
      price: 399.99,
      originalPrice: 680,
      sex: '通用',
      weight: 0.35,
      unit: '件',
      material: '棉',
      barcode: '0003',
      ...item.skus[0],
    },
  ])
  const move = {
    productId: product.id,
    lines: [{ skuId: sku.id, quantity: 1 }],
    targetId: 'jinhua',
    note: '调拨',
  }
  await branch.receive((await admin.move(move)).id)
  await admin.cancel((await admin.move(move)).id)
  await branch.movements()
  const orders = await branch.orders()
  const [a, b] = orders.filter((o) => o.actions.includes('accept'))
  await admin.order(a.id)
  await branch.acceptOrders([{ id: a.id, version: a.version }])
  await admin.actOnOrder(b.id, { type: 'accept', version: b.version })
  // 从顾客下单一直走到商户发货、顾客确认收货。两端查询同一订单，但只有商户看到提成。
  const mall = createMallClient({ token: () => 'wemall-demo', mock: true, adapter: adapter('wemall') })
  const storeId = 'jinhua'
  assert.ok((await mall.stores()).some((s) => s.id === storeId))
  const [guide] = await mall.guides(storeId)
  const listed = (await mall.products(storeId)).find((p) => p.id === 'SC-26103')
  assert.ok(listed)
  const coat = await mall.product(storeId, listed.id)
  const medium = coat.skus.find((row) => row.size === 'M')
  assert.ok(medium)
  const selection = {
    storeId,
    guideId: guide.id,
    deliveryMethod: 'express' as const,
    items: [{ productId: coat.id, skuId: medium.id, quantity: 1 }],
  }
  const quote = await mall.quote(selection)
  const order = await mall.submit({
    ...selection,
    requestId: 'contract-001',
    quoteKey: quote.quoteKey,
    receiver: '许宁',
    phone: '13900000001',
    address: '浙江省金华市婺城区示例路1号',
    buyerNote: '工作日送货',
  })
  assert.equal(order.payable, quote.payable)
  assert.equal((await mall.orders())[0].id, order.id)
  const paid = await mall.mockPay(order.id, order.version)
  const accepted = await branch.actOnOrder(order.id, { type: 'accept', version: paid.version })
  assert.equal(accepted.guideId, guide.id)
  assert.equal(accepted.commission, 64.95)
  const shipped = await branch.actOnOrder(order.id, {
    type: 'ship',
    version: accepted.version,
    carrier: '顺丰速运',
    trackingNo: 'SF2612130001',
  })
  assert.equal((await mall.order(order.id)).status, 'shipped')
  const completed = await mall.receive(order.id, shipped.version)
  assert.equal(completed.status, 'completed')
  assert.equal(completed.rewardPoints, 20)
  await branch.logout()
  await admin.reset()
  await admin.logout()
  const operations = Object.values(paths).flatMap((item) =>
    Object.values(item)
      .map((op) => op.operationId)
      .filter(Boolean),
  )
  const mallIds = Object.keys(mall).map((key) => 'mall' + key[0].toUpperCase() + key.slice(1))
  assert.deepEqual(operations.sort(), [...Object.keys(admin), ...mallIds].sort())
  assert.deepEqual([...seen].sort(), operations)
})

test('对照订单写接口的错误契约，拒绝未登录、只读、越店、非法值与旧版本', async () => {
  const storage = new MemoryStorage()
  const operation = paths['/api/{scope}/orders/{id}/actions'].post
  const request = async (username: string, id: string, body: unknown, status: number) => {
    let authorization
    if (username) {
      const result = await dispatch(
        'subbranch',
        { method: 'POST', path: '/login', body: JSON.stringify({ username, password: 'weact123' }) },
        storage,
      )
      assert.ok(result.data && 'token' in result.data)
      authorization = 'Bearer ' + result.data.token
    }
    const response = await dispatch(
      'subbranch',
      { method: 'POST', path: '/orders/' + id + '/actions', authorization, body: JSON.stringify(body) },
      storage,
    )
    assert.equal(response.status, status)
    assert.ok(operation.responses[status])
    checkBody(operation.responses[status], response.data, '订单错误 ' + status)
  }
  const action = { type: 'accept', version: 1 }
  await request('', 'O-1001', action, 401)
  await request('jinhua.read', 'O-1001', action, 403)
  await request('hangzhou.lin', 'O-1001', action, 404)
  await request('jinhua.chen', 'O-1001', { ...action, version: 0 }, 400)
  await request('jinhua.chen', 'O-1001', { ...action, version: 2 }, 409)
})

test('商城契约拒绝错误身份、额外报价字段、越权订单和过期报价', async () => {
  const storage = new MemoryStorage()
  const selection = spec.components.schemas.MallSelection.example
  const checkout = spec.components.schemas.MallCheckout.example
  const cases = [
    { path: '/stores', method: 'get', status: 401, token: 'admin-demo' },
    { path: '/quote', method: 'post', status: 400, body: { ...selection, payable: 1 } },
    { path: '/orders/{id}', method: 'get', status: 404 },
    { path: '/orders', method: 'post', status: 409, body: { ...checkout, quoteKey: 'outdated' } },
  ]
  for (const sample of cases) {
    const { path, method, status, body } = sample
    const operation = paths['/api/wemall' + path][method]
    const packet = await dispatch(
      'wemall',
      {
        method,
        path: path.replace('{id}', 'O-1001'),
        authorization: 'Bearer ' + (sample.token ?? 'wemall-demo'),
        body: JSON.stringify(body),
      },
      storage,
    )
    assert.equal(packet.status, status, path)
    assert.ok(operation.responses[status])
    checkBody(operation.responses[status], packet.data, operation.operationId + ' ' + status)
  }
})

test('商品字段、顾客选购和订单响应的边界值不能绕过契约', () => {
  const create = paths['/api/{scope}/products'].post.requestBody
  const product = spec.components.schemas.ProductInput.example
  for (const change of [
    { images: [] },
    { images: Array(6).fill(product.image) },
    { categoryId: 'bags' },
    { commission: { type: 'percent', value: 101 } },
    { delivery: 'pickup', postage: 'template' },
    { content: [{ type: 'heading', value: '长'.repeat(81) }] },
    { exchangeRules: [{ level: 1, enabled: true, points: 0 }] },
    { rewardPoints: -1 },
  ])
    assert.throws(() => checkBody(create, { ...product, ...change }, '非法商品'))
  const submit = paths['/api/wemall/orders'].post.requestBody
  const checkout = spec.components.schemas.MallCheckout.example
  checkBody(submit, { ...checkout, guideId: '', deliveryMethod: 'pickup', address: '' }, '自提')
  for (const change of [
    { address: '' },
    { requestId: 'short' },
    { items: [] },
    { payable: 0.01 },
    { items: [{ ...checkout.items[0], quantity: 100 }] },
  ])
    assert.throws(() => checkBody(submit, { ...checkout, ...change }, '非法下单请求'))
  const customerView = paths['/api/wemall/orders/{id}'].get.responses['200']
  const order = spec.components.examples.MallUnpaid.value
  assert.throws(() => checkBody(customerView, { ...order, commission: 1 }, '商家字段'))
  assert.throws(() =>
    checkBody(customerView, { ...order, items: [{ ...order.items[0], commission: 1 }] }, '商品行佣金'),
  )
})
