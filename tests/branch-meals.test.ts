import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import Ajv, { type ValidateFunction } from 'ajv'
import { AxiosError, type AxiosAdapter } from 'axios'
import { parse } from 'yaml'
import { branchMealClient, cateringClient } from '@weact/api'
import { dispatch, type MockScope } from '../packages/mocks/src'
import { createMockApi } from '../packages/mocks/src/engine'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { MemoryStorage } from './memory'

const orders = '/Subbranch/CateOrder/'
const bills = '/Subbranch/CateBill/'
const branch = 'cafe-jinhua'
const table = 'A+2'
const form = 'application/x-www-form-urlencoded'
const ok = { errCode: 0, errMsg: 'ok' }

const spec = parse(readFileSync('contracts/branch-meals.yaml', 'utf8'))
const ajv = new Ajv({ strict: false, coerceTypes: true })
ajv.addFormat('int64', { type: 'number', validate: Number.isSafeInteger })
const validators = new Map<object, ValidateFunction>()
function verify(schema: object, value: unknown) {
  let validate = validators.get(schema)
  if (!validate) {
    validate = ajv.compile({ ...schema, components: spec.components })
    validators.set(schema, validate)
  }
  assert.ok(validate(structuredClone(value)), ajv.errorsText(validate.errors))
}

// 两套客户端通过同一 Mock 服务交互。只经顾客扫码、下单和分店操作改变餐单状态。
async function setup() {
  const storage = new MemoryStorage()
  const login = (scope: 'admin' | 'subbranch', name: string) =>
    createMockApi(scope, () => '', storage).login(name, 'weact123')
  const { token } = await login('subbranch', 'cafe.chen')
  const trace: [string, string, Record<string, string>][] = []
  const keys: string[] = []
  let tokens = 0
  function adapter(scope: MockScope): AxiosAdapter {
    return async (config) => {
      const method = config.method!
      const path = config.url!
      const [endpoint, query] = path.split('?')
      const authorization = config.headers.get('Authorization')?.toString()
      const csrf = config.headers.get('X-CSRF-Token')?.toString()
      const contentType = config.headers.get('Content-Type')?.toString().split(';')[0]
      const idempotencyKey = config.headers.get('Idempotency-Key')?.toString()
      const action = scope === 'subbranch' ? spec.paths[endpoint]?.[method] : undefined
      if (scope === 'subbranch') {
        assert.equal(config.withCredentials, true)
        assert.equal(config.headers.get('Accept'), 'application/json')
        assert.equal(authorization, 'Bearer ' + token)
        if (method === 'post') {
          assert.ok(tokens > 0, '分店写请求前应先获取当前会话')
          tokens--
          assert.equal(csrf, 'mock-csrf-subbranch')
          assert.equal(query, undefined)
          assert.equal(contentType, form)
        } else {
          assert.equal(method, 'get')
          assert.equal(config.data, undefined)
          assert.equal(csrf, undefined)
        }
        if (endpoint === bills + 'confirm') {
          assert.ok(idempotencyKey)
          keys.push(idempotencyKey)
        } else assert.equal(idempotencyKey, undefined)
        if (endpoint === '/auth/status') tokens++
        else {
          assert.ok(action, method + ' ' + endpoint)
          const params = new URLSearchParams(method === 'get' ? query : config.data)
          const fields = Object.fromEntries(params)
          assert.equal(params.size, Object.keys(fields).length)
          trace.push([method, endpoint, fields])
        }
      }
      const packet = await dispatch(
        scope,
        { method, path, authorization, contentType, body: config.data, csrf, idempotencyKey },
        storage,
      )
      const response = { ...packet, config, headers: {}, statusText: String(packet.status) }
      if (action) {
        const reply = action.responses[packet.status]
        assert.ok(reply, method + ' ' + endpoint + ' HTTP ' + packet.status)
        if (packet.status === 200) {
          if (method === 'post') {
            const fields = Object.fromEntries(new URLSearchParams(config.data))
            verify(action.requestBody.content[form].schema, fields)
          }
          verify(reply.content['application/json'].schema, packet.data)
        }
      }
      if (packet.status !== 200)
        throw new AxiosError<unknown>('Mock HTTP error', undefined, config, undefined, response)
      return response
    }
  }
  const shop = branchMealClient({ token: () => token, adapter: adapter('subbranch') })
  const guest = cateringClient({ token: () => 'cateindustry-demo', adapter: adapter('cateindustry') })
  await guest.scanTable(branch, table)
  async function place(key: string, amount = 1) {
    await guest.setQuantity(branch, 'cafe-latte', amount, '少冰')
    const cart = await guest.cart(branch)
    return (await guest.confirmMeal(branch, table, cart.cartToken, key)).data.newOrderId
  }
  return { shop, guest, place, trace, keys, storage, login, token }
}

