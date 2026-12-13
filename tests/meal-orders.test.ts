import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import Ajv, { type ValidateFunction } from 'ajv'
import { AxiosError, type AxiosAdapter } from 'axios'
import { parse } from 'yaml'
import { cateringClient } from '@weact/api'
import { dispatch } from '../packages/mocks/src'
import { branchMenu } from '../packages/mocks/src/catering'
import { sharedLedger } from '../packages/mocks/src/ledger'
import type { MealState } from '../packages/mocks/src/meal'
import { mealPaymentRequest } from '../packages/mocks/src/mealPayment'
import { MemoryStorage } from './memory'

const root = '/CateIndustry/CateOrder/'
const branch = 'cafe-jinhua'
const latte = 'cafe-latte'
const csrf = 'mock-csrf-cateindustry'
const authorization = 'Bearer cateindustry-demo'
const form = 'application/x-www-form-urlencoded'
const ok = { errCode: 0, errMsg: 'ok' }
const denied = { errCode: 10000, errMsg: '订单不能被编辑' }
const spec = parse(readFileSync('contracts/meal-orders.yaml', 'utf8'), { merge: true })
const ajv = new Ajv({ strict: false, coerceTypes: true })
const validators = new Map<object, ValidateFunction>()
function verify(schema: object, data: unknown) {
  let validate = validators.get(schema)
  if (!validate) {
    validate = ajv.compile({ ...schema, components: spec.components })
    validators.set(schema, validate)
  }
  assert.ok(validate(structuredClone(data)), ajv.errorsText(validate.errors))
}

function setup() {
  const storage = new MemoryStorage()
  const ledger = sharedLedger(storage)
  const trace: [string, string, Record<string, string>][] = []
  let csrfReads = 0
  const adapter: AxiosAdapter = async (config) => {
    const path = config.url!
    const [endpoint, query] = path.split('?')
    const method = config.method!
    const contentType = config.headers.get('Content-Type')?.toString().split(';')[0]
    const token = config.headers.get('X-CSRF-Token')?.toString()
    const idempotencyKey = config.headers.get('Idempotency-Key')?.toString()
    const params = new URLSearchParams(method === 'get' ? query : config.data)
    const fields = Object.fromEntries(params)
    const orderAction = endpoint.startsWith(root) && endpoint !== root + 'orderConfirm'
    const action = orderAction ? spec.paths[endpoint]?.[method] : undefined
    if (orderAction) {
      assert.ok(action, method + ' ' + endpoint)
      assert.equal(config.withCredentials, true)
      assert.equal(config.headers.get('Accept'), 'application/json')
      assert.equal(config.headers.get('Authorization'), authorization)
      assert.equal(idempotencyKey, undefined)
      assert.equal(params.size, Object.keys(fields).length)
      if (method === 'post') {
        assert.ok(csrfReads > 0, '并发写入各自获取一次会话令牌')
        assert.equal(query, undefined)
        assert.equal(token, csrf)
        assert.equal(contentType, form)
        verify(action.requestBody.content[form].schema, fields)
      } else {
        assert.equal(config.data, undefined)
        assert.equal(token, undefined)
      }
      trace.push([method, endpoint, fields])
    }
    if (endpoint === '/auth/status') csrfReads++
    if (method === 'post') csrfReads--
    const packet = await dispatch(
      'cateindustry',
      { method, path, contentType, authorization, csrf: token, body: config.data, idempotencyKey },
      storage,
    )
    const response = { ...packet, config, headers: {}, statusText: String(packet.status) }
    if (action) assert.ok(action.responses[packet.status], endpoint + ' HTTP ' + packet.status)
    if (packet.status !== 200)
      throw new AxiosError<unknown>('Mock HTTP error', undefined, config, undefined, response)
    if (action) verify(action.responses[200].content['application/json'].schema, packet.data)
    return response
  }
  const client = cateringClient({ token: () => 'cateindustry-demo', adapter })
  const send = (
    op: string,
    fields: Record<string, string>,
    overrides: Partial<Parameters<typeof dispatch>[1]> = {},
  ) =>
    dispatch(
      'cateindustry',
      {
        path: root + op,
        method: 'POST',
        authorization,
        contentType: form,
        csrf,
        body: new URLSearchParams(fields).toString(),
        ...overrides,
      },
      storage,
    )
  const edit = (apply: (meals: MealState) => void) => {
    const db = ledger.snapshot()
    assert.ok(db.meals)
    apply(db.meals)
    ledger.persist(db)
  }
  const place = async () => {
    await client.setQuantity(branch, latte, 2, '少冰')
    await client.setQuantity(branch, latte, 1, '热饮')
    const cart = await client.cart(branch)
    return (await client.confirmMeal(branch, 'A+2', cart.cartToken, 'submit-one')).data.newOrderId
  }
  return { client, trace, ledger, send, edit, place }
}

