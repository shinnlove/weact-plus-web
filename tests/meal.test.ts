import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import Ajv, { type ValidateFunction } from 'ajv'
import { AxiosError, type AxiosAdapter } from 'axios'
import { parse } from 'yaml'
import { cateringClient } from '@weact/api'
import { dispatch } from '../packages/mocks/src'
import { branchMenu } from '../packages/mocks/src/catering'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { mealRequest } from '../packages/mocks/src/meal'
import { MemoryStorage } from './memory'

const branch = 'cafe-jinhua'
const latte = 'cafe-latte'
const csrf = 'mock-csrf-cateindustry'
const authorization = 'Bearer cateindustry-demo'
const form = 'application/x-www-form-urlencoded'
const ok = { errCode: 0, errMsg: 'ok' }
const status = '/auth/status'
const view = '/CateIndustry/CateCart/myCateCart'
const update = '/CateIndustry/MenuView/updateCateNumber'
const remove = '/CateIndustry/MenuView/removeCateOrder'
const clear = '/CateIndustry/CateCart/clearCateCart'
const scan = '/CateIndustry/MenuView/checkScanTable'
const confirm = '/CateIndustry/CateOrder/orderConfirm'
const contract = parse(readFileSync('contracts/meal.yaml', 'utf8'), { merge: true })
const schemas = new Ajv({ strict: false, coerceTypes: true })
const validators = new Map<object, ValidateFunction>()
function verify(schema: object, value: unknown) {
  let validate = validators.get(schema)
  if (!validate) {
    validate = schemas.compile({ ...schema, components: contract.components })
    validators.set(schema, validate)
  }
  assert.ok(validate(structuredClone(value)), schemas.errorsText(validate.errors))
}

// 与 MealCartService.fingerprint 的 BigEndian 长度前缀独立对照，单位是 UTF-8 字节。
function fingerprint(...fields: string[]) {
  const hash = createHash('sha256')
  for (const value of ['demo-cafe', 'cafe-guest', branch, ...fields]) {
    const size = Buffer.alloc(4)
    size.writeUInt32BE(Buffer.byteLength(value))
    hash.update(size).update(value)
  }
  return hash.digest('hex')
}

function setup() {
  const storage = new MemoryStorage()
  const ledger = sharedLedger(storage)
  const trace: [string, string, Record<string, string>, string?][] = []
  const adapter: AxiosAdapter = async (config) => {
    const method = config.method!
    const [path, query] = config.url!.split('?')
    const action = contract.paths[path]?.[method]
    assert.ok(action, method + ' ' + path)
    assert.equal(config.withCredentials, true)
    assert.equal(config.headers.get('Accept'), 'application/json')
    assert.equal(config.headers.get('Authorization'), authorization)
    const idempotencyKey = config.headers.get('Idempotency-Key')?.toString()
    const token = config.headers.get('X-CSRF-Token')?.toString()
    const contentType = config.headers.get('Content-Type')?.toString().split(';')[0]
    const params = new URLSearchParams(method === 'post' ? config.data : query)
    const fields = Object.fromEntries(params)
    assert.equal(params.size, Object.keys(fields).length, '同名表单参数不应重复发送')
    if (method === 'post') {
      assert.equal(query, undefined)
      assert.equal(token, csrf)
      assert.equal(contentType, form)
      assert.equal(trace.at(-1)?.[1], status)
      assert.equal(Boolean(idempotencyKey), path === confirm)
      verify(action.requestBody.content[form].schema, fields)
    } else {
      assert.equal(token, undefined)
      assert.equal(config.data, undefined)
    }
    trace.push([method, path, fields, idempotencyKey])
    const packet = await dispatch(
      'cateindustry',
      {
        method,
        path: config.url!,
        csrf: token,
        authorization,
        contentType,
        body: config.data,
        idempotencyKey,
      },
      storage,
    )
    const response = { ...packet, config, headers: {}, statusText: String(packet.status) }
    assert.ok(action.responses[packet.status], path + ' HTTP ' + packet.status)
    if (packet.status !== 200)
      throw new AxiosError<unknown>('Mock HTTP error', undefined, config, undefined, response)
    verify(action.responses[200].content['application/json'].schema, packet.data)
    return response
  }
  const client = cateringClient({ token: () => 'cateindustry-demo', adapter })
  const send = (
    path: string,
    fields: Record<string, string>,
    headers: Partial<Parameters<typeof dispatch>[1]> = {},
  ) =>
    dispatch(
      'cateindustry',
      {
        method: 'POST',
        path,
        authorization,
        csrf,
        contentType: form,
        body: new URLSearchParams(fields).toString(),
        ...headers,
      },
      storage,
    )
  const shop = (op: string, fields: Record<string, string>) => {
    const db = ledger.snapshot()
    branchMenu(db, op, fields, branch)
    ledger.persist(db)
  }
  return { client, trace, send, storage, shop, ledger }
}