// SubbranchController + SubbranchDaoMapper 按展示编号筛选，备注用 oid，明细用 order_id。
test('分店餐单按展示编号分页，详情保留制作要求，门店备注不改顾客点单明细', async () => {
  const { shop, guest, place, trace } = await setup()
  const id = await place('first', 2)
  const [original] = (await guest.historyOrders()).rows
  assert.ok(original.visual_number)
  assert.equal(original.consume_subbranch_id, branch)
  assert.equal(original.consume_table_id, table)
  assert.equal(original.round_no, 1)
  assert.equal(original.total_price, 56)
  const remark = '靠窗 + 2 杯 & 等人到齐'
  const page = await shop.list()
  assert.equal(page.total, 1)
  assert.equal(page.rows.length, 1)
  assert.deepEqual(page.rows[0], { ...original, send_address: '', remark: '' })
  const detail = await shop.detail(id)
  assert.deepEqual(detail, {
    order: {
      order_id: id,
      receive_status: 0,
      is_payed: 0,
      is_send: 0,
      pay_method: 0,
      total_price: 56,
    },
    rows: [
      {
        cate_id: 'cafe-latte',
        cate_name: '拿铁咖啡',
        amount: 2,
        unit_name: '杯',
        price: 28,
        special_mark: '少冰',
      },
    ],
  })
  assert.deepEqual(await shop.remark(id, remark), ok)
  const search = original.visual_number.slice(-6)
  assert.deepEqual(await shop.list(1, 5, search), { total: 1, rows: [{ ...page.rows[0], remark }] })
  assert.deepEqual(await shop.list(2, 1), { total: 1, rows: [] })
  assert.deepEqual(await shop.list(1, 5, remark), { total: 0, rows: [] })
  assert.deepEqual((await guest.orderInfo(id)).rows, detail.rows)
  assert.deepEqual(trace, [
    ['get', orders + 'read', { page: '1', rows: '20' }],
    ['get', orders + 'getOrderDetail', { order_id: id }],
    ['post', orders + 'remarkOrder', { oid: id, remark }],
    ['get', orders + 'conditionSearchOrder', { page: '1', rows: '5', searchcontent: search }],
    ['get', orders + 'read', { page: '2', rows: '1' }],
    ['get', orders + 'conditionSearchOrder', { page: '1', rows: '5', searchcontent: remark }],
  ])
  assert.deepEqual(await shop.remark(id, '字'.repeat(255)), ok)
  await assert.rejects(shop.remark(id, '字'.repeat(256)), { status: 400 })
  assert.equal((await shop.list()).rows[0].remark, '字'.repeat(255))
  assert.deepEqual(await shop.remark(id, ''), ok)
  assert.equal((await shop.list()).rows[0].remark, '')
  await assert.rejects(shop.list(0, 10), { status: 400 })
})