// CateIndustryController、DiningHistoryVO 与 DiningOrderDetail 的真实字段投影。
// historyOrder 有桌号与轮次，orderInfo 主单没有这些列，不能拿当前扫码结果补齐。
test('个人餐单六个操作按原表单字段发送，历史、详情、预检各自返回原始结构', async () => {
  const { client, trace, ledger, place } = setup()
  const oid = await place()
  const record = ledger.snapshot().meals!.orders[0]
  const header = {
    order_id: oid,
    total_price: 84,
    receive_status: 0,
    is_payed: 0,
    is_send: 0,
    pay_method: 0,
    is_outsend: 0,
  }
  assert.deepEqual(await client.historyOrders(), {
    rows: [
      {
        ...header,
        visual_number: record.visualNumber,
        order_time: Math.floor(record.orderTime / 1000),
        consume_table_id: 'A+2',
        consume_subbranch_id: branch,
        session_id: record.sessionId,
        round_no: 1,
      },
    ],
  })
  const result = await client.orderInfo(oid)
  const dish = { cate_id: latte, cate_name: '拿铁咖啡', price: 28, unit_name: '杯' }
  assert.deepEqual(
    { ...result, rows: [...result.rows].sort((a, b) => b.amount! - a.amount!) },
    {
      order: { ...header, cus_mark_del: 0 },
      rows: [
        { ...dish, amount: 2, special_mark: '少冰' },
        { ...dish, amount: 1, special_mark: '热饮' },
      ],
    },
  )
  assert.deepEqual(await client.editOrderCheck(oid), ok)
  assert.deepEqual(await client.payMethod(oid, 1), ok)
  assert.deepEqual(await client.cancelOrder(oid), ok)
  const cart = await client.cart(branch)
  const next = (await client.confirmMeal(branch, 'A+2', cart.cartToken, 'submit-next')).data.newOrderId
  assert.deepEqual(await client.deleteOrder(next), ok)
  assert.deepEqual(trace, [
    ['get', root + 'historyOrder', { page: '1', rows: '20' }],
    ['get', root + 'orderInfo', { oid }],
    ['post', root + 'editOrderCheck', { oid }],
    ['post', root + 'payMethodConfirm', { order_id: oid, method: '1' }],
    ['post', root + 'orderCancel', { order_id: oid }],
    ['post', root + 'delOrder', { oid: next }],
  ])
  assert.deepEqual((await client.cart(branch)).rows, [])
  assert.deepEqual(await client.historyOrders(), { rows: [] })
  await assert.rejects(client.orderInfo(next), { status: 404 })
})

test('历史跨本人各店按时间和编号倒序，越权读取、改选、撤回、隐藏与预检均不允许', async () => {
  const { client, place, edit, ledger } = setup()
  await place()
  edit(({ orders }) => {
    const base = orders[0]
    base.orderId = 'a'
    base.orderTime = 1760000000000
    orders.push(
      { ...base, orderId: 'b', branchId: 'other-store' },
      { ...base, orderId: 'c', orderTime: base.orderTime + 1000 },
      { ...base, orderId: 'customer', userId: 'other' },
      { ...base, orderId: 'tenant', tenantId: 'other' },
      { ...base, orderId: 'deleted', deleted: true },
    )
  })
  assert.deepEqual(
    (await client.historyOrders(1, 2)).rows.map((r) => r.order_id),
    ['c', 'b'],
  )
  assert.deepEqual(
    (await client.historyOrders(2, 2)).rows.map((r) => r.order_id),
    ['a'],
  )
  assert.deepEqual(await client.historyOrders(3, 2), { rows: [] })
  assert.deepEqual(await client.historyOrders(100000, 100), { rows: [] })
  for (const [page, rows] of [
    [0, 1],
    [1, 0],
    [100001, 1],
    [1, 101],
  ])
    await assert.rejects(client.historyOrders(page, rows), { status: 400 })
  const before = ledger.snapshot().meals
  for (const id of ['customer', 'tenant', 'deleted', 'unknown']) {
    await assert.rejects(client.orderInfo(id), { status: 404 })
    await assert.rejects(client.payMethod(id, 2), { status: 404 })
    await assert.rejects(client.cancelOrder(id), { status: 404 })
    await assert.rejects(client.deleteOrder(id), { status: 404 })
    await assert.rejects(client.editOrderCheck(id), { status: 404 })
  }
  assert.deepEqual(ledger.snapshot().meals, before)
})

