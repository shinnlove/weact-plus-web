import assert from 'node:assert/strict'
import test from 'node:test'
import type { AxiosAdapter } from 'axios'
import { merchantOrderClient, type DeliveryForm } from '@weact/api'
import { dispatch } from '../packages/mocks/src'
import { counterPayment } from '../packages/mocks/src/counter'
import { createMockApi } from '../packages/mocks/src/engine'
import { MemoryStorage } from './memory'

async function setup(username = 'suchuan.ops') {
  const storage = new MemoryStorage()
  let token = ''
  const api = createMockApi('admin', () => token, storage)
  token = (await api.login(username, 'weact123')).token
  return { api, storage, token }
}
test('微动收银按规格和单价汇总，扫码重放不会重复扣库存，顾客自提无导购分成', async () => {
  const { api, storage, token } = await setup()
  const products = (await api.products())
    .filter((p) => p.active && p.skus.some((s) => s.stock >= 3))
    .slice(0, 2)
  assert.equal(products.length, 2)
  const rows = products.map((p) => ({
    productId: p.id,
    skuId: p.skus.find((s) => s.stock >= 3)!.id,
    quantity: 1,
    unitPrice: p.price,
  }))
  const payload = {
    requestId: 'demo-' + crypto.randomUUID(),
    visitor: 'A' as const,
    items: [rows[0], rows[1], rows[0]],
  }
  const count = (await api.orders()).length
  const [paid, replay] = await Promise.all([
    counterPayment(storage, token, payload),
    counterPayment(storage, token, payload),
  ])
  assert.equal(paid.id, replay.id)
  assert.equal((await api.orders()).length, count + 1)
  assert.deepEqual(
    paid.items.map((i) => i.quantity),
    [2, 1],
  )
  assert.equal(paid.paidAmount, products[0].price * 2 + products[1].price)
  assert.equal(paid.deliveryMethod, 'pickup')
  assert.equal(paid.accepted, false)
  assert.equal(paid.guideId, undefined)
  assert.equal(paid.freight, 0)
  assert.equal((await api.order(paid.id)).status, 'paid')
  await assert.rejects(counterPayment(storage, token, { ...payload, visitor: 'B' }), /已使用/)
  const original = await api.products()
  rows[1].quantity = 999999
  await assert.rejects(
    counterPayment(storage, token, { ...payload, requestId: 'demo-' + crypto.randomUUID() }),
    /库存不足/,
  )
  rows[1].quantity = 1
  rows[0].unitPrice += 1
  await assert.rejects(
    counterPayment(storage, token, { ...payload, requestId: 'demo-' + crypto.randomUUID() }),
    /价格已变更/,
  )
  assert.deepEqual(await api.products(), original)
  await api.logout()
  await assert.rejects(counterPayment(storage, token, payload), { status: 401 })
})
test('收银仅限独立权限，交易流水允许有订单只读权限的本企业账号，禁止代发货', async () => {
  const { storage, token } = await setup('suchuan.extra')
  await assert.rejects(
    counterPayment(storage, token, {
      requestId: 'demo-' + crypto.randomUUID(),
      visitor: 'A',
      items: [],
    }),
    { status: 403 },
  )
  const opts = {
    method: 'POST',
    contentType: 'application/x-www-form-urlencoded',
    body: 'oid=O-1001',
    authorization: 'Bearer ' + token,
    csrf: 'mock-csrf-admin',
  }
  const path = '/Admin/OrderManageRequest/'
  assert.equal(
    (await dispatch('admin', { ...opts, path: path + 'getOrderStatus' }, storage)).status,
    200,
  )
  assert.equal(
    (await dispatch('admin', { ...opts, path: path + 'getOrderStatus', csrf: '' }, storage)).status,
    403,
  )
  assert.equal(
    (await dispatch('admin', { ...opts, path: path + 'deliverConfirm' }, storage)).status,
    403,
  )
  assert.equal(
    (
      await dispatch(
        'admin',
        { ...opts, path: path + 'getOrderStatus', contentType: 'application/json' },
        storage,
      )
    ).status,
    415,
  )
  assert.equal(
    (
      await dispatch(
        'admin',
        { ...opts, path: path + 'getOrderStatus', body: 'oid=O-1001&page=1&rows=501' },
        storage,
      )
    ).status,
    400,
  )
})
test('商家表单带会话及 CSRF，发货、重复提交、编辑运单、查询流水保留快递代码和收货快照', async () => {
  const { storage, token, api } = await setup()
  const adapter: AxiosAdapter = async (config) => {
    assert.equal(config.withCredentials, true)
    const csrf = config.headers.get('X-CSRF-Token')?.toString()
    const contentType = config.headers.get('Content-Type')?.toString()?.split(';')[0]
    if (config.method === 'post') {
      assert.equal(csrf, 'mock-csrf-admin')
      assert.equal(contentType, 'application/x-www-form-urlencoded')
      if (config.url?.endsWith('deliverConfirm'))
        assert.deepEqual([...new URLSearchParams(config.data).keys()].sort(), [
          'cc',
          'ea',
          'ef',
          'eflag',
          'ei',
          'en',
          'eo',
          'er',
          'ra',
          'rn',
          'rt',
          'st',
        ])
    }
    const reply = await dispatch(
      'admin',
      {
        method: config.method!,
        path: config.url!,
        csrf,
        contentType,
        authorization: config.headers.Authorization?.toString(),
        body: config.data,
      },
      storage,
    )
    assert.equal(reply.status, 200, JSON.stringify(reply.data))
    return { ...reply, config, headers: {}, statusText: 'OK' }
  }
  const client = merchantOrderClient({ adapter, token: () => token })
  const o = await api.order('O-1004')
  const form: DeliveryForm = {
    eo: o.id,
    ei: '',
    eflag: '0',
    en: 'SF2026020001',
    cc: 'CNSF',
    ea: '演示发货点',
    er: '轻放',
    ef: o.freight.toFixed(2),
    rn: o.receiver,
    ra: o.address,
    rt: o.phone,
    st: '2026-12-14 09:32:00',
  }
  await assert.rejects(client.deliver({ ...form, ef: '-2' }), { code: 10002 })
  await assert.rejects(client.deliver({ ...form, rt: '111' }), { code: 10003 })
  assert.equal((await client.deliver(form)).data, o.id)
  await assert.rejects(client.deliver(form), { code: 10003 })
  const sent = await api.order(o.id)
  assert.equal(sent.logistics?.carrier, '顺丰速运')
  assert.equal(sent.logistics?.shippedAt, '2026-12-14T01:32:00.000Z')
  assert.equal(sent.logistics?.shippingNote, '轻放')
  const edit = {
    ...form,
    ei: sent.logistics!.expressId!,
    eflag: '1' as const,
    er: '勿压',
    en: 'SF2026020002',
  }
  await assert.rejects(client.deliver({ ...edit, ei: 'wrong' }), { code: 10002 })
  await client.deliver(edit)
  const saved = await api.order(o.id)
  assert.equal(saved.logistics?.trackingNo, edit.en)
  assert.equal(saved.logistics?.carrierCode, 'CNSF')
  assert.equal(saved.paidAmount, o.paidAmount)
  assert.equal(saved.receiver, o.receiver)
  const grid = await client.events(o.id, 1, 1)
  assert.equal(grid.total, saved.history.length)
  assert.equal(grid.rows.length, 1)
  assert.equal(grid.rows[0].normal_status, 2)
  assert.match(grid.rows[0].remark, /更新物流/)
  assert.deepEqual(await client.events('missing'), { total: 0, rows: [] })
})

