import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import Ajv from 'ajv'
import { parse } from 'yaml'
import { AxiosError, type AxiosAdapter } from 'axios'
import { cateringClient } from '@weact/api'
import { dispatch, simulateMealBridge } from '../packages/mocks/src'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { MemoryStorage } from './memory'

const spec = parse(readFileSync('contracts/meal-payment.yaml', 'utf8'))
const ajv = new Ajv({ strict: false })
const validateTicket = ajv.compile({ ...spec.components.schemas.Ticket, components: spec.components })
const validateTrade = ajv.compile({ ...spec.components.schemas.Trade, components: spec.components })
const scope = 'cateindustry'
const store = 'cafe-jinhua'
async function setup() {
  const storage = new MemoryStorage()
  const ledger = sharedLedger(storage)
  const trace: { method: string; path: string; body?: string }[] = []
  const adapter: AxiosAdapter = async (config) => {
    const path = config.url!
    const method = config.method!.toUpperCase()
    const csrf = config.headers.get('X-CSRF-Token')?.toString()
    if (method === 'POST') assert.equal(csrf, 'mock-csrf-cateindustry')
    assert.equal(config.withCredentials, true)
    trace.push({ method, path, body: config.data })
    const response = {
      ...(await dispatch(
        scope,
        {
          method,
          path,
          csrf,
          authorization: config.headers.get('Authorization')?.toString(),
          contentType: config.headers.get('Content-Type')?.toString(),
          idempotencyKey: config.headers.get('Idempotency-Key')?.toString(),
          body: config.data,
        },
        storage,
      )),
      headers: {},
      config,
      statusText: '',
    }
    if (path.startsWith('/wechat/cate/pay/')) {
      const route = path.split('?')[0].replace(/(\/pay\/)[^/]+/, '$1{orderId}')
      const operation = spec.paths[route]?.[method.toLowerCase()]
      assert.ok(operation?.responses[response.status], method + ' ' + path + ' HTTP ' + response.status)
      assert.equal(config.headers.get('Authorization'), 'Bearer cateindustry-demo')
      assert.equal(config.headers.get('Accept'), 'application/json')
      if (operation.requestBody) {
        assert.equal(
          config.headers.get('Content-Type')?.toString().split(';')[0],
          'application/x-www-form-urlencoded',
        )
        assert.deepEqual([...new URLSearchParams(config.data).keys()], ['pay_id'])
      } else assert.equal(config.data, undefined)
      if (response.status === 200) {
        const valid = route.endsWith('/JSAPI') ? validateTicket : validateTrade
        assert.ok(valid(response.data), ajv.errorsText(valid.errors))
      }
    }
    if (response.status >= 400)
      throw new AxiosError<unknown>('HTTP ' + response.status, undefined, config, undefined, response)
    return response
  }
  const client = cateringClient({ adapter, token: () => 'cateindustry-demo' })
  await client.session()
  await client.setQuantity(store, 'cafe-latte', 2, '少糖')
  const cart = await client.cart(store)
  const oid = (await client.confirmMeal(store, 'B5', cart.cartToken, 'order-one')).data.newOrderId
  return { client, oid, trace, storage, ledger, path: '/wechat/cate/pay/' + oid }
}

test('网页支付桥返回不直接入账。原号查单、并发关单与收款交错时以渠道结果为准', async () => {
  const { client, oid, trace, storage, ledger, path } = await setup()
  await assert.rejects(client.payment.jsapi(oid), /409/)
  await client.payMethod(oid, 2)
  const ticket = await client.payment.jsapi(oid)
  assert.deepEqual(trace.at(-1), { method: 'POST', path: path + '/JSAPI', body: undefined })
  assert.deepEqual(
    Object.keys(ticket).sort(),
    ['appId', 'nonceStr', 'package', 'paySign', 'pay_id', 'signType', 'timeStamp'].sort(),
  )
  assert.equal(ticket.pay_id, oid)
  assert.equal(ticket.signType, 'RSA')
  assert.match(ticket.package, /^prepay_id=.+$/)
  assert.equal((await client.payment.jsapi(oid)).pay_id, oid)
  assert.deepEqual(await client.payment.query(oid, ticket.pay_id), {
    order_id: oid,
    pay_id: oid,
    trade_state: 'NOTPAY',
  })
  assert.deepEqual(trace.at(-1), { method: 'GET', path: path + '?pay_id=' + oid, body: undefined })
  await assert.rejects(client.cancelOrder(oid), { status: 409 })
  await assert.rejects(client.payMethod(oid, 1), { status: 409 })
  await assert.rejects(simulateMealBridge({ ...ticket, paySign: 'bogus' }, storage), { status: 409 })
  assert.equal((await client.orderInfo(oid)).order.is_payed, 0)
  await simulateMealBridge(ticket, storage)
  assert.equal((await client.orderInfo(oid)).order.is_payed, 0)
  const result = await client.payment.close(oid, ticket.pay_id)
  assert.deepEqual(trace.at(-1), {
    method: 'POST',
    path: path + '/close',
    body: 'pay_id=' + ticket.pay_id,
  })
  assert.deepEqual(result, { order_id: oid, pay_id: oid, trade_state: 'SUCCESS' })
  assert.deepEqual(await client.payment.query(oid, ticket.pay_id), result)
  assert.equal((await client.orderInfo(oid)).order.is_payed, 1)
  assert.equal((await client.historyOrders()).rows[0].is_payed, 1)
  assert.equal(ledger.snapshot().meals!.orders[0].payIndeed, 56)
  await assert.rejects(client.payment.jsapi(oid), /409/)
})

test('关闭未付微信单保留原餐单，重新付款分配新号，旧号、空号或未提供新号均不能误关单', async () => {
  const { client, oid, storage, path } = await setup()
  await client.payMethod(oid, 2)
  const before = await client.payment.jsapi(oid)
  assert.equal((await client.payment.close(oid, before.pay_id)).trade_state, 'CLOSED')
  assert.equal((await client.orderInfo(oid)).order.is_payed, 0)
  await client.payMethod(oid, 3)
  await client.payMethod(oid, 2)
  const current = await client.payment.jsapi(oid)
  assert.notEqual(current.pay_id, before.pay_id)
  await assert.rejects(simulateMealBridge(before, storage), { status: 409 })
  for (const payId of [before.pay_id, '', undefined]) {
    const response = await dispatch(
      scope,
      {
        method: 'POST',
        path: path + '/close',
        authorization: 'Bearer cateindustry-demo',
        csrf: 'mock-csrf-cateindustry',
        contentType: 'application/x-www-form-urlencoded',
        body: payId === undefined ? '' : 'pay_id=' + payId,
      },
      storage,
    )
    assert.equal(response.status, 409)
  }
  await assert.rejects(client.payment.query(oid, before.pay_id), { status: 409 })
  assert.equal((await client.payment.query(oid)).pay_id, current.pay_id)
  await simulateMealBridge(current, storage)
  assert.equal((await client.payment.query(oid, current.pay_id)).trade_state, 'SUCCESS')
  assert.equal((await client.orderInfo(oid)).order.is_payed, 1)
})