test('登录、CSRF 和参数校验挡住伪造餐单请求，别名字段不可混用', async () => {
  const { place, send, ledger } = setup()
  const oid = await place()
  const before = ledger.snapshot().meals
  assert.equal(
    (await send('orderInfo?oid=' + oid, {}, { method: 'GET', authorization: '' })).status,
    401,
  )
  assert.equal((await send('orderCancel', { order_id: oid }, { csrf: '' })).status, 403)
  assert.equal((await send('orderCancel', { oid })).status, 400)
  assert.equal((await send('delOrder', { order_id: oid })).status, 400)
  assert.equal((await send('payMethodConfirm', { order_id: oid })).status, 400)
  for (const method of ['0', '4', '2.5', 'abc'])
    assert.equal((await send('payMethodConfirm', { order_id: oid, method })).status, 400)
  assert.deepEqual(ledger.snapshot().meals, before)
})

// OperationsMysqlTest.checkoutRevalidatesTheQuoteAndRestoresTheOriginalStoreAndRecipes
test('改单价后详情仍显示成交快照，撤单合并同店同做法、保留新车和异店餐车', async () => {
  const { client, place, ledger } = setup()
  const oid = await place()
  await client.setQuantity(branch, latte, 3, '少冰')
  const db = ledger.snapshot()
  branchMenu(
    db,
    'dish',
    {
      dishId: latte,
      name: '新拿铁',
      categoryId: 'cafe-espresso',
      dishType: '1',
      unitName: '壶',
      price: '25.00',
      memberPrice: '23',
    },
    branch,
  )
  const cart = db.meals!.carts
  cart.push({ ...cart[0], cartId: 'another', branchId: 'other', specialMark: '常温', amount: 4 })
  ledger.persist(db)
  const detail = await client.orderInfo(oid)
  assert.equal(detail.order.total_price, 84)
  assert.equal(detail.rows.length, 2)
  for (const row of detail.rows)
    assert.deepEqual([row.cate_name, row.unit_name, row.price], ['拿铁咖啡', '杯', 28])
  const attempts = await Promise.allSettled([client.cancelOrder(oid), client.cancelOrder(oid)])
  assert.equal(attempts.filter((x) => x.status === 'fulfilled').length, 1)
  const failed = attempts.find((x) => x.status === 'rejected')
  assert.equal(failed?.reason.status, 404)
  const current = await client.cart(branch)
  assert.deepEqual(Object.fromEntries(current.rows.map((r) => [r.special_mark, r.amount])), {
    少冰: 5,
    热饮: 1,
  })
  assert.ok(current.rows.every((r) => r.unit_price === 25))
  assert.deepEqual((await client.cart('')).rows, [])
  assert.equal((await client.cart('other')).rows[0].amount, 4)
  assert.deepEqual(await client.historyOrders(), { rows: [] })
})

test('取消时餐车合计超过 999 份必须整笔拒绝，尚可重试', async () => {
  const { client, place, ledger } = setup()
  const oid = await place()
  await client.setQuantity(branch, latte, 998, '少冰')
  const before = ledger.snapshot().meals
  await assert.rejects(client.cancelOrder(oid), { status: 409 })
  assert.deepEqual(ledger.snapshot().meals, before)
  await client.setQuantity(branch, latte, 997, '少冰')
  assert.deepEqual(await client.cancelOrder(oid), ok)
  assert.equal((await client.cart(branch)).rows.find((r) => r.special_mark === '少冰')?.amount, 999)
})

