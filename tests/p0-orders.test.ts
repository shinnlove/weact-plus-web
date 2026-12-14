import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import Ajv from 'ajv'
import { merchantMatches, merchantOrderClient, type MerchantOrderQuery, type Order } from '@weact/api'
import { dispatch } from '../packages/mocks/src'
import { createMockApi } from '../packages/mocks/src/engine'
import { profileFor, seedLedger, users } from '../packages/mocks/src/fixtures'
import { orderDetail } from '../packages/mocks/src/orders'
import {
  emptyOrderFilters,
  matchesOrderFilters,
  merchantQuery,
  merchantRows,
  reviewLabel,
} from '../packages/ui/src/orderFilters'
import { MemoryStorage } from './memory'

const path = '/Admin/OrderManageRequest/conditionSearchOrder'
const query: MerchantOrderQuery = { searchcondition: 'customer_tel', searchcontent: '13800000001' }
const op = parse(readFileSync('contracts/merchant-orders.yaml', 'utf8')).paths[path].post
const validate = new Ajv().compile(op.responses[200].content['application/json'].schema)
const admin = profileFor(
  'admin',
  users.admin.find((u) => u.username === 'suchuan.ops')!,
)

test('双后台逐列判断电话、受理和评价，历史缺失不当作未接或待评', () => {
  const db = seedLedger()
  const find = (order: Order, f: Partial<ReturnType<typeof emptyOrderFilters>>) =>
    matchesOrderFilters(order, { ...emptyOrderFilters(), ...f })
  const order = orderDetail(db, admin, 'O-1001')
  assert.notEqual(order.customer, order.receiver)
  assert.ok(
    find(order, { customerPhone: ' 1380000 ', receiverPhone: '13900000001', acceptance: 'waiting' }),
  )
  assert.ok(!find(order, { customerPhone: order.phone }))
  assert.ok(!find(order, { receiverPhone: order.customerPhone }))
  assert.ok(!find({ ...order, customerPhone: undefined }, { customerPhone: order.phone }))
  assert.ok(!find({ ...order, reviewed: false }, { review: 'pending' }))
  const completed = orderDetail(db, admin, 'O-1018')
  assert.ok(find(completed, { review: 'pending', acceptance: 'accepted' }))
  assert.ok(!find(completed, { review: 'pending', acceptance: 'waiting' }))
  delete completed.reviewed
  assert.equal(reviewLabel(completed), '评价未记录')
  assert.ok(!find(completed, { review: 'pending' }))
  assert.ok(!find(completed, { review: 'reviewed' }))
  assert.ok(find(completed, {}))
  const remote = {
    order_id: completed.id,
    visual_number: completed.number,
    status_flag: 0,
    normal_status: 4,
    receive_status: 1,
    customer_tel: '13800008888',
    receive_tel: completed.phone,
  }
  const merged = merchantRows([completed, order], new Map([[completed.id, remote]]))
  assert.equal(merged.length, 1)
  assert.ok(find(merged[0], { review: 'reviewed', customerPhone: '8888' }))
  const refund = merchantRows([completed], new Map([[completed.id, { ...remote, status_flag: 1 }]]))
  assert.ok(!find(refund[0], { review: 'reviewed' }))
  assert.ok(!find({ ...order, accepted: undefined } as unknown as Order, { acceptance: 'waiting' }))
  const member = db.members!.records[0]
  db.orders.find((o) => o.id === order.id)!.customerId = member.id
  assert.equal(orderDetail(db, admin, order.id).customerPhone, member.phone)
  assert.equal(orderDetail(db, admin, order.id).phone, order.phone)
})