// MealCheckoutService 的未付且未接单限制与 DiningSessionService 的同次用餐归属。
test('首轮待接时保留第二轮餐车，接单后无需收款或上齐即可同桌加餐，整单上齐不代替结账', async () => {
  const { shop, guest, place, trace } = await setup()
  const first = await place('round-1')
  await guest.payMethod(first, 1)
  assert.deepEqual(await shop.newCount(), { errCode: 0, newordernumber: 1 })
  await guest.setQuantity(branch, 'cafe-latte', 2, '热饮')
  const cart = await guest.cart(branch)
  const add = () => guest.confirmMeal(branch, table, cart.cartToken, 'round-2')
  await assert.rejects(add(), { status: 409 })
  assert.deepEqual(await guest.cart(branch), cart)
  await assert.rejects(shop.serve([first]), { status: 409 })
  assert.deepEqual(await shop.receive([first]), ok)
  assert.deepEqual(await shop.newCount(), { errCode: 0, newordernumber: 0 })
  assert.deepEqual(trace, [
    ['get', orders + 'checkNewOrder', {}],
    ['post', orders + 'sendAllConfirm', { orderlist: first }],
    ['post', orders + 'orderReceiveConfirm', { orderlist: first }],
    ['get', orders + 'checkNewOrder', {}],
  ])
  assert.equal((await guest.editOrderCheck(first)).errCode, 10000)
  await assert.rejects(guest.cancelOrder(first), { status: 409 })
  const second = (await add()).data.newOrderId
  assert.notEqual(first, second)
  assert.equal((await add()).data.newOrderId, second)
  assert.deepEqual((await guest.cart(branch)).rows, [])
  const rounds = (await guest.historyOrders()).rows.sort((a, b) => a.round_no! - b.round_no!)
  assert.ok(rounds[0].session_id)
  assert.equal(rounds[0].session_id, rounds[1].session_id)
  assert.deepEqual(
    rounds.map((r) => [
      r.order_id,
      r.consume_table_id,
      r.round_no,
      r.receive_status,
      r.is_send,
      r.is_payed,
      r.total_price,
    ]),
    [
      [first, table, 1, 1, 0, 0, 28],
      [second, table, 2, 0, 0, 0, 56],
    ],
  )
  assert.deepEqual(await shop.newCount(), { errCode: 0, newordernumber: 1 })
  await assert.rejects(shop.serve([first, second]), { status: 409 })
  assert.equal((await shop.detail(first)).order.is_send, 0, '批量操作有一单未接时整批回滚')
  assert.deepEqual(await shop.receive([first, second]), ok)
  assert.deepEqual(await shop.serve([first, second]), ok)
  assert.deepEqual(trace.slice(-2), [
    ['post', orders + 'orderReceiveConfirm', { orderlist: first + ',' + second }],
    ['post', orders + 'sendAllConfirm', { orderlist: first + ',' + second }],
  ])
  assert.deepEqual(await shop.serve([second]), ok)
  for (const id of [first, second]) {
    const { order } = await guest.orderInfo(id)
    assert.deepEqual([order.receive_status, order.is_send, order.is_payed], [1, 1, 0])
  }
})

test('单笔收款复核原单方式与接单状态，刷卡重试不重复记账，也不代替上齐', async () => {
  const { shop, guest, place, trace, storage } = await setup()
  const id = await place('card')
  await guest.payMethod(id, 3)
  await assert.rejects(shop.collect(id, 3), { status: 409 })
  await shop.receive([id])
  await assert.rejects(shop.collect(id, 1), { status: 409 })
  assert.equal((await guest.orderInfo(id)).order.is_payed, 0)
  assert.deepEqual(await shop.collect(id, 3), ok)
  assert.deepEqual(await shop.collect(id, 3), ok)
  assert.deepEqual(trace.at(-1), [
    'post',
    orders + 'orderPayedConfirm',
    { order_id: id, pay_method: '3' },
  ])
  const { order } = await guest.orderInfo(id)
  assert.deepEqual([order.pay_method, order.is_payed, order.is_send], [3, 1, 0])
  const saved = sharedLedger(storage).snapshot().meals!
  assert.equal(saved.orders[0].payIndeed, 28)
  assert.deepEqual(
    saved.events?.map((e) => e.eventType),
    ['RECEIVED', 'CASH_PAID'],
  )
  await assert.rejects(shop.preview(id), { status: 409 })
  await shop.serve([id])
  await guest.deleteOrder(id)
  assert.deepEqual(await guest.historyOrders(), { rows: [] })
  assert.equal((await shop.detail(id)).order.is_payed, 1)
})