test('顾客会话、桌号、餐车与堂食下单按 Controller 发送表单，数量响应、裸餐车与确认响应分开解析', async () => {
  const { client, trace } = setup()
  assert.deepEqual(await client.session(), {
    authenticated: true,
    role: 'CUSTOMER',
    tenantId: 'demo-cafe',
    userId: 'cafe-guest',
    branchId: null,
    csrfToken: csrf,
  })
  assert.deepEqual(await client.cart(branch), {
    rows: [],
    cartToken: fingerprint(),
    selectedTableId: '',
  })
  assert.deepEqual(await client.scanTable(branch, 'A+2'), ok)
  const mark = '少冰 & 牛奶+糖'
  assert.deepEqual(await client.setQuantity(branch, latte, 1, mark), { code: 0 })
  assert.deepEqual(await client.removeLast(branch, latte, mark), { code: 0 })
  assert.deepEqual((await client.cart(branch)).rows, [])
  await client.setQuantity(branch, latte, 2)
  assert.deepEqual(await client.clearCart(branch), ok)
  assert.deepEqual((await client.cart(branch)).rows, [])
  await client.setQuantity(branch, latte, 2, mark)
  const cart = await client.cart(branch)
  const id = cart.rows[0].cart_id
  assert.ok(id)
  assert.deepEqual(cart, {
    selectedTableId: 'A+2',
    cartToken: fingerprint(id, latte, '拿铁咖啡', '杯', mark, '2', '28.00'),
    rows: [
      {
        cart_id: id,
        cate_id: latte,
        cate_name: '拿铁咖啡',
        unit_name: '杯',
        price: 28,
        member_price: 26,
        unit_price: 28,
        amount: 2,
        special_mark: mark,
        available: true,
      },
    ],
  })
  const saved = await client.confirmMeal(branch, cart.selectedTableId, cart.cartToken, 'round-1')
  assert.ok(saved.data.newOrderId)
  assert.deepEqual(saved, { ...ok, data: { newOrderId: saved.data.newOrderId } })
  const store = { subbranch_id: branch }
  const line = { ...store, dishid: latte, special_mark: mark }
  assert.deepEqual(trace[0], ['get', status, {}, undefined])
  assert.deepEqual(trace[1], ['get', view, store, undefined])
  assert.deepEqual(
    trace.filter(([verb]) => verb === 'post'),
    [
      ['post', scan, { ...store, table_id: 'A+2' }, undefined],
      ['post', update, { ...line, o2uNum: '1' }, undefined],
      ['post', remove, line, undefined],
      ['post', update, { ...line, o2uNum: '2', special_mark: '' }, undefined],
      ['post', clear, store, undefined],
      ['post', update, { ...line, o2uNum: '2' }, undefined],
      ['post', confirm, { ...store, table_id: 'A+2', cart_token: cart.cartToken }, 'round-1'],
    ],
  )
})

test('同菜按去空格后的做法分行并覆盖总份数，减末份不删多件，清车隔离本店', async () => {
  const { client, send } = setup()
  await client.setQuantity(branch, latte, 1, '少冰')
  await client.setQuantity(branch, latte, 2, ' 少冰 ')
  await client.setQuantity(branch, latte, 1, '热饮')
  const rows = async () => (await client.cart(branch)).rows.map((r) => [r.special_mark, r.amount]).sort()
  assert.deepEqual(await rows(), [
    ['少冰', 2],
    ['热饮', 1],
  ])
  await client.removeLast(branch, latte, '少冰')
  await client.removeLast(branch, latte, '热饮')
  await client.removeLast(branch, latte, '热饮')
  await client.clearCart('other')
  assert.equal((await send(clear, { subbranch_id: '' })).status, 200)
  assert.deepEqual(await rows(), [['少冰', 2]])
  assert.deepEqual((await client.cart('other')).rows, [])
  await assert.rejects(client.setQuantity('other', latte, 1), { status: 409 })
  await assert.rejects(client.setQuantity(branch, 'unknown', 1), { status: 409 })
  await client.setQuantity(branch, latte, 999, '少冰')
  assert.deepEqual(await rows(), [['少冰', 999]])
  await client.setQuantity(branch, latte, 0, '少冰')
  assert.deepEqual(await rows(), [])
})

