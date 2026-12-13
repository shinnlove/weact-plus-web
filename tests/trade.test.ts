import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import Ajv from 'ajv'
import { parse } from 'yaml'
import type { AxiosAdapter } from 'axios'
import { tradeClient, postageClient, type Mode } from '@weact/api'
import { dispatch, type MockScope } from '../packages/mocks/src'
import { createMockApi } from '../packages/mocks/src/engine'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { saveAddress } from '../packages/mocks/src/addresses'
import { customerId } from '../packages/mocks/src/mall'
import { MemoryStorage } from './memory'

const contract = parse(readFileSync('contracts/checkout.yaml', 'utf8'), {
  merge: true,
  maxAliasCount: 2000,
})
const ajv = new Ajv({ strict: false, coerceTypes: true })
const validate = (schema: object, data: unknown) => {
  const check = ajv.compile({ ...schema, components: contract.components })
  assert.ok(check(data), ajv.errorsText(check.errors))
}
const token = 'Bearer wemall-demo'
const store = 'jinhua'
const coat = 'SC-26103',
  sku = coat + '-OT-M'
const jeans = 'SC-26086'
const pickup = { deliveryType: 1 as const, receivePersonName: '演示', receiveMobile: '13900000000' }
const demoAddress = {
  province: '浙江省',
  city: '金华市',
  district: '示例区',
  detail: '演示路1号',
  receiver: '示例',
  phone: '13900000000',
  isDefault: true,
}
const line = (row: { cart_id: string; amount: number }) => ({ cartid: row.cart_id, amount: row.amount })
function setup() {
  const storage = new MemoryStorage()
  const ledger = sharedLedger(storage)
  const db = ledger.snapshot()
  const address = saveAddress(db, customerId, demoAddress)[0]
  ledger.persist(db)
  const seen = new Set<string>()
  function adapter(scope: MockScope): AxiosAdapter {
    return async (config) => {
      const path = config.url!
      const method = config.method!
      const key = path.endsWith('/orderConfirm')
        ? path
        : path
            .split('?')[0]
            .replace(/^\/(Home|WeMall)\/(CartRequest|Cart|OrderRequest)\//, '/{mall}/$2/')
      const op = contract.paths[key]?.[method]
      assert.ok(op, method + ' ' + path)
      assert.ok(config.withCredentials)
      const csrf = config.headers.get('X-CSRF-Token')?.toString()
      const contentType = config.headers.get('Content-Type')?.toString().split(';')[0]
      if (method === 'post') {
        assert.equal(csrf, 'mock-csrf-' + scope)
        const body =
          contentType === 'application/json'
            ? JSON.parse(config.data)
            : Object.fromEntries(new URLSearchParams(config.data))
        const media = op.requestBody.content[contentType!]
        assert.ok(media, contentType)
        validate(media.schema, body)
      }
      const packet = await dispatch(
        scope,
        {
          method,
          path,
          csrf,
          contentType,
          body: config.data,
          authorization: config.headers.Authorization?.toString(),
        },
        storage,
      )
      assert.ok(op.responses[packet.status], JSON.stringify(packet.data))
      if (packet.status !== 200)
        throw Object.assign(new Error('HTTP ' + packet.status), { status: packet.status })
      validate(op.responses[200].content['application/json'].schema, structuredClone(packet.data))
      seen.add(op.operationId)
      return { ...packet, config, headers: {}, statusText: 'OK' }
    }
  }
  const trade = tradeClient({ token: () => 'wemall-demo', adapter: adapter('wemall') })
  async function admin() {
    const { token } = await createMockApi('admin', () => '', storage).login('suchuan.ops', 'weact123')
    return postageClient({ token: () => token, adapter: adapter('admin') })
  }
  return {
    trade,
    admin,
    storage,
    ledger,
    seen,
    express: { deliveryType: 0 as const, customerAddressId: address.id },
  }
}
test('Java CartAdditionVO 和 CheckoutForm，已有同规格累加，重报价不写入，下单按原请求重放', async () => {
  const { trade, ledger, express } = setup()
  const a = await trade.add(store, coat, sku, 1)
  const b = await trade.add(store, coat, sku, 2)
  assert.equal(a.cart_id, b.cart_id)
  assert.equal(b.amount, 3)
  const body = { ...express, items: [line(b)] }
  const price = { total_price: 3897, express_fee: 0, pay_indeed: 3897 }
  assert.deepEqual(await trade.quote(store, body), price)
  assert.deepEqual(await trade.quote(store, body), price)
  assert.equal((await trade.cart(store))[0].amount, 3)
  const commit = { ...body, requestId: 'checkout-01', payment: 3897, payType: 2 as const }
  await assert.rejects(trade.confirm(store, { ...commit, payment: 3896 }), { code: 10011 })
  const receipt = await trade.confirm(store, commit)
  assert.equal(receipt.order_id, receipt.oid)
  assert.deepEqual(await trade.confirm(store, commit), receipt)
  await assert.rejects(trade.confirm(store, { ...commit, specialMark: '不同留言' }), { code: 10011 })
  assert.equal((await trade.cart(store)).length, 0)
  assert.equal(ledger.snapshot().catalog[0].byStore.jinhua[1].stock, 5)
  assert.equal(ledger.snapshot().tradeRequests?.length, 1)
})
test('库存、数量变化、跨店、自提、地址归属、重复行和两种商城入口', async () => {
  const { trade, express } = setup()
  const a = await trade.add(store, coat, sku, 1)
  await assert.rejects(trade.add(store, coat, sku, 8), { code: 10006 })
  const b = await trade.add('hangzhou', coat, sku, 1)
  await assert.rejects(trade.quote(store, { ...express, items: [line(a), line(b)] }), { code: 10009 })
  await assert.rejects(trade.quote(store, { ...express, items: [line(a), line(a)] }), { code: 10009 })
  await assert.rejects(
    trade.quote(store, { ...express, items: [line(a)], customerAddressId: 'other' }),
    { code: 10004 },
  )
  await trade.update(store, a.cart_id, 2)
  await assert.rejects(trade.quote(store, { ...express, items: [line(a)] }), { code: 10010 })
  assert.equal(
    (await trade.quote(store, { ...pickup, items: [{ ...line(a), amount: 2 }] })).express_fee,
    0,
  )
  const c = await trade.add('online', coat, sku, 1)
  await assert.rejects(trade.quote(store, { ...express, items: [line(c)] }), { code: 10004 })
  const receipt = await trade.confirm('online', {
    ...express,
    items: [line(c)],
    requestId: 'home',
    payment: 1299,
    payType: 2,
  })
  assert.equal(receipt.pay_indeed, 1299)
  assert.equal((await trade.cart(store)).length, 1)
})
test('PostageManageService 完整表单、首重临界点、续重进位、免邮不累计、未覆盖地区、旧快照与全部操作', async () => {
  const { admin, trade, express, ledger, seen } = setup()
  const manager = await admin()
  assert.equal((await manager.list()).total, 1)
  const mode: Mode = {
    mode_name: '浙江测试',
    mode_id: '',
    mode_sort: -1,
    exp_company: '演示',
    first_weight: 0.6,
    added_weight: 0.5,
    status: 1,
    remark: '',
  }
  const fee = { detail_id: '', designated_area: '浙江省', first_fee: 4.5, added_fee: 1.2 }
  await assert.rejects(manager.save(mode, [fee, fee]), { status: 400 })
  assert.equal((await manager.list()).total, 1)
  const { mode_id } = await manager.save(mode, [fee])
  const [saved] = await manager.details(mode_id)
  const product = await trade.add(store, jeans, jeans + '-OT-M', 1)
  const free = await trade.add(store, coat, sku, 1)
  const body = { ...express, items: [line(product), line(free)] }
  assert.equal((await trade.delivery())[0].id, express.customerAddressId)
  assert.equal((await trade.quote(store, body)).express_fee, 4.5)
  await trade.update(store, product.cart_id, 2)
  body.items[0].amount = 2
  assert.equal((await trade.quote(store, body)).express_fee, 6.9)
  await manager.save({ ...mode, mode_id }, [{ ...saved, first_fee: 6 }])
  const quote = await trade.quote(store, body)
  assert.equal(quote.express_fee, 8.4)
  await trade.cart(store)
  const receipt = await trade.confirm(store, {
    ...body,
    requestId: 'postage',
    payment: quote.pay_indeed,
    payType: 2,
  })
  await manager.toggle(mode_id, false)
  await manager.remove(mode_id)
  assert.equal(ledger.snapshot().orders.find((o) => o.id === receipt.order_id)?.freight, 8.4)
  const row = await trade.add(store, jeans, jeans + '-OT-M', 1)
  await manager.toggle('sample', false)
  await assert.rejects(trade.quote(store, { ...express, items: [line(row)] }), { code: 10003 })
  assert.equal((await trade.quote(store, { ...pickup, items: [line(row)] })).express_fee, 0)
  await trade.remove(store, row.cart_id)
  const home = await trade.add('online', coat, sku, 1)
  await trade.confirm('online', {
    ...express,
    items: [line(home)],
    payment: 1299,
    payType: 2,
    requestId: 'home-11',
  })
  assert.equal(seen.size, Object.keys(contract.paths).length)
})
test('旧 SKU 报价与旧下单入口失效，身份、CSRF、表单媒体类型和 Java 业务错误分别处理', async () => {
  const { storage } = setup()
  const send = (path: string, body: object = {}, csrf = 'mock-csrf-wemall', authorization = token) =>
    dispatch(
      'wemall',
      {
        method: 'POST',
        path,
        authorization,
        body: JSON.stringify(body),
        csrf,
        contentType: 'application/json',
      },
      storage,
    )
  for (const path of ['/orders', '/quote']) assert.equal((await send(path)).status, 404)
  const path = '/WeMall/OrderRequest/quote'
  assert.equal((await send(path, {}, 'bad')).status, 403)
  assert.equal((await send(path, {}, '', 'Bearer admin')).status, 401)
  assert.equal((await send('/WeMall/CartRequest/addCart')).status, 415)
  const invalidPickup = await send(path, {
    ...pickup,
    items: [{ cartid: 'a', amount: 1 }],
    receiveMobile: '',
  })
  assert.equal((invalidPickup.data as { errCode: number }).errCode, 10006)
  const wrong = await send(path, { items: [{ skuId: sku, quantity: 1 }], deliveryType: 0 })
  assert.equal(wrong.status, 200)
  assert.deepEqual(wrong.data, { errCode: 10009, errMsg: '购物车项为空、重复或数量无效' })
  const request = contract.components.schemas.Confirm
  const ok = { ...pickup, requestId: 'self-01', payment: 1299, items: [{ cartid: 'c', amount: 1 }] }
  validate(request, ok)
  for (const patch of [
    { deliveryType: 0 },
    { items: [] },
    { items: [{ skuId: sku, quantity: 1 }] },
    { payment: -1 },
    { useCouponId: ['a', 'b'] },
    { guideId: 'fake' },
    { payable: 1 },
  ])
    assert.throws(() => validate(request, { ...ok, ...patch }))
})

test('复核 OperationsMysqlTest 的 3 × 0.8 kg 跨省算例及 Home 表单重放冲突', async () => {
  const { trade, admin, ledger } = setup()
  const db = ledger.snapshot()
  const p = db.catalog.find((p) => p.id === coat)!
  p.postage = 'template'
  p.weight = 0.8
  p.price = 20
  p.byStore.online.find((s) => s.id === sku)!.stock = 10
  const ids = ['江苏', '北京'].map(
    (province) => saveAddress(db, customerId, { ...demoAddress, province })[0].id,
  )
  ledger.persist(db)
  const manager = await admin()
  await manager.toggle('sample', false)
  await manager.save(
    {
      mode_id: '',
      mode_name: '地区计重',
      mode_sort: 0,
      exp_company: '演示',
      first_weight: 1,
      added_weight: 0.5,
      status: 1,
      remark: '',
    },
    [
      { detail_id: '', designated_area: '上海,江苏', first_fee: 7, added_fee: 2 },
      { detail_id: '', designated_area: '北京,河北', first_fee: 12, added_fee: 3 },
    ],
  )
  const items = [line(await trade.add('online', coat, sku, 3))]
  for (const [i, customerAddressId] of ids.entries()) {
    const amount = await trade.quote('online', { items, deliveryType: 0, customerAddressId })
    assert.deepEqual(amount, { total_price: 60, express_fee: i ? 21 : 13, pay_indeed: i ? 81 : 73 })
  }
  const form = {
    items,
    deliveryType: 0 as const,
    customerAddressId: ids[1],
    payment: 81,
    payType: 2 as const,
    requestId: 'home-retry',
  }
  const receipt = await trade.confirm('online', form)
  assert.deepEqual(await trade.confirm('online', form), receipt)
  await assert.rejects(trade.confirm('online', { ...form, payment: 80 }), { code: 10102 })
})

test('顾客、分店和只读账号无权维护总店邮费模板', async () => {
  const { storage, ledger } = setup()
  const before = ledger.snapshot().tariffs
  for (const [scope, name] of [
    ['subbranch', 'jinhua.chen'],
    ['admin', 'suchuan.read'],
    ['wemall', ''],
  ] as const) {
    const auth =
      scope === 'wemall'
        ? token
        : 'Bearer ' + (await createMockApi(scope, () => '', storage).login(name, 'weact123')).token
    const res = await dispatch(
      scope,
      {
        method: 'POST',
        path: '/Admin/OrderManageRequest/changeStatus',
        body: 'rowdata=sample&type=off',
        authorization: auth,
        csrf: 'mock-csrf-' + scope,
        contentType: 'application/x-www-form-urlencoded',
      },
      storage,
    )
    assert.equal(res.status, 403)
  }
  assert.deepEqual(ledger.snapshot().tariffs, before)
})