// CateBillService.sumDishes 和 appendFields 按字段的 UTF-8 字节长度编码。
// 直接从原单和明细读取落库时间，独立核对指纹，不使用前端或 Mock 的生成函数。
test('预览后加餐使指纹失效，所有未付轮次接单并选同一方式后才能合结，重复确认返回同一凭据', async () => {
  const { shop, guest, place, trace, keys, storage } = await setup()
  const first = await place('coffee')
  await shop.receive([first])
  await guest.payMethod(first, 1)
  const old = await shop.preview(first)
  const ledger = sharedLedger(storage)
  const initial = ledger.snapshot().meals!.orders[0]
  const line = initial.lines[0]
  const digest = createHash('sha256')
  for (const field of [
    'demo-cafe',
    branch,
    initial.sessionId,
    'cafe-guest',
    1,
    1,
    first,
    table,
    2800,
    initial.modifiedAt ?? initial.orderTime,
    line.detailId,
    'cafe-latte',
    2800,
    1,
    line.modifiedAt ?? initial.orderTime,
  ]) {
    const bytes = Buffer.from(String(field))
    digest.update(String(bytes.length) + ':').update(bytes)
  }
  assert.deepEqual(old, {
    sessionId: initial.sessionId,
    orderIds: [first],
    amountFen: 2800,
    payMethod: 1,
    fingerprint: digest.digest('hex'),
  })
  const second = await place('more', 2)
  await guest.payMethod(second, 1)
  await assert.rejects(shop.preview(first), { status: 409 })
  await shop.receive([second])
  await guest.payMethod(second, 3)
  await assert.rejects(shop.preview(first), { status: 409 })
  await guest.payMethod(second, 1)
  await assert.rejects(shop.confirm(first, old, 'expired'), { status: 409 })
  assert.deepEqual(
    (await guest.historyOrders()).rows.map((r) => r.is_payed),
    [0, 0],
  )
  const bill = await shop.preview(first)
  assert.notEqual(bill.fingerprint, old.fingerprint)
  assert.deepEqual(bill, {
    sessionId: old.sessionId,
    orderIds: [first, second].sort(),
    amountFen: 8400,
    payMethod: 1,
    fingerprint: bill.fingerprint,
  })
  const [receipt, retry] = await Promise.all([
    shop.confirm(first, bill, 'cash-1'),
    shop.confirm(first, bill, 'cash-1'),
  ])
  assert.ok(receipt.billId && receipt.collectionId)
  assert.notEqual(receipt.billId, receipt.collectionId)
  assert.deepEqual(receipt, {
    billId: receipt.billId,
    collectionId: receipt.collectionId,
    amountFen: 8400,
    payMethod: 1,
  })
  assert.deepEqual(retry, receipt)
  const fields = { order_id: first, fingerprint: bill.fingerprint, pay_method: '1' }
  assert.deepEqual(trace.slice(-3), [
    ['get', bills + 'preview', { order_id: first }],
    ['post', bills + 'confirm', fields],
    ['post', bills + 'confirm', fields],
  ])
  assert.deepEqual(keys, ['expired', 'cash-1', 'cash-1'])
  assert.deepEqual(await shop.confirm(first, bill, 'cash-1'), receipt)
  await assert.rejects(shop.confirm(second, bill, 'cash-1'), { status: 409 })
  await assert.rejects(shop.confirm(first, bill, 'cash-2'), { status: 409 })
  await assert.rejects(shop.collect(second, 1), { status: 409 })
  const saved = ledger.snapshot().meals!
  assert.equal(saved.bills?.length, 1)
  assert.equal(saved.events?.filter((event) => event.eventType === 'CASH_PAID').length, 2)
  assert.deepEqual(
    saved.orders.map((r) => r.payIndeed),
    [28, 56],
  )
  for (const id of [first, second]) {
    const { order } = await guest.orderInfo(id)
    assert.deepEqual([order.is_payed, order.is_send, order.pay_method], [1, 0, 1])
  }
})

test('一轮单独收款后原合结预览失效，新预览只收剩余轮次', async () => {
  const { shop, guest, place } = await setup()
  const first = await place('first')
  await guest.payMethod(first, 3)
  await shop.receive([first])
  const second = await place('next', 2)
  await guest.payMethod(second, 3)
  await shop.receive([second])
  const both = await shop.preview(second)
  assert.equal(both.amountFen, 8400)
  await shop.collect(first, 3)
  await assert.rejects(shop.confirm(second, both, 'old'), { status: 409 })
  await assert.rejects(shop.preview(first), { status: 409 })
  assert.equal((await guest.orderInfo(second)).order.is_payed, 0)
  const remaining = await shop.preview(second)
  assert.deepEqual(remaining.orderIds, [second])
  assert.equal(remaining.amountFen, 5600)
  const receipt = await shop.confirm(second, remaining, 'remaining')
  assert.deepEqual([receipt.amountFen, receipt.payMethod], [5600, 3])
})

test('微信支付占用中的餐单不能现场收款，关单后可以逐单收款，历史渠道记录仍阻止合结', async () => {
  const { shop, guest, place } = await setup()
  const id = await place('wechat')
  await shop.receive([id])
  await guest.payMethod(id, 2)
  const ticket = await guest.payment.jsapi(id)
  await assert.rejects(guest.payMethod(id, 1), { status: 409 })
  await assert.rejects(shop.collect(id, 1), { status: 409 })
  assert.equal((await guest.payment.close(id, ticket.pay_id)).trade_state, 'CLOSED')
  await guest.payMethod(id, 1)
  await assert.rejects(shop.preview(id), { status: 409 })
  assert.deepEqual(await shop.collect(id, 1), ok)
  assert.equal((await guest.orderInfo(id)).order.is_payed, 1)
})