test('会话、CSRF、桌号、数量、做法、幂等键和报价凭证的异常请求不会写单', async () => {
  const { client, storage, send } = setup()
  const session = await dispatch('cateindustry', { method: 'GET', path: status }, storage)
  assert.equal(session.status, 200)
  assert.equal((session.data as { authenticated: boolean }).authenticated, false)
  const path = view + '?subbranch_id=' + branch
  assert.equal((await dispatch('cateindustry', { method: 'GET', path }, storage)).status, 401)
  const row = { subbranch_id: branch, dishid: latte, o2uNum: '1', special_mark: '' }
  assert.equal((await send(update, row, { authorization: '' })).status, 401)
  assert.equal((await send(update, row, { csrf: '' })).status, 403)
  assert.equal(
    (await send(update, row, { contentType: 'application/json', body: JSON.stringify(row) })).status,
    400,
  )
  for (const value of ['-1', '1.5', '1000', ''])
    assert.equal((await send(update, { ...row, o2uNum: value })).status, 400)
  for (const fields of [{ dishid: '' }, { dishid: 'x'.repeat(33) }, { special_mark: '冰'.repeat(256) }])
    assert.equal((await send(update, { ...row, ...fields })).status, 400)
  for (const table_id of ['', 'x'.repeat(33)])
    assert.equal((await send(scan, { subbranch_id: branch, table_id })).status, 400)
  assert.equal((await send(scan, { subbranch_id: 'other', table_id: 'B' })).status, 404)
  const empty = await client.cart(branch)
  assert.deepEqual(empty.rows, [])
  await assert.rejects(client.confirmMeal(branch, '', empty.cartToken, 'empty'), { status: 409 })
  await client.setQuantity(branch, latte, 1)
  const cart = await client.cart(branch)
  const fields = { subbranch_id: branch, table_id: 'A', cart_token: cart.cartToken }
  for (const idempotencyKey of [undefined, '', 'a b', 'x'.repeat(65)])
    assert.equal((await send(confirm, fields, { idempotencyKey })).status, 400)
  const invalidFields: Record<string, string>[] = [
    { cart_token: 'A'.repeat(64) },
    { cart_token: 'a'.repeat(63) },
    { send_address: '另一处' },
    { table_id: 'A ' },
  ]
  for (const extra of invalidFields)
    assert.equal(
      (await send(confirm, { ...fields, ...extra }, { idempotencyKey: 'invalid' })).status,
      400,
    )
  // Java 的空指纹仅对应旧无门店餐车，不能消耗当前分店的行。
  await assert.rejects(client.confirmMeal(branch, 'A', '', 'legacy'), /报价/)
  assert.equal(
    (await send(confirm, { ...fields, cart_token: '' }, { idempotencyKey: 'legacy' })).status,
    409,
  )
  assert.deepEqual(await client.cart(branch), cart)
})