test('堂食选现金、微信、银行卡均未收款，接单后重验撤单资格，完成后只隐藏', async () => {
  const { client, place, edit } = setup()
  const oid = await place()
  for (const method of [2, 1, 3, 3] as const) {
    assert.deepEqual(await client.payMethod(oid, method), ok)
    const { order } = await client.orderInfo(oid)
    assert.deepEqual([order.pay_method, order.is_payed], [method, 0])
  }
  assert.deepEqual(await client.editOrderCheck(oid), ok)
  // 模拟预检后店员接收，不能沿用旧预检结果。
  edit(({ orders }) => {
    orders[0].receiveStatus = 1
  })
  assert.deepEqual(await client.editOrderCheck(oid), denied)
  await assert.rejects(client.cancelOrder(oid), { status: 409 })
  await assert.rejects(client.deleteOrder(oid), { status: 409 })
  edit(({ orders }) => {
    orders[0].isPayed = true
  })
  assert.deepEqual(await client.payMethod(oid, 3), ok)
  await assert.rejects(client.payMethod(oid, 1), { status: 409 })
  await assert.rejects(client.deleteOrder(oid), { status: 409 })
  edit(({ orders }) => {
    orders[0].isSend = true
  })
  await assert.rejects(client.cancelOrder(oid), { status: 409 })
  assert.deepEqual(await client.deleteOrder(oid), ok)
  assert.deepEqual(await client.historyOrders(), { rows: [] })
  const { order } = await client.orderInfo(oid)
  assert.deepEqual(
    [order.cus_mark_del, order.is_payed, order.receive_status, order.is_send],
    [1, 1, 1, 1],
  )
  assert.deepEqual((await client.cart(branch)).rows, [])
})

test('Java 允许已接堂食选择首个付款方式，历史外送单仅可微信支付，未付时可撤', async () => {
  const { client, place, edit } = setup()
  const oid = await place()
  edit(({ orders }) => {
    orders[0].receiveStatus = 1
    orders.push({
      ...orders[0],
      orderId: 'delivery',
      delivery: true,
      address: '演示地址',
      tableId: null,
      sessionId: null,
      roundNo: null,
    })
  })
  assert.deepEqual(await client.editOrderCheck(oid), ok)
  await assert.rejects(client.cancelOrder(oid), { status: 409 })
  await client.payMethod(oid, 1)
  assert.deepEqual(await client.editOrderCheck(oid), denied)
  for (const method of [1, 3] as const)
    await assert.rejects(client.payMethod('delivery', method), { status: 409 })
  assert.deepEqual(await client.payMethod('delivery', 2), ok)
  assert.deepEqual(await client.cancelOrder('delivery'), ok)
  // MealOrderDaoMapper.originalCartBranch 对旧单没有请求记录时只恢复无门店餐车。
  assert.deepEqual((await client.cart(branch)).rows, [])
  assert.equal((await client.cart('')).rows.length, 2)
  assert.deepEqual(
    (await client.historyOrders()).rows.map((r) => r.order_id),
    [oid],
  )
})

// OperationsMysqlTest 在只选微信时允许改选，实际存在未关闭的支付台账后才阻止变更。
test('微信预付未关闭时，预检与写入均拒绝改动原单。关闭渠道后仍可重新选现金', async () => {
  const { client, place, ledger } = setup()
  const oid = await place()
  const actor = { tenantId: 'demo-cafe', userId: 'cafe-guest', deviceId: 'cafe-device', memberLevel: 0 }
  const channel = (action: string, fields: Record<string, string> = {}) => {
    const db = ledger.snapshot()
    const response = mealPaymentRequest(
      db,
      actor,
      '/wechat/cate/pay/' + oid + '/' + action,
      new URLSearchParams(fields),
    )
    ledger.persist(db)
    return response
  }
  await client.payMethod(oid, 2)
  assert.deepEqual(await client.editOrderCheck(oid), ok)
  const attempt = channel('JSAPI')
  assert.deepEqual(await client.editOrderCheck(oid), denied)
  await assert.rejects(client.payMethod(oid, 3), { status: 409 })
  await assert.rejects(client.cancelOrder(oid), { status: 409 })
  await assert.rejects(client.deleteOrder(oid), { status: 409 })
  assert.equal((await client.orderInfo(oid)).order.is_payed, 0)
  channel('close', { pay_id: attempt.pay_id })
  assert.deepEqual(await client.editOrderCheck(oid), ok)
  assert.deepEqual(await client.payMethod(oid, 1), ok)
  const { order } = await client.orderInfo(oid)
  assert.deepEqual([order.pay_method, order.is_payed], [1, 0])
})