test('分店服务端校验归属、CSRF、操作方法及批量编号，不能用参数指定咖啡店权限', async () => {
  const { shop, guest, place, login, token, storage } = await setup()
  const id = await place('private')
  const request = {
    method: 'POST',
    path: orders + 'orderReceiveConfirm',
    contentType: form,
    body: 'orderlist=' + id,
    authorization: 'Bearer ' + token,
  }
  assert.equal((await dispatch('subbranch', request, storage)).status, 403)
  assert.equal((await dispatch('subbranch', { ...request, method: 'GET' }, storage)).status, 405)
  for (const [scope, name] of [
    ['admin', 'suchuan.ops'],
    ['subbranch', 'jinhua.chen'],
  ] as const) {
    const { token: other } = await login(scope, name)
    const authorization = 'Bearer ' + other
    const read = { method: 'GET', path: orders + 'getOrderDetail?order_id=' + id, authorization }
    assert.equal((await dispatch(scope, read, storage)).status, 403)
    const post = {
      ...request,
      authorization,
      csrf: 'mock-csrf-' + scope,
      body: request.body + '&e_id=demo-cafe&subbranch_id=' + branch,
    }
    assert.equal((await dispatch(scope, post, storage)).status, 403)
  }
  await assert.rejects(shop.receive([id, 'absent']), { status: 404 })
  await assert.rejects(shop.receive([id, '']), { status: 400 })
  await assert.rejects(shop.receive(Array(101).fill(id)), { status: 400 })
  assert.equal((await guest.orderInfo(id)).order.receive_status, 0)
  await guest.cancelOrder(id)
  assert.equal((await shop.newCount()).newordernumber, 0)
  assert.deepEqual(await shop.list(), { total: 0, rows: [] })
  await assert.rejects(shop.detail(id), { status: 404 })
  await assert.rejects(shop.receive([id]), { status: 404 })
})

test('合结确认只接受表单与有效请求键，伪造指纹不得产生实收', async () => {
  const { shop, guest, place, token, storage } = await setup()
  const id = await place('verify')
  await guest.payMethod(id, 1)
  await shop.receive([id])
  const bill = await shop.preview(id)
  const fields = { order_id: id, pay_method: '1', fingerprint: bill.fingerprint }
  const request = {
    method: 'POST',
    path: bills + 'confirm',
    authorization: 'Bearer ' + token,
    csrf: 'mock-csrf-subbranch',
    body: new URLSearchParams(fields).toString(),
    contentType: form,
  }
  const post = (overrides: Partial<Parameters<typeof dispatch>[1]>) =>
    dispatch('subbranch', { ...request, ...overrides }, storage)
  assert.equal((await post({})).status, 400)
  assert.equal((await post({ idempotencyKey: 'a'.repeat(65) })).status, 400)
  const json = {
    idempotencyKey: 'verify',
    contentType: 'application/json',
    body: JSON.stringify(fields),
  }
  assert.equal((await post(json)).status, 415)
  const forged = { ...bill, fingerprint: bill.fingerprint.replace(/./, (c) => (c === '0' ? '1' : '0')) }
  await assert.rejects(shop.confirm(id, forged, 'verify'), { status: 409 })
  assert.equal((await guest.orderInfo(id)).order.is_payed, 0)
  assert.equal(sharedLedger(storage).snapshot().meals!.bills?.length ?? 0, 0)
})

// CateBillMysqlTest.singleOrderAndBillCannotBothClaimTheSameOrder
test('单笔和整餐同时收第一轮，只能一方成功，另一方收到冲突且不产生部分合结', async () => {
  const { shop, guest, place, storage } = await setup()
  const first = await place('first')
  await guest.payMethod(first, 1)
  await shop.receive([first])
  const second = await place('second')
  await guest.payMethod(second, 1)
  await shop.receive([second])
  const bill = await shop.preview(first)
  const [all, single] = await Promise.allSettled([
    shop.confirm(first, bill, 'together'),
    shop.collect(first, 1),
  ])
  assert.notEqual(all.status, single.status)
  const together = all.status === 'fulfilled'
  const conflict = together ? single : all
  if (conflict.status !== 'rejected') assert.fail('并发收款缺少冲突响应')
  assert.equal(conflict.reason.status, 409)
  const saved = sharedLedger(storage).snapshot().meals!
  assert.equal(saved.bills?.length ?? 0, together ? 1 : 0)
  assert.equal(saved.events?.filter((e) => e.eventType === 'CASH_PAID').length, together ? 2 : 1)
  assert.deepEqual(
    saved.orders.map((r) => r.payIndeed),
    [28, together ? 28 : 0],
  )
})
