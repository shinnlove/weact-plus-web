import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import Ajv, { type ValidateFunction } from 'ajv'
import { AxiosError, type AxiosAdapter } from 'axios'
import { parse } from 'yaml'
import { branchMealClient, cateringClient } from '@weact/api'
import {
  dispatch,
  readStaffMenu,
  readMealFacts,
  submitStaffMeal,
  returnMealLine,
  simulateMealBridge,
  type MockScope,
} from '../packages/mocks/src'
import { createMockApi } from '../packages/mocks/src/engine'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { MemoryStorage } from './memory'
import { readMealPage } from '../apps/subbranch/src/pages/mealQuery'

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
  const lineId = detail.rows[0].returnLineId
  assert.match(lineId!, /^[a-f0-9]{32}$/)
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
        returnLineId: lineId,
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
  const guestRows = (await guest.orderInfo(id)).rows
  assert.equal(guestRows[0].returnLineId, undefined)
  assert.deepEqual(
    guestRows.map((r) => ({ ...r, returnLineId: lineId })),
    detail.rows,
  )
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

// 用户确认的模拟行为。真实 MealCheckoutService 仍有待接限制。
test('首轮仍待接可直接追加，前后两次确认只建一个追加单，整单上齐不代替结账', async () => {
  const { shop, guest, place, trace } = await setup()
  const first = await place('round-1')
  await guest.payMethod(first, 1)
  assert.deepEqual(await shop.newCount(), { errCode: 0, newordernumber: 1 })
  await guest.setQuantity(branch, 'cafe-latte', 2, '热饮')
  const cart = await guest.cart(branch)
  const add = () => guest.confirmMeal(branch, table, cart.cartToken, 'round-2')
  const second = (await add()).data.newOrderId
  assert.equal((await shop.newCount()).newordernumber, 2)
  assert.deepEqual((await guest.cart(branch)).rows, [])
  await assert.rejects(shop.serve([first]), { status: 409 })
  assert.deepEqual(await shop.receive([first]), ok)
  assert.deepEqual(await shop.newCount(), { errCode: 0, newordernumber: 1 })
  assert.deepEqual(trace, [
    ['get', orders + 'checkNewOrder', {}],
    ['get', orders + 'checkNewOrder', {}],
    ['post', orders + 'sendAllConfirm', { orderlist: first }],
    ['post', orders + 'orderReceiveConfirm', { orderlist: first }],
    ['get', orders + 'checkNewOrder', {}],
  ])
  assert.equal((await guest.editOrderCheck(first)).errCode, 10000)
  await assert.rejects(guest.cancelOrder(first), { status: 409 })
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

test('连续两次追加均无需接单，付款时未上齐也从新用餐的第一轮开始，旧追加键不能串单', async () => {
  const { shop, guest, place } = await setup()
  const first = await place('open')
  const session = (await guest.historyOrders()).rows[0].session_id
  const key = 'extra.' + session + '.' + 'b'.repeat(24)
  await guest.setQuantity(branch, 'cafe-latte', 1, '温热')
  const cart = await guest.cart(branch)
  const extra = () => guest.confirmMeal(branch, table, cart.cartToken, key)
  const second = (await extra()).data.newOrderId
  const third = await place('third')
  const ids = [first, second, third]
  assert.equal((await shop.newCount()).newordernumber, 3)
  const history = (await guest.historyOrders()).rows
  assert.deepEqual(
    ids.map((id) => history.find((r) => r.order_id === id)?.round_no),
    [1, 2, 3],
  )
  assert.ok(history.every((r) => r.session_id === session))
  await shop.receive(ids)
  for (const id of ids) await guest.payMethod(id, 1)
  await shop.confirm(first, await shop.preview(first), 'pay')
  assert.equal((await extra()).data.newOrderId, second)
  await guest.setQuantity(branch, 'cafe-latte', 1, '少冰')
  const next = await guest.cart(branch)
  await assert.rejects(
    guest.confirmMeal(branch, table, next.cartToken, key.replace(/b$/, 'a')),
    /本次用餐已结束/,
  )
  assert.deepEqual(await guest.cart(branch), next)
  const fresh = (await guest.confirmMeal(branch, table, next.cartToken, 'fresh')).data.newOrderId
  const open = (await guest.historyOrders()).rows.find((r) => r.order_id === fresh)!
  assert.notEqual(open.session_id, session)
  assert.equal(open.round_no, 1)
  await guest.scanTable(branch, '8')
  await shop.serve(ids)
  const rows = (await shop.list()).rows
  assert.ok(
    rows.filter((r) => ids.includes(r.order_id)).every((r) => r.is_send && r.consume_table_id === table),
  )
  assert.equal(rows.find((r) => r.order_id === fresh)?.consume_table_id, '8')
})

test('分店按做法退一杯，重试、并发、串单与越权不多退，合结按剩余份数并使旧预览失效', async () => {
  const { shop, guest, place, token, storage, login } = await setup()
  await guest.setQuantity(branch, 'cafe-latte', 1, '热饮')
  const first = await place('first', 2)
  const second = await place('more')
  const before = (await shop.detail(first)).rows
  const lineId = before.find((r) => r.special_mark === '少冰')!.returnLineId!
  const otherId = before.find((r) => r.special_mark === '热饮')!.returnLineId!
  const input = {
    token,
    orderId: first,
    lineId,
    expectedAmount: 2,
    expectedTotalFen: 8400,
    quantity: 1,
    requestId: 'first-return',
  }
  const send = (change: Partial<typeof input> = {}) => returnMealLine({ ...input, ...change }, storage)
  for (const [scope, name] of [
    ['admin', 'suchuan.ops'],
    ['subbranch', 'jinhua.chen'],
  ] as const)
    await assert.rejects(send({ token: (await login(scope, name)).token }))
  await assert.rejects(send({ orderId: second }), { status: 409 })
  for (const quantity of [-1, 0, 0.5, 3]) await assert.rejects(send({ quantity }), { status: 400 })
  await assert.rejects(send({ expectedTotalFen: 5600 }), { status: 409 })
  await Promise.all([send(), send()])
  await assert.rejects(send({ lineId: otherId }), { status: 409 })
  await assert.rejects(send({ requestId: 'stale' }), { status: 409 })
  const receipt = await guest.orderInfo(first)
  assert.equal(receipt.order.total_price, 56)
  assert.equal(receipt.rows.find((r) => r.special_mark === '少冰')?.returnedAmount, 1)
  assert.equal(receipt.rows.find((r) => r.special_mark === '热饮')?.amount, 1)
  await shop.receive([first, second])
  await shop.serve([first, second])
  for (const id of [first, second]) await guest.payMethod(id, 1)
  const old = await shop.preview(second)
  assert.equal(old.amountFen, 8400)
  const race = await Promise.allSettled(
    ['r2', 'r3'].map((requestId) => send({ requestId, expectedAmount: 1, expectedTotalFen: 5600 })),
  )
  assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1)
  await assert.rejects(shop.confirm(second, old, 'old'), { status: 409 })
  const bill = await shop.preview(first)
  assert.equal(bill.amountFen, 5600)
  await shop.confirm(first, bill, 'done')
  await assert.rejects(send({ requestId: 'too-late', expectedAmount: 1, lineId: otherId }), {
    status: 409,
  })
  const state = sharedLedger(storage).snapshot().meals!
  assert.equal(state.returns?.length, 2)
  assert.equal(state.bills?.[0].items.length, 2)
  assert.ok(state.bills?.[0].items.every((i) => i.detailId !== lineId))
  assert.equal(state.orders[0].lines.find((l) => l.detailId === lineId)?.amount, 2)
})

test('整轮退完保留明细和其他待收轮次，未接撤销只将剩余数量放回餐车', async () => {
  const { shop, guest, place, token, storage } = await setup()
  const first = await place('open')
  const second = await place('more', 3)
  const remove = async (id: string, count: number) => {
    const row = (await shop.detail(id)).rows[0]
    await returnMealLine(
      {
        token,
        orderId: id,
        lineId: row.returnLineId!,
        expectedAmount: row.amount!,
        quantity: count,
        requestId: 'remove-' + id,
      },
      storage,
    )
  }
  await remove(first, 1)
  assert.equal((await shop.newCount()).newordernumber, 1)
  const info = await guest.orderInfo(first)
  assert.equal(info.order.fullyReturned, true)
  assert.equal(info.order.total_price, 0)
  assert.equal(info.order.is_payed, 0)
  assert.equal(info.rows[0].returnedAmount, 1)
  assert.equal(info.rows[0].amount, 0)
  await assert.rejects(shop.receive([first, second]), { status: 409 })
  assert.equal((await shop.detail(second)).order.receive_status, 0)
  await assert.rejects(guest.payMethod(first, 1), { status: 409 })
  await assert.rejects(guest.cancelOrder(first), { status: 409 })
  const third = await place('third')
  await remove(second, 2)
  await guest.cancelOrder(second)
  assert.equal((await guest.cart(branch)).rows[0].amount, 1)
  await shop.receive([third])
  await guest.payMethod(third, 1)
  const bill = await shop.preview(third)
  assert.deepEqual(bill.orderIds, [third])
  assert.equal(bill.amountFen, 2800)
  assert.equal((await shop.list()).rows.find((r) => r.order_id === third)?.round_no, 3)
})

test('微信凭据占用时不可退菜，到账未回查不把新菜挂到原单，查单后按第一轮下单', async () => {
  const { shop, guest, place, token, storage } = await setup()
  const first = await place('open')
  const line = (await shop.detail(first)).rows[0]
  const remove = () =>
    returnMealLine(
      {
        token,
        orderId: first,
        lineId: line.returnLineId!,
        expectedAmount: 1,
        quantity: 1,
        requestId: 'refund',
      },
      storage,
    )
  await guest.payMethod(first, 2)
  const ticket = await guest.payment.jsapi(first)
  await assert.rejects(remove(), { status: 409 })
  assert.equal((await shop.detail(first)).rows[0].returnLineId, undefined)
  await simulateMealBridge(ticket, storage)
  await assert.rejects(place('wait'), { status: 409 })
  await guest.payment.query(first, ticket.pay_id)
  await assert.rejects(remove(), { status: 409 })
  const second = await place('next')
  assert.equal((await shop.list()).rows.find((r) => r.order_id === second)?.round_no, 1)
})

test('门店加菜和顾客自助共用同次用餐，店员不读写顾客餐车；全结后代点另开新单', async () => {
  const { guest, shop, storage, token, place } = await setup()
  const first = await place('first')
  await guest.setQuantity(branch, 'cafe-latte', 1, '半糖')
  const cart = await guest.cart(branch)
  const target = { token, orderId: first, mode: 'append' as const }
  const menu = await readStaffMenu(target, storage)
  assert.equal(menu.tableId, table)
  const americano = menu.dishes.find((d) => d.name === '美式咖啡')!
  const item = {
    dishId: americano.dishId,
    unitPrice: americano.unitPrice,
    amount: 1,
    specialMark: '少冰',
  }
  const request = {
    ...target,
    tableId: menu.tableId,
    items: [item, { ...item, specialMark: '热饮' }],
    requestId: 'staff-extra',
  }
  const [second, replayed] = await Promise.all([
    submitStaffMeal(request, storage),
    submitStaffMeal(request, storage),
  ])
  assert.deepEqual(second, replayed)
  assert.equal(second.roundNo, 2)
  assert.deepEqual(await guest.cart(branch), cart)
  const info = await guest.orderInfo(second.orderId)
  assert.equal(info.order.staffOrdered, true)
  assert.equal(info.order.total_price, 44)
  assert.deepEqual(info.rows.map((l) => l.special_mark).sort(), ['少冰', '热饮'])
  await assert.rejects(submitStaffMeal({ ...request, items: [item] }, storage), { status: 409 })
  const third = (await guest.confirmMeal(branch, table, cart.cartToken, 'third')).data.newOrderId
  const ids = [first, second.orderId, third]
  const list = await shop.list()
  assert.equal(new Set(list.rows.map((r) => r.session_id)).size, 1)
  assert.equal(list.rows.filter((r) => r.staffOrdered).length, 1)
  assert.ok(list.rows.every((r) => r.receive_status === 0))
  await shop.receive(ids)
  for (const id of ids) await guest.payMethod(id, 1)
  const old = await shop.preview(first)
  const fourth = await submitStaffMeal(
    { ...request, requestId: 'after-receive', items: [item] },
    storage,
  )
  await assert.rejects(shop.confirm(first, old, 'stale-bill'), { status: 409 })
  assert.equal(fourth.roundNo, 4)
  await shop.receive([fourth.orderId])
  await guest.payMethod(fourth.orderId, 1)
  const bill = await shop.preview(first)
  assert.equal(bill.amountFen, 12200)
  await shop.confirm(first, bill, 'settled')
  assert.deepEqual(await submitStaffMeal(request, storage), second)
  await assert.rejects(submitStaffMeal({ ...request, requestId: 'stale' }, storage), { status: 409 })
  const fresh = await submitStaffMeal({ ...request, mode: 'new', requestId: 'new' }, storage)
  assert.equal(fresh.roundNo, 1)
  const rows = (await guest.historyOrders()).rows
  assert.notEqual(rows.find((r) => r.order_id === fresh.orderId)?.session_id, list.rows[0].session_id)
  assert.equal(rows.filter((r) => r.is_payed).length, 4)
  await assert.rejects(readStaffMenu({ ...target, mode: 'new' }, storage), { status: 409 })
})

test('门店不能跨店代点，结账、换桌、价格和供应变化均在提交时复核', async () => {
  const { place, guest, token, storage, login } = await setup()
  const first = await place('order')
  const item = { dishId: 'cafe-latte', unitPrice: 28, amount: 1, specialMark: '' }
  const req = {
    token,
    orderId: first,
    mode: 'append' as const,
    tableId: table,
    items: [item],
    requestId: 'staff',
  }
  for (const [scope, name] of [
    ['admin', 'suchuan.ops'],
    ['subbranch', 'jinhua.chen'],
  ] as const) {
    const other = { ...req, token: (await login(scope, name)).token }
    await assert.rejects(readStaffMenu(other, storage))
    await assert.rejects(submitStaffMeal(other, storage))
  }
  await assert.rejects(submitStaffMeal({ ...req, orderId: 'missing' }, storage), { status: 404 })
  await assert.rejects(submitStaffMeal({ ...req, mode: 'new' }, storage), { status: 409 })
  for (const invalid of [
    { unitPrice: 0.01 },
    { amount: 0 },
    { amount: 1.1 },
    { amount: 1000 },
    { specialMark: '无'.repeat(256) },
    { dishId: 'made-up' },
  ])
    await assert.rejects(submitStaffMeal({ ...req, items: [{ ...item, ...invalid }] }, storage))
  await guest.scanTable(branch, '8')
  await assert.rejects(submitStaffMeal(req, storage), { status: 409 })
  const ledger = sharedLedger(storage)
  const db = ledger.snapshot()
  db.meals!.orders[0].memberLevel = 1
  ledger.persist(db)
  const current = await readStaffMenu(req, storage)
  assert.equal(current.dishes.find((d) => d.dishId === item.dishId)?.unitPrice, 26)
  await assert.rejects(submitStaffMeal({ ...req, tableId: '8' }, storage), { status: 409 })
  await submitStaffMeal({ ...req, tableId: '8', items: [{ ...item, unitPrice: 26 }] }, storage)
  const rows = (await guest.historyOrders()).rows
  assert.equal(rows.length, 2)
  assert.equal(rows.find((r) => r.staffOrdered)?.total_price, 26)
  assert.equal(rows.find((r) => r.order_id === first)?.total_price, 28)
})

test('203 张餐单跨越 Java 的 100 条上限，先按本店编号筛选，再按接单状态分页', async () => {
  const { shop, storage, place, trace } = await setup()
  await place('sample')
  const ledger = sharedLedger(storage)
  const db = ledger.snapshot()
  const source = db.meals!.orders[0]
  const rows = Array.from({ length: 203 }, (_, i) => ({
    ...source,
    orderId: 'r' + i,
    visualNumber: 'C+7-' + i,
    orderTime: source.orderTime - i * 1000,
    receiveStatus: i < 200 ? 1 : 0,
  }))
  db.meals!.orders = [
    ...rows,
    { ...source, visualNumber: 'C+7-hidden', branchId: 'other' },
    { ...source, visualNumber: 'C+7-unpaid', delivery: true },
    { ...source, visualNumber: 'C+7-deleted', deleted: true },
    { ...source, visualNumber: 'different' },
  ]
  ledger.persist(db)
  const query = { number: 'C+7-', filter: '0', page: 2, size: 2 } as const
  const last = await readMealPage(shop.list, query)
  assert.equal(last?.total, 3)
  assert.equal(last?.page, 2)
  assert.deepEqual(
    last?.rows.map((r) => r.order_id),
    ['r202'],
  )
  assert.deepEqual(
    trace,
    [1, 2, 3, 1, 2, 3].map((page) => [
      'get',
      orders + 'conditionSearchOrder',
      { page: String(page), rows: '100', searchcontent: query.number },
    ]),
  )
  await shop.receive(['r202'])
  const clamped = await readMealPage(shop.list, query)
  assert.equal(clamped?.total, 2)
  assert.equal(clamped?.page, 1)
  assert.deepEqual(
    clamped?.rows.map((r) => r.order_id),
    ['r200', 'r201'],
  )
  trace.length = 0
  const unfiltered = await readMealPage(shop.list, { ...query, filter: 'all', page: 1, number: '' })
  assert.equal(unfiltered?.total, 204)
  assert.deepEqual(trace, [['get', orders + 'read', { page: '1', rows: '2' }]])
})

test('翻页期间总数、接单状态变动会重查，重复主键和残缺页不产生假总数，失效请求及时停止', async () => {
  const { shop, place } = await setup()
  await place('sample')
  const [original] = (await shop.list()).rows
  const rows = Array.from({ length: 101 }, (_, i) => ({
    ...original,
    order_id: 'r' + i,
    receive_status: i === 100 ? 0 : 1,
  }))
  const query = { number: '', filter: '0', page: 1, size: 10 } as const
  const firstPage = rows.slice(0, 100)
  let iteration = 0
  const changed = await readMealPage(async (page) => {
    if (page === 1) iteration++
    return page === 1
      ? { total: 101, rows: firstPage }
      : { total: 101, rows: [{ ...rows[100], receive_status: iteration === 1 ? 0 : 1 }] }
  }, query)
  assert.equal(changed?.total, 0)
  assert.equal(iteration, 3)
  iteration = 0
  const contracted = await readMealPage(
    async () => (++iteration === 1 ? { total: 101, rows: firstPage } : { total: 0, rows: [] }),
    query,
  )
  assert.deepEqual(contracted, { page: 1, total: 0, rows: [] })
  await assert.rejects(
    readMealPage(
      async (page) => ({
        total: 101,
        rows: page === 1 ? firstPage : [firstPage[0]],
      }),
      query,
    ),
    /分页不完整/,
  )
  await assert.rejects(
    readMealPage(async () => ({ total: 100, rows: [] }), query),
    /分页不完整/,
  )
  let running = true
  const cancelled = await readMealPage(
    async () => {
      running = false
      return { total: 101, rows: firstPage }
    },
    query,
    () => running,
  )
  assert.equal(cancelled, undefined)
})

test('分店演示只补可见餐单的昵称及实付，缺失实付不回填总价且不改 HTTP 响应', async () => {
  const { shop, storage, place, token, login } = await setup()
  const id = await place('sample')
  const ledger = sharedLedger(storage)
  const db = ledger.snapshot()
  const r = db.meals!.orders[0]
  assert.deepEqual((await readMealFacts(token, [id], storage)).get(id), { nickname: '小岚', paid: 0 })
  r.isPayed = true
  r.payIndeed = 20
  db.meals!.orders.push(
    { ...r, orderId: 'unknown', userId: 'unknown', payIndeed: undefined },
    { ...r, orderId: 'other-store', branchId: 'other' },
    { ...r, orderId: 'other-tenant', tenantId: 'other' },
    { ...r, orderId: 'deleted', deleted: true },
    { ...r, orderId: 'delivery', delivery: true, isPayed: false },
  )
  ledger.persist(db)
  const facts = await readMealFacts(
    token,
    db.meals!.orders.map((o) => o.orderId),
    storage,
  )
  assert.equal(facts.size, 2)
  assert.deepEqual(facts.get(id), { nickname: '小岚', paid: 20 })
  assert.deepEqual(facts.get('unknown'), { nickname: undefined, paid: undefined })
  const result = (await shop.list()).rows.find((x) => x.order_id === id)!
  assert.equal(result.total_price, 28)
  assert.equal('pay_indeed' in result || 'nick_name' in result, false)
  const other = await login('subbranch', 'jinhua.chen')
  await assert.rejects(readMealFacts(other.token, [id], storage))
})