// OperationsMysqlTest.checkoutRevalidatesTheQuoteAndRestoresTheOriginalStoreAndRecipes
test('旧价、临时沽清及改量阻止提交，重放成功订单时保留下一轮餐车和原单快照', async () => {
  const { client, shop, ledger, send } = setup()
  await client.setQuantity(branch, latte, 2, '少冰')
  await client.setQuantity(branch, latte, 1, '热饮')
  const old = await client.cart(branch)
  const submit = (token: string) => client.confirmMeal(branch, 'A1', token, 'retry-1')
  const dish = {
    dishId: latte,
    categoryId: 'cafe-espresso',
    name: '拿铁咖啡',
    dishType: '1',
    unitName: '杯',
    price: '24.50',
    memberPrice: '23',
  }
  shop('dish', dish)
  await assert.rejects(submit(old.cartToken), { status: 409 })
  const current = await client.cart(branch)
  assert.notEqual(current.cartToken, old.cartToken)
  assert.equal(current.rows[0].unit_price, 24.5)
  shop('supply', { dishId: latte, soldOut: 'true' })
  assert.ok((await client.cart(branch)).rows.every((row) => !row.available))
  await assert.rejects(submit(current.cartToken), { status: 409 })
  await assert.rejects(client.setQuantity(branch, latte, 3, '少冰'), { status: 409 })
  assert.equal(ledger.snapshot().meals?.orders.length ?? 0, 0)
  assert.equal((await client.cart(branch)).rows.length, 2)
  shop('supply', { dishId: latte, soldOut: 'false' })
  await client.setQuantity(branch, latte, 3, '少冰')
  await assert.rejects(submit(current.cartToken), { status: 409 })
  await client.setQuantity(branch, latte, 2, '少冰')
  // 两个标签使用同一份报价与请求键并发重试时，只能返回一个餐单号。
  const twice = () =>
    send(
      confirm,
      { subbranch_id: branch, table_id: 'A1', cart_token: current.cartToken },
      { idempotencyKey: 'retry-1' },
    )
  const [left, right] = await Promise.all([twice(), twice()])
  assert.equal(left.status, 200)
  assert.deepEqual(left, right)
  const receipt = await submit(current.cartToken)
  assert.deepEqual(left.data, receipt)
  assert.deepEqual((await client.cart(branch)).rows, [])
  shop('dish', { ...dish, price: '31', name: '新拿铁' })
  await client.setQuantity(branch, latte, 3, '少冰')
  const next = await client.cart(branch)
  assert.deepEqual(await submit(current.cartToken), receipt)
  await assert.rejects(submit(next.cartToken), { status: 409 })
  await assert.rejects(client.confirmMeal('other', 'A1', current.cartToken, 'retry-1'), { status: 409 })
  await assert.rejects(client.confirmMeal(branch, 'A2', current.cartToken, 'retry-1'), { status: 409 })
  assert.deepEqual(await client.cart(branch), next)
  const { orders } = ledger.snapshot().meals!
  assert.equal(orders.length, 1)
  assert.equal(orders[0].orderId, receipt.data.newOrderId)
  assert.equal(orders[0].total, 73.5)
  assert.deepEqual(
    orders[0].lines.map((l) => [l.specialMark, l.amount, l.price, l.name, l.unitName]).sort(),
    [
      ['少冰', 2, 24.5, '拿铁咖啡', '杯'],
      ['热饮', 1, 24.5, '拿铁咖啡', '杯'],
    ],
  )
  const added = await client.confirmMeal(branch, 'A1', next.cartToken, 'retry-2')
  assert.notEqual(added.data.newOrderId, receipt.data.newOrderId)
  const rounds = ledger.snapshot().meals!.orders
  assert.equal(rounds.length, 2)
  assert.equal(rounds[1].sessionId, orders[0].sessionId)
  assert.equal(rounds[1].lines[0].price, 31)
  assert.equal(rounds[0].total, 73.5)
})

test('停业、下架和沽清分别拦截成交，停售行可移除，禁止仅提交可售部分', async () => {
  const { client, shop, ledger } = setup()
  await client.setQuantity(branch, latte, 2)
  await client.setQuantity(branch, 'cafe-morning', 1)
  const initial = await client.cart(branch)
  shop('shelf', { dishId: latte, onShelf: 'false' })
  await assert.rejects(client.confirmMeal(branch, '', initial.cartToken, 'off-shelf'), { status: 409 })
  shop('shelf', { dishId: latte, onShelf: 'true' })
  const db = ledger.snapshot()
  db.catering!.open = false
  ledger.persist(db)
  await assert.rejects(client.scanTable(branch, 'A2'), { status: 404 })
  await assert.rejects(client.confirmMeal(branch, '', initial.cartToken, 'closed'), { status: 409 })
  db.catering!.open = true
  ledger.persist(db)
  shop('supply', { dishId: latte, soldOut: 'true' })
  const cart = await client.cart(branch)
  assert.equal(cart.rows.length, 2)
  assert.equal(cart.rows.find((row) => row.cate_id === latte)?.available, false)
  await assert.rejects(client.confirmMeal(branch, '', cart.cartToken, 'partial'), { status: 409 })
  await client.setQuantity(branch, latte, 0)
  const remaining = await client.cart(branch)
  assert.deepEqual(
    remaining.rows.map((row) => row.cate_id),
    ['cafe-morning'],
  )
  assert.ok((await client.confirmMeal(branch, '', remaining.cartToken, 'remaining')).data.newOrderId)
})

