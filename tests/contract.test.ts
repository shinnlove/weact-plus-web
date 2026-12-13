import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import Ajv, { type AnySchema } from 'ajv'
import formats from 'ajv-formats'
import { parse } from 'yaml'
import { createClient, type Scope } from '@weact/api'
import { dispatch } from '../packages/mocks/src'
import { MemoryStorage } from './memory'

type Body = { content?: { 'application/json'?: { schema: AnySchema } }; $ref?: string }
type Operation = { operationId: string; requestBody?: Body; responses: Record<string, Body> }
type PathItem = Record<string, Operation>
const spec = parse(readFileSync(new URL('../contracts/openapi.yaml', import.meta.url), 'utf8'))
const paths: Record<string, PathItem> = spec.paths
const ajv = formats(new Ajv({ strict: false, multipleOfPrecision: 8 })).addFormat('password', true)
function checkBody(body: Body | undefined, data: unknown, label: string) {
  if (body?.$ref)
    body = body.$ref
      .slice(2)
      .split('/')
      .reduce((value, key) => value[key], spec)
  const schema = body?.content?.['application/json']?.schema
  if (!schema) return assert.equal(data, undefined, label + ' 不应有 JSON 正文')
  // 将内部 $ref 绑定到文档本身，保留 OpenAPI 的 nullable、oneOf 和 allOf。
  const validate = ajv.compile({ components: spec.components, allOf: [schema] })
  assert.ok(validate(data), label + ' ' + ajv.errorsText(validate.errors))
}

test('Axios 序列化、Mock HTTP 路由与 OpenAPI 的每个操作逐一对照', async () => {
  const storage = new MemoryStorage()
  const seen = new Set<string>()
  async function connect(scope: Scope, username: string) {
    let token = ''
    const api = createClient(scope, {
      token: () => token,
      expired: () => assert.fail('会话过期'),
      adapter: async (config) => {
        const url = config.baseURL! + config.url!
        const method = config.method!
        const path = Object.keys(paths).find(
          (template) =>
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
      },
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
  await branch.logout()
  await admin.reset()
  await admin.logout()
  const operations = Object.values(paths).flatMap((item) =>
    Object.values(item)
      .map((op) => op.operationId)
      .filter(Boolean),
  )
  assert.deepEqual(operations.sort(), Object.keys(admin).sort())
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