test('Admin 条件表单、CSRF、电话联查、筛选翻页与异常，Subbranch 身份禁止调用', async () => {
  const storage = new MemoryStorage()
  const { token } = await createMockApi('admin', () => '', storage).login('suchuan.ops', 'weact123')
  const requests: string[] = []
  const api = merchantOrderClient({
    token: () => token,
    adapter: async (config) => {
      assert.equal(config.withCredentials, true)
      const url = config.url!
      const method = config.method!
      const body = config.data
      const csrf = config.headers.get('X-CSRF-Token')?.toString()
      const contentType = config.headers.get('Content-Type')?.toString()
      if (method === 'post') {
        assert.equal(url, path)
        assert.equal(csrf, 'mock-csrf-admin')
        assert.match(contentType!, /^application\/x-www-form-urlencoded/)
        requests.push(body)
      } else assert.equal(url, '/auth/status')
      const packet = await dispatch(
        'admin',
        {
          method,
          path: url,
          body,
          contentType,
          csrf,
          authorization: config.headers.Authorization?.toString(),
        },
        storage,
      )
      assert.equal(packet.status, 200)
      if (method === 'post') assert.ok(validate(packet.data), JSON.stringify(validate.errors))
      return { ...packet, config, headers: {}, statusText: 'OK' }
    },
  })
  const fields = merchantQuery({
    ...emptyOrderFilters(),
    customerPhone: ' 13800000001 ',
    receiverPhone: '13900000001',
  })!
  const hit = await api.search(fields)
  assert.deepEqual(Object.fromEntries(new URLSearchParams(requests[0])), {
    ...query,
    page: '1',
    rows: '10',
    rtel: '13900000001',
  })
  assert.deepEqual(hit, {
    total: 1,
    rows: [
      {
        order_id: 'O-1001',
        visual_number: 'SC202612130001',
        customer_tel: '13800000001',
        receive_tel: '13900000001',
        receive_status: 0,
        status_flag: 0,
        normal_status: 1,
      },
    ],
  })
  assert.deepEqual(await api.search({ ...query, searchcontent: '13900000001' }), { total: 0, rows: [] })
  assert.equal(
    (await api.search({ searchcondition: 'receive_tel', searchcontent: '13900000001' })).rows[0]
      .order_id,
    'O-1001',
  )
  const reviewed = { searchcondition: 'normal_status', searchcontent: '4' } as const
  const first = await api.search(reviewed, 1, 1),
    second = await api.search(reviewed, 2, 1)
  assert.equal(first.total, 2)
  assert.notEqual(first.rows[0].order_id, second.rows[0].order_id)
  assert.ok([first, second].every((p) => p.rows[0].normal_status === 4))
  const ids = await merchantMatches(
    (q, p) => api.search(q, p, 1),
    reviewed,
    () => true,
  )
  assert.deepEqual(new Set(ids?.keys()), new Set(['O-1040', 'O-1045']))
  await assert.rejects(api.search(query, 1, 501), { code: 10002 })
  const request = {
    method: 'POST',
    path,
    body: requests[0],
    contentType: 'application/x-www-form-urlencoded',
    authorization: 'Bearer ' + token,
  }
  assert.equal((await dispatch('admin', request, storage)).status, 403)
  assert.equal(
    (
      await dispatch(
        'admin',
        { ...request, csrf: 'mock-csrf-admin', contentType: 'application/json' },
        storage,
      )
    ).status,
    415,
  )
  const branch = await createMockApi('subbranch', () => '', storage).login('jinhua.chen', 'weact123')
  assert.equal(
    (
      await dispatch(
        'subbranch',
        { ...request, csrf: 'mock-csrf-subbranch', authorization: 'Bearer ' + branch.token },
        storage,
      )
    ).status,
    403,
  )
})

test('翻页遇到旧请求及重复行，不能把部分结果当作全量', async () => {
  const row = { order_id: 'D1', visual_number: 'X001', status_flag: 0 }
  let active = true
  assert.equal(
    await merchantMatches(
      async () => {
        active = false
        return { total: 1, rows: [row] }
      },
      query,
      () => active,
    ),
    undefined,
  )
  await assert.rejects(
    merchantMatches(
      async () => ({ total: 2, rows: [row] }),
      query,
      () => true,
    ),
    /已变更/,
  )
})