import { orderDesk } from '../packages/mocks/src/orderDesk'
test('分店标注发货整批检查归属、状态和版本，商家列表隐藏不撤单且可恢复', async () => {
  const { storage, api } = await setup()
  let token = ''
  const branch = createMockApi('subbranch', () => token, storage)
  token = (await branch.login('jinhua.chen', 'weact123')).token
  const target = await branch.order('O-1004')
  const foreign = await api.order('O-1003')
  await assert.rejects(orderDesk(storage, 'subbranch', token, 'mark', [target, foreign]), {
    status: 404,
  })
  assert.equal((await branch.order(target.id)).status, 'paid')
  await orderDesk(storage, 'subbranch', token, 'mark', [target])
  await assert.rejects(orderDesk(storage, 'subbranch', token, 'mark', [target]), { status: 409 })
  const sent = await branch.order(target.id)
  assert.equal(sent.status, 'shipped')
  assert.equal(sent.logistics, null)
  assert.deepEqual(await orderDesk(storage, 'subbranch', token, 'hide', [sent]), [target.id])
  assert.deepEqual(await api.order(target.id), {
    ...sent,
    actions: (await api.order(target.id)).actions,
  })
  assert.deepEqual(await orderDesk(storage, 'subbranch', token, 'restore', [sent]), [])
})

test('邮费模板名称与代码查询、批量停用后恢复，立即删除最后一组须自动停用', async () => {
  const { storage, token } = await setup()
  const req = async (name: string, body: string) =>
    dispatch(
      'admin',
      {
        method: 'POST',
        path: '/Admin/OrderManageRequest/' + name,
        csrf: 'mock-csrf-admin',
        contentType: 'application/x-www-form-urlencoded',
        body,
        authorization: 'Bearer ' + token,
      },
      storage,
    )
  const lookup = async () =>
    (await req('searchMode', 'searchcondition=mode_name&searchcontent=江浙')).data as {
      total: number
      rows: { mode_id: string; status: number }[]
    }
  assert.equal((await lookup()).total, 1)
  assert.equal((await req('searchMode', 'searchcondition=exp_company&searchcontent=CNSF')).status, 200)
  await req('changeStatus', 'rowdata=sample&type=off')
  assert.equal((await lookup()).rows[0].status, 0)
  await req('changeStatus', 'rowdata=sample&type=on')
  assert.equal((await lookup()).rows[0].status, 1)
  assert.equal((await req('deleteDetail', 'delid=east')).status, 200)
  assert.equal((await lookup()).rows[0].status, 1)
  assert.equal((await req('deleteDetail', 'delid=south')).status, 200)
  assert.equal((await lookup()).rows[0].status, 0)
  assert.equal((await req('changeStatus', 'rowdata=sample&type=on')).status, 409)
})
