import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import Ajv, { type SchemaObject, type ValidateFunction } from 'ajv'
import formats from 'ajv-formats'
import { parse } from 'yaml'
import type { AxiosAdapter } from 'axios'
import {
  createClient,
  createMallClient,
  type ProductInput,
  type Scope,
  type MerchantApi,
  type MallApi,
} from '@weact/api'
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

test('Axios 序列化、Mock HTTP 路由与 OpenAPI 的每个操作逐一对照', async (t) => {
  // 固定示例活动的有效时间，后续推进到申领时刻，不修改账本中的申请记录。
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-13T04:00:00Z') })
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
    const profile = await api.me()
    const demo = spec.components.examples[scope === 'admin' ? 'AdminProfile' : 'BranchProfile'].value
    assert.deepEqual(profile.menus, demo.menus)
    assert.deepEqual(profile.permissions, demo.permissions)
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
  const initialBalance = (await mall.memberCenter()).member.points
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
  assert.ok(completed.signedAt)
  const credited = await mall.memberCenter()
  assert.equal(credited.member.points, initialBalance + 20)
  assert.equal(credited.entries.find((e) => e.orderNumber === completed.number)?.type, 'earn')

  // 收货后申请退款，分店可查询，总店验收后审核。
  const pending = await mall.applyRefund(order.id, { version: completed.version, reason: '尺码偏小' })
  assert.equal(pending.refund?.previousStatus, 'completed')
  for (const merchant of [branch, admin]) {
    const found = (await merchant.refunds()).find((r) => r.id === order.id)
    assert.deepEqual(found?.refund, pending.refund)
  }
  const reviewed = await admin.reviewRefund(order.id, {
    version: pending.version,
    decision: 'approve',
    amount: completed.paidAmount,
    received: true,
  })
  assert.equal(reviewed.refund?.restocked, true)
  const reversed = await mall.memberCenter()
  assert.equal(reversed.member.points, initialBalance)
  assert.equal(reversed.entries.find((e) => e.orderNumber === completed.number)?.type, 'refund')
  assert.deepEqual((await mall.order(order.id)).refund, reviewed.refund)

  // 同一笔报价先锁券后关闭，释放的券再下单、支付、申请退款。
  const campaign = await admin.createCoupon(spec.components.schemas.CouponDraft.example)
  assert.ok((await admin.coupons()).some((c) => c.id === campaign.id))
  const offer = (await mall.wallet(storeId)).campaigns.find((c) => c.id === campaign.id)
  assert.ok(offer)
  const ticket = await mall.claimCoupon(campaign.id, storeId)
  assert.equal(offer.status, 'active')
  assert.deepEqual(ticket.campaign, offer)
  for (const field of ['limit', 'claimed', 'locked', 'used']) {
    assert.ok(field in campaign)
    assert.ok(!(field in offer))
  }
  assert.equal((await admin.stopCoupon(campaign.id)).status, 'stopped')
  const discount = await mall.quote({ ...selection, couponId: ticket.id })
  assert.equal(discount.coupon?.amount, 50)
  assert.equal(discount.payable, 1249)
  assert.equal(discount.couponOptions?.find((o) => o.id === ticket.id)?.amount, 50)
  const submitDiscount = (requestId: string) =>
    mall.submit({
      ...spec.components.schemas.MallCheckout.example,
      ...selection,
      requestId,
      couponId: ticket.id,
      quoteKey: discount.quoteKey,
    })
  const locked = await submitDiscount('contract-002')
  const ticketStatus = async () =>
    (await mall.wallet(storeId)).tickets.find((t) => t.id === ticket.id)?.status
  assert.equal(await ticketStatus(), 'locked')
  assert.equal((await mall.cancelOrder(locked.id, locked.version)).status, 'cancelled')
  assert.equal(await ticketStatus(), 'available')
  const retry = await submitDiscount('contract-003')
  const payment = await mall.mockPay(retry.id, retry.version)
  assert.deepEqual((await admin.order(retry.id)).coupon, discount.coupon)
  assert.equal(await ticketStatus(), 'used')

  // 独立的到店券先验再核，两种核销渠道共享同一个明细契约。
  const local = await mall.claimCoupon('store', storeId)
  const { code, pin } = local
  assert.ok(code && pin)
  const check = { code, pin, productId: coat.id, quantity: 1 }
  const preview = await branch.checkCoupon(check)
  const record = await branch.redeemCoupon({
    ...check,
    expectedPayable: preview.payable,
    remark: '到店',
  })
  assert.equal(record.id, local.id)
  for (const merchant of [branch, admin]) {
    const records = await merchant.couponRecords()
    assert.ok(records.some((r) => r.id === local.id && r.channel === 'offline'))
    assert.ok(records.some((r) => r.id === ticket.id && r.channel === 'online'))
  }
  const application = await mall.applyRefund(retry.id, { version: payment.version, reason: '买错商品' })
  t.mock.timers.tick(72 * 60 * 60 * 1000)
  const claimed = await mall.claimRefund(retry.id, application.version)
  assert.equal(claimed.refund?.amount, discount.payable)
  assert.equal(claimed.refund?.resolution, 'timeout')
  assert.equal(await ticketStatus(), 'used')
  await verifyMembership(admin, branch, mall)
  await verifyGuides(admin, branch, mall)
  await verifyAddresses(mall)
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

test('退款和核销的 HTTP 错误契约覆盖身份、门店、无效券与重复领券', async () => {
  const storage = new MemoryStorage()
  const login = await dispatch(
    'subbranch',
    {
      method: 'POST',
      path: '/login',
      body: JSON.stringify({ username: 'jinhua.chen', password: 'weact123' }),
    },
    storage,
  )
  assert.ok(login.data && 'token' in login.data)
  const branch = 'Bearer ' + login.data.token
  const customer = 'Bearer wemall-demo'
  const cases = [
    { path: '/refunds', status: 401 },
    {
      path: '/refunds/{id}/review',
      auth: branch,
      body: { decision: 'approve', version: 1, amount: 1 },
      status: 403,
    },
    { path: '/coupons', auth: branch, body: spec.components.schemas.CouponDraft.example, status: 403 },
    {
      path: '/coupons/check',
      auth: branch,
      body: spec.components.schemas.CouponCheck.example,
      status: 404,
    },
    { path: '/orders/{id}/cancel', auth: customer, body: { version: 1 }, status: 404 },
    {
      path: '/orders/{id}/refund',
      auth: customer,
      body: { version: 1, reason: '申请退款' },
      status: 404,
    },
    { path: '/orders/{id}/claim-refund', auth: customer, body: { version: 1 }, status: 404 },
    { path: '/coupons/{id}/claim', auth: customer, body: { storeId: 'hangzhou' }, status: 403 },
    { path: '/coupons/{id}/claim', auth: customer, body: { storeId: 'jinhua' }, status: 200 },
    { path: '/coupons/{id}/claim', auth: customer, body: { storeId: 'jinhua' }, status: 409 },
  ]
  for (const { path, auth, body, status } of cases) {
    const mall = auth === customer
    const method = body ? 'post' : 'get'
    const op = paths[(mall ? '/api/wemall' : '/api/{scope}') + path][method]
    checkBody(op.requestBody, body, op.operationId)
    const response = await dispatch(
      mall ? 'wemall' : 'subbranch',
      {
        method,
        path: path.replace('{id}', path.startsWith('/coupons/') ? 'new' : 'O-1001'),
        authorization: auth,
        body: JSON.stringify(body),
      },
      storage,
    )
    assert.equal(response.status, status, op.operationId)
    assert.ok(op.responses[status])
    checkBody(op.responses[status], response.data, op.operationId + ' ' + status)
  }
})

test('退款、验券和结算契约拒绝非法字段与伪造金额', () => {
  const admin = '/api/{scope}'
  const mall = '/api/wemall'
  const draft = spec.components.schemas.CouponDraft.example
  const redeem = spec.components.schemas.CouponRedeem.example
  const approve = { version: 1, decision: 'approve', amount: 1 }
  const apply = { version: 1, reason: '尺码偏小' }
  const invalid = (path: string, data: unknown) =>
    assert.throws(() => checkBody(paths[path].post.requestBody, data, path))
  for (const patch of [
    { limit: 0 },
    { status: 'active' },
    { threshold: -1 },
    { value: 1.234 },
    { kind: 'discount', value: 10 },
    { kind: 'discount', value: 8.55 },
    { storeIds: ['jinhua', 'jinhua'] },
    { productIds: ['A', 'A'] },
    { endsAt: '2026-12-01' },
  ])
    invalid(admin + '/coupons', { ...draft, ...patch })
  for (const patch of [
    { code: 1234567890 },
    { pin: '12345' },
    { storeId: 'jinhua' },
    { quantity: 0 },
    { expectedPayable: 0 },
    { remark: '券'.repeat(121) },
  ])
    invalid(admin + '/coupons/redeem', { ...redeem, ...patch })
  for (const patch of [
    { version: 0 },
    { amount: 0 },
    { amount: 1.001 },
    { received: false },
    { decision: 'reject' },
    { reason: '附加字段' },
  ])
    invalid(admin + '/refunds/{id}/review', { ...approve, ...patch })
  for (const patch of [
    { reason: ' ' },
    { reason: 'a'.repeat(201) },
    { amount: 1 },
    { appliedAt: '2026-01-01' },
  ])
    invalid(mall + '/orders/{id}/refund', { ...apply, ...patch })
  invalid(mall + '/orders/{id}/claim-refund', { version: 1, amount: 1 })
  invalid(mall + '/orders/{id}/cancel', { version: 1, storeId: 'jinhua' })
  for (const patch of [{ couponId: '' }, { couponId: ['T-1', 'T-2'] }, { coupon: { amount: 1 } }]) {
    invalid(mall + '/quote', { ...spec.components.schemas.MallSelection.example, ...patch })
    invalid(mall + '/orders', { ...spec.components.schemas.MallCheckout.example, ...patch })
  }
  const ticket = spec.components.examples.Ticket.value
  const claim = paths[mall + '/coupons/{id}/claim'].post
  assert.throws(() => checkBody(claim.responses[200], { ...ticket, status: 'used' }, '已用券仍有凭证'))
  const record = spec.components.examples.CouponUsed.value
  const records = paths[admin + '/coupons/records'].get
  assert.throws(() =>
    checkBody(records.responses[200], [{ ...record, pin: ticket.pin }], '核销记录泄露密码'),
  )
})

test('顾客领券、可领列表及已领券均拒绝品牌发券和核销统计', () => {
  const wallet = paths['/api/wemall/stores/{storeId}/coupons'].get.responses[200]
  const claim = paths['/api/wemall/coupons/{id}/claim'].post.responses[200]
  const ticket = spec.components.examples.Ticket.value
  const activity = spec.components.examples.Campaign.value
  for (const field of ['limit', 'claimed', 'locked', 'used']) {
    const campaign = { ...ticket.campaign, [field]: activity[field] }
    const leaked = { ...ticket, campaign }
    assert.throws(() => checkBody(claim, leaked, '领券返回 ' + field))
    assert.throws(() =>
      checkBody(wallet, { campaigns: [campaign], tickets: [] }, '可领列表返回 ' + field),
    )
    assert.throws(() => checkBody(wallet, { campaigns: [], tickets: [leaked] }, '我的券返回 ' + field))
  }
})

async function verifyMembership(admin: MerchantApi, branch: MerchantApi, mall: MallApi) {
  const { schemas } = spec.components
  const newMember = await admin.createMember(schemas.MemberDraft.example)
  const edited = await admin.updateMember(newMember.id, {
    ...schemas.MemberUpdate.example,
    version: newMember.version,
    cardNumber: newMember.cardNumber,
  })
  assert.equal(edited.level, 2)
  const disabled = await admin.setMemberStatus(edited.id, { version: edited.version, enabled: false })
  assert.equal(disabled.enabled, false)
  const all = await admin.members()
  const local = await branch.members()
  assert.ok(all.some((row) => row.storeId !== 'jinhua'))
  assert.ok(local.some((row) => row.id === newMember.id))
  for (const row of local) {
    assert.equal(row.storeId, 'jinhua')
    assert.match(row.phone, /^1[3-9][0-9]\*{4}[0-9]{4}$/)
    assert.ok(!('email' in row) && !('address' in row))
  }
  const program = await admin.memberProgram()
  const revised = await admin.updateMemberProgram({ ...program, theme: 'gold' })
  const { member, program: current } = await mall.memberCenter()
  assert.deepEqual(current, revised)
  const updated = await mall.updateProfile({ ...schemas.ProfileUpdate.example, version: member.version })
  assert.deepEqual(await admin.member(member.id), updated.member)
  const adjusted = await admin.adjustPoints(member.id, {
    version: updated.member.version,
    delta: 200,
    reason: '内部补登记录',
  })
  assert.equal((await admin.memberPoints(member.id))[0].reason, '内部补登记录')
  assert.equal(adjusted.level, 2)
  const product = (await admin.products()).find((row) => row.id === 'SC-26103')
  assert.ok(product)
  const exchange = schemas.ExchangeUpdate.example
  const rules = await admin.setExchangeRules(product.id, {
    ...exchange,
    previous: {
      exchangeEnabled: product.exchangeEnabled ?? false,
      exchangeRules: product.exchangeRules ?? exchange.previous.exchangeRules,
    },
  })
  assert.deepEqual(rules.exchangeRules, exchange.exchangeRules)
  const center = await mall.memberCenter()
  assert.equal(center.member.points, member.points + 200)
  assert.equal(center.entries[0].reason, '品牌调整')
  assert.ok(!('operator' in center.entries[0]))
  const offer = center.exchangeOffers.find((o) => o.storeId === 'jinhua' && o.productId === product.id)
  assert.equal(offer?.points, 800)
}

async function verifyGuides(admin: MerchantApi, branch: MerchantApi, mall: MallApi) {
  const { schemas } = spec.components
  const list = await branch.guides()
  assert.ok(list.length && list.every((g) => g.storeId === 'jinhua'))
  for (const g of list) {
    for (const row of g.customers) assert.match(row.name, /^.\*{2}$/u)
    for (const row of g.recentOrders) assert.match(row.customer, /^.\*{2}$/u)
  }
  const created = await branch.createGuide(schemas.GuideDraft.example)
  assert.ok((await admin.guides()).some((g) => g.id === created.id))
  const guide = await admin.updateGuide(created.id, {
    ...schemas.GuideEdit.example,
    version: created.version,
  })
  const selected = (await mall.guides('jinhua')).find((g) => g.selected)
  const choices = await mall.selectGuide('jinhua', {
    guideId: guide.id,
    previousGuideId: selected?.id ?? '',
  })
  assert.equal(choices.find((g) => g.selected)?.id, guide.id)
  const disabled = await branch.setGuideActive(guide.id, { version: guide.version, active: false })
  assert.equal(disabled.active, false)
  const visible = await mall.guides('jinhua')
  assert.ok(visible.length && visible.every((g) => g.id !== guide.id && !g.selected && g.hasPreference))
}

async function verifyAddresses(mall: MallApi) {
  const { schemas } = spec.components
  const initial = await mall.addresses()
  const list = await mall.createAddress(schemas.DeliveryDraft.example)
  const added = list.find((row) => !initial.some((item) => item.id === row.id))
  assert.ok(added?.isDefault)
  const updated = await mall.updateAddress(added.id, {
    ...schemas.DeliveryUpdate.example,
    version: added.version,
  })
  const saved = updated.find((row) => row.id === added.id)
  assert.ok(saved && saved.version > added.version)
  assert.ok((await mall.deleteAddress(saved.id, saved.version)).every((row) => row.id !== saved.id))
}

test('会员与导购接口限制分店范围，旧版本不得覆盖新记录', async () => {
  const storage = new MemoryStorage()
  const { schemas } = spec.components
  async function login(scope: Scope, username: string) {
    const result = await dispatch(
      scope,
      {
        method: 'POST',
        path: '/login',
        body: JSON.stringify({ username, password: 'weact123' }),
      },
      storage,
    )
    assert.ok(result.data && 'token' in result.data)
    return 'Bearer ' + result.data.token
  }
  const admin = await login('admin', 'suchuan.ops')
  const branch = await login('subbranch', 'jinhua.chen')
  const reader = await login('subbranch', 'jinhua.pro200')
  const customer = 'Bearer wemall-demo'
  async function request(
    scope: MockScope,
    auth: string,
    method: string,
    template: string,
    status: number,
    body?: unknown,
    id = 'demo-customer',
  ) {
    const prefix = scope === 'wemall' ? '/api/wemall' : '/api/{scope}'
    const op = paths[prefix + template][method]
    checkBody(op.requestBody, body, op.operationId + ' 请求')
    const packet = await dispatch(
      scope,
      {
        method,
        path: template.replace('{storeId}', 'jinhua').replace('{id}', id),
        authorization: auth,
        body: JSON.stringify(body),
      },
      storage,
    )
    assert.equal(packet.status, status, op.operationId)
    assert.ok(op.responses[status])
    checkBody(op.responses[status], packet.data, op.operationId + ' ' + status)
    return packet.data
  }
  await request('wemall', admin, 'get', '/member-center', 401)
  await request('subbranch', branch, 'get', '/members/{id}', 403)
  await request(
    'subbranch',
    branch,
    'post',
    '/members/{id}/points',
    403,
    schemas.PointsAdjustment.example,
  )
  await request('subbranch', reader, 'post', '/guides', 403, schemas.GuideDraft.example)
  const guides = await request('subbranch', reader, 'get', '/guides', 200)
  assert.ok(Array.isArray(guides) && guides.length)
  for (const guide of guides) {
    assert.ok('phone' in guide && 'birthday' in guide)
    assert.match(guide.phone, /\*{4}/)
    assert.equal(guide.birthday, '')
  }
  await request('subbranch', branch, 'post', '/guides', 403, {
    ...schemas.GuideDraft.example,
    storeId: 'hangzhou',
  })
  await request(
    'subbranch',
    branch,
    'patch',
    '/guides/{id}/status',
    404,
    { active: false, version: 1 },
    'hangzhou-1',
  )
  await request(
    'subbranch',
    branch,
    'patch',
    '/guides/{id}/status',
    409,
    { active: false, version: 2 },
    'jinhua-1',
  )
  const adjustment = schemas.PointsAdjustment.example
  await request('admin', admin, 'post', '/members/{id}/points', 200, adjustment)
  await request('admin', admin, 'post', '/members/{id}/points', 409, adjustment)
  await request('wemall', customer, 'put', '/profile', 409, schemas.ProfileUpdate.example)
  await request('wemall', customer, 'post', '/stores/{storeId}/guides/select', 409, {
    guideId: 'jinhua-2',
    previousGuideId: 'unknown',
  })
  await request('wemall', customer, 'post', '/addresses/{id}/delete', 404, { version: 1 }, 'unknown')
  const addresses = await request(
    'wemall',
    customer,
    'post',
    '/addresses',
    200,
    schemas.DeliveryDraft.example,
  )
  assert.ok(Array.isArray(addresses) && addresses.length && 'isDefault' in addresses[0])
  const { id, version } = addresses[0]
  await request(
    'wemall',
    customer,
    'put',
    '/addresses/{id}',
    200,
    { ...schemas.DeliveryUpdate.example, version },
    id,
  )
  await request('wemall', customer, 'post', '/addresses/{id}/delete', 409, { version }, id)
})

test('会员资料、积分、换购与地址簿均拒绝额外字段和非法参数', () => {
  const { schemas, examples } = spec.components
  function invalid(path: string, method: string, original: object, patches: object[]) {
    const op = paths['/api/' + path][method]
    for (const patch of patches) {
      assert.throws(() => checkBody(op.requestBody, { ...original, ...patch }, op.operationId))
    }
  }
  invalid('{scope}/members', 'post', schemas.MemberDraft.example, [
    { phone: '138****1001' },
    { birthday: '2026-02-30' },
    { email: 'x@@example.org' },
    { manualLevel: 4 },
    { points: 30 },
    { enabled: false },
  ])
  invalid('{scope}/members/{id}/points', 'post', schemas.PointsAdjustment.example, [
    { version: 0 },
    { delta: 0 },
    { delta: 1.5 },
    { delta: -1000000 },
    { reason: ' ' },
    { operator: '伪造' },
  ])
  const program = examples.Program.value
  invalid('{scope}/member-program', 'put', program, [
    { version: 0 },
    { tiers: program.tiers.slice(1) },
    { tiers: [{ ...program.tiers[0], minPoints: 1 }, ...program.tiers.slice(1)] },
  ])
  const exchange = schemas.ExchangeUpdate.example
  invalid('{scope}/products/{id}/exchange-rules', 'put', exchange, [
    { previous: undefined },
    { price: 1 },
    { exchangeEnabled: false },
    { exchangeRules: exchange.previous.exchangeRules },
  ])
  invalid('{scope}/guides', 'post', schemas.GuideDraft.example, [
    { phone: '139****7716' },
    { number: 'a b' },
    { commission: 1 },
    { active: true },
  ])
  invalid('wemall/profile', 'put', schemas.ProfileUpdate.example, [
    { storeId: 'hangzhou' },
    { enabled: true },
    { manualLevel: 3 },
    { version: 0 },
  ])
  invalid('wemall/stores/{storeId}/guides/select', 'post', schemas.GuideSelection.example, [
    { customerId: 'M1002' },
    { guideId: 'A'.repeat(81) },
  ])
  invalid('wemall/addresses', 'post', schemas.DeliveryDraft.example, [
    { customerId: 'M1002' },
    { phone: '123' },
    { district: '' },
    { detail: 'x'.repeat(121) },
    { isDefault: 1 },
  ])
})

test('商城导购资料和积分流水通过响应契约隔离内部信息', () => {
  const { examples } = spec.components
  const guides = paths['/api/wemall/stores/{storeId}/guides'].get.responses[200]
  const guide = examples.MallGuides.value[0]
  for (const key of [
    'number',
    'phone',
    'birthday',
    'sex',
    'customers',
    'commission',
    'sales',
    'recentOrders',
  ]) {
    assert.throws(() => checkBody(guides, [{ ...guide, [key]: examples.Guides.value[0][key] }], key))
  }
  const center = examples.MemberCenter.value
  for (const changed of [{ operator: '系统' }, { reason: '内部记录' }, { memberId: 'M1002' }]) {
    const payload = { ...center, entries: [{ ...center.entries[0], ...changed }] }
    for (const op of [paths['/api/wemall/member-center'].get, paths['/api/wemall/profile'].put]) {
      assert.throws(() => checkBody(op.responses[200], payload, op.operationId))
    }
  }
})