// DiningSessionMysqlTest.movesOnlyPendingRoundsAndKeepsOriginalTables
test('扫码选择有效期 30 分钟，换桌需要明确确认，同次用餐只移动待上齐轮次', async () => {
  const { client, ledger } = setup()
  await client.setQuantity(branch, latte, 1)
  const first = await client.cart(branch)
  const before = Date.now()
  await client.scanTable(branch, '7')
  const selection = ledger.snapshot().meals!.selections[0]
  assert.ok(selection.expiresAt >= before + 1800000 && selection.expiresAt <= Date.now() + 1800000)
  assert.equal((await client.cart(branch)).selectedTableId, '7')
  await assert.rejects(client.confirmMeal(branch, '', first.cartToken, 'round-1'), { status: 409 })
  await client.confirmMeal(branch, '7', first.cartToken, 'round-1')
  const db = ledger.snapshot()
  const meal = db.meals!
  // 门店已接单、未收款且整单上齐。过期的是设备上的选择，用餐记录仍未结束。
  meal.orders[0].receiveStatus = 1
  meal.orders[0].isSend = true
  meal.selections[0].expiresAt = Date.now() - 1
  ledger.persist(db)
  await client.setQuantity(branch, latte, 1, '热饮')
  const second = await client.cart(branch)
  assert.equal(second.selectedTableId, '')
  await assert.rejects(client.confirmMeal(branch, '3', second.cartToken, 'round-2'), { status: 409 })
  await client.confirmMeal(branch, '', second.cartToken, 'round-2')
  const rounds = ledger.snapshot().meals!.orders
  assert.deepEqual(
    rounds.map((order) => [order.roundNo, order.tableId]),
    [
      [1, '7'],
      [2, '7'],
    ],
  )
  assert.ok(rounds[0].sessionId)
  assert.equal(rounds[1].sessionId, rounds[0].sessionId)
  await client.scanTable(branch, '3')
  const moved = ledger.snapshot().meals!
  assert.deepEqual(
    moved.orders.map((order) => order.tableId),
    ['7', '3'],
  )
  await client.scanTable(branch, '3')
  assert.equal(ledger.snapshot().meals!.moves.length, moved.moves.length)
  assert.equal((await client.cart(branch)).selectedTableId, '3')
})

// 仅在 Mock 服务端替换会话。客户端不能自行声明会员等级、顾客号或设备号。
test('本人跨设备共享餐车但不共享扫码结果，会员价由身份决定，其他顾客与企业互相隔离', async () => {
  const { client, ledger } = setup()
  await client.scanTable(branch, 'A2')
  await client.setQuantity(branch, latte, 1)
  await client.setQuantity(branch, 'cafe-morning', 1)
  const guest = await client.cart(branch)
  const db = ledger.snapshot()
  const actor = { tenantId: 'demo-cafe', userId: 'cafe-guest', deviceId: 'cafe-device', memberLevel: 0 }
  async function cartFor(changes: Partial<typeof actor>) {
    const response = await mealRequest(
      db,
      { ...actor, ...changes },
      view,
      new URLSearchParams({ subbranch_id: branch }),
      '',
    )
    assert.ok('rows' in response)
    return response
  }
  const otherDevice = await cartFor({ deviceId: 'other-device' })
  assert.deepEqual(otherDevice, { ...guest, selectedTableId: '' })
  const member = await cartFor({ memberLevel: 1 })
  assert.notEqual(member.cartToken, guest.cartToken)
  assert.deepEqual(
    member.rows.map((row) => [row.cate_id, row.unit_price]),
    [
      [latte, 26],
      ['cafe-morning', 22],
    ],
  )
  for (const account of [{ userId: 'guest-b' }, { tenantId: 'other' }]) {
    const isolated = await cartFor(account)
    assert.equal(isolated.selectedTableId, '')
    assert.deepEqual(isolated.rows, [])
  }
})

test('另一页换号后，拿到新 CSRF 也不能把旧顾客餐车数量写给新顾客', async () => {
  for (const change of [{ userId: 'other' }, { tenantId: 'elsewhere' }, { role: 'BRANCH' }]) {
    const paths: string[] = []
    const adapter: AxiosAdapter = async (config) => {
      paths.push(config.url!)
      return {
        config,
        status: 200,
        statusText: 'OK',
        headers: {},
        data: {
          authenticated: true,
          userId: 'cafe-guest',
          tenantId: 'demo-cafe',
          role: 'CUSTOMER',
          branchId: null,
          csrfToken: 't' + paths.length,
          ...(paths.length > 1 ? change : {}),
        },
      }
    }
    const api = cateringClient({ token: () => 'cateindustry-demo', adapter })
    await api.session()
    await assert.rejects(api.setQuantity(branch, latte, 3), /账号已变更/)
    assert.deepEqual(paths, ['/auth/status', '/auth/status'])
  }
})
