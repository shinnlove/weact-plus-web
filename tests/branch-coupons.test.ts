import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import test from 'node:test'
import Ajv from 'ajv'
import { parse } from 'yaml'
import { branchCouponClient, createClient, type Scope } from '@weact/api'
import { dispatch, offlineAdapter } from '../packages/mocks/src'
import { claimCoupon, wallet } from '../packages/mocks/src/coupons'
import { createMockApi } from '../packages/mocks/src/engine'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { MemoryStorage } from './memory'

const path = '/Subbranch/CouponEnroll/'
const contentType = 'application/x-www-form-urlencoded'
const spec = parse(readFileSync('contracts/branch-coupons.yaml', 'utf8'))
const ajv = new Ajv({ strict: false, coerceTypes: true, validateFormats: false })
function check(schema: object, value: unknown) {
  const validate = ajv.compile({ components: spec.components, allOf: [schema] })
  assert.ok(validate(structuredClone(value)), ajv.errorsText(validate.errors))
}
const use = { csn: 'SC+支店/2026', cps: 'tE+St&er', pri: 1 as const, usf: '上衣 & 围巾 + 礼盒' }
const form = new URLSearchParams({ ...use, pri: '1' }).toString()
const posted = {
  method: 'POST',
  path: path + 'useCoupon',
  contentType,
  csrf: 'mock-csrf-subbranch',
  body: form,
}

async function setup() {
  const storage = new MemoryStorage()
  const ledger = sharedLedger(storage)
  const data = ledger.snapshot()
  const ticket = claimCoupon(data, 'test-buyer', 'store', 'jinhua')
  const issued = data.coupons!.tickets[0]
  issued.code = use.csn
  issued.pin = use.cps
  const campaign = data.coupons!.campaigns.find((row) => row.id === issued.campaignId)!
  const save = () => ledger.persist(data)
  save()
  const login = async (name: string, scope: Scope = 'subbranch') =>
    (await createMockApi(scope, () => '', storage).login(name, 'weact123')).token
  const token = await login('jinhua.chen')
  const request = (
    patch: Partial<Parameters<typeof dispatch>[1]> = {},
    auth = token,
    scope: Scope = 'subbranch',
  ) => dispatch(scope, { ...posted, authorization: 'Bearer ' + auth, ...patch }, storage)
  return { storage, ledger, ticket, issued, campaign, save, login, token, request }
}

test('分店 Axios 与离线适配器按当前 CSRF 提交四字段、按券名查记录，不发送旧版商品试算', async (t) => {
  const { storage, token, issued, ticket, ledger } = await setup()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  const adapter = offlineAdapter('subbranch')
  const traffic: [string, Record<string, string>][] = []
  let ready = false
  const client = createClient('subbranch', {
    token: () => token,
    expired: () => assert.fail('会话不应失效'),
    adapter: async (config) => {
      assert.equal(config.withCredentials, true)
      assert.equal(config.headers.get('Accept'), 'application/json')
      assert.equal(config.headers.get('Idempotency-Key'), undefined)
      assert.equal(config.headers.get('Authorization'), 'Bearer ' + token)
      const operation = spec.paths[config.url!][config.method!]
      const session = config.url === '/auth/status'
      if (session) {
        assert.equal(config.method, 'get')
        assert.equal(config.headers.get('X-CSRF-Token'), undefined)
        ready = true
      } else {
        assert.equal(config.method, 'post')
        assert.ok(ready)
        ready = false
        assert.equal(config.headers.get('X-CSRF-Token'), 'mock-csrf-subbranch')
        assert.equal(config.headers.get('Content-Type')?.toString().split(';')[0], contentType)
        const fields = Object.fromEntries(new URLSearchParams(config.data))
        traffic.push([config.url!, fields])
        check(operation.requestBody.content[contentType].schema, fields)
      }
      const reply = await adapter(config)
      const body = operation.responses['200']
      check(
        (body.$ref ? spec.components.responses.Records : body).content['application/json'].schema,
        reply.data,
      )
      return reply
    },
  })
  const api = client.branchCoupons
  assert.deepEqual(await api.list(), { total: 0, rows: [] })
  assert.deepEqual(await api.use(use), { status: 1, msg: '优惠券使用成功' })
  const page = await api.list(1, 20, ' 到店 ')
  assert.equal(page.total, 1)
  assert.deepEqual(page.rows[0], {
    customercoupon_id: ticket.id,
    coupon_name: '到店立减',
    customer_id: 'test-buyer',
    get_time: Math.floor(Date.parse(issued.claimedAt) / 1000),
    used_time: page.rows[0].used_time,
    used_for: use.usf,
    used_remark: 'jinhua.chen',
  })
  assert.ok(Math.abs(page.rows[0].used_time! - Date.now() / 1000) < 30)
  assert.deepEqual(traffic, [
    [path + 'read', { page: '1', rows: '20' }],
    [path + 'useCoupon', { ...use, pri: '1' }],
    [path + 'conditionSearchRecord', { page: '1', rows: '20', searchcontent: '到店' }],
  ])
  assert.equal((await api.list(1, 20, '到_立%')).total, 1)
  assert.equal((await api.list(1, 20, '到_减')).total, 0)
  assert.equal((await api.list(1, 20, 'test-buyer')).total, 0)
  assert.equal((await api.list(1, 20, use.csn)).total, 0)
  assert.deepEqual(await api.list(2, 1), { total: 1, rows: [] })
  const db = ledger.snapshot()
  assert.equal(wallet(db, 'test-buyer', 'jinhua').tickets[0].status, 'used')
  assert.equal(db.coupons!.tickets[0].record?.amount, undefined)
  await assert.rejects(api.use(use), { status: 409 })
})

test('对应 Java OperationsMysqlTest 的正价、门店和单次效果，核销归属取登录会话', async () => {
  const { campaign, save, request, token, login } = await setup()
  const other = await login('hangzhou.lin')
  campaign.originalOnly = true
  campaign.storeIds = ['jinhua']
  save()
  assert.deepEqual(await request({ body: form.replace('pri=1', 'pri=0') }), {
    status: 409,
    data: { message: '仅限正价商品' },
  })
  assert.deepEqual(await request({}, other), { status: 409, data: { message: '当前门店不在适用范围' } })
  campaign.ownStoreOnly = true
  save()
  assert.deepEqual(await request({}, other), { status: 409, data: { message: '仅限领券门店' } })
  const forged = { body: form + '&enp=someone&subbranch_id=hangzhou' }
  const replies = await Promise.all([request(forged), request(forged)])
  assert.deepEqual(replies.map((result) => result.status).sort(), [200, 409])
  const read = { method: 'GET', path: path + 'read', csrf: undefined, body: undefined }
  assert.deepEqual((await request(read, other)).data, { total: 0, rows: [] })
  const list = (await request(read, token)).data as { total: number; rows: { used_remark: string }[] }
  assert.equal(list.total, 1)
  assert.equal(list.rows[0].used_remark, 'jinhua.chen')
  assert.equal((await request({ ...read, path: path + 'conditionSearchRecord?rows=101' })).status, 400)
  assert.equal((await request({ ...read, path: path + 'read?page=100001' })).status, 400)
})

test('拒绝未登录、伪造 CSRF、无授权、餐饮企业、总店、错方法及字段错误，失败不改券', async () => {
  const { login, request, ledger } = await setup()
  assert.equal((await request({ authorization: '' })).status, 401)
  assert.equal((await request({ csrf: '' })).status, 403)
  for (const actor of ['jinhua.plus', 'cafe.chen']) {
    const token = await login(actor)
    assert.equal((await request({}, token)).status, 403)
    assert.equal((await request({ path: path + 'read' }, token)).status, 403)
  }
  assert.equal(
    (await request({ csrf: 'mock-csrf-admin' }, await login('suchuan.ops', 'admin'), 'admin')).status,
    403,
  )
  assert.equal((await request({ method: 'GET' })).status, 405)
  assert.equal(
    (await request({ contentType: 'application/json', body: JSON.stringify(use) })).status,
    400,
  )
  for (const malformed of [
    { csn: ' ' },
    { cps: '' },
    { csn: 'a'.repeat(33) },
    { cps: 'a'.repeat(33) },
    { usf: '字'.repeat(256) },
    { usf: ' ' },
    { pri: 'x' },
  ]) {
    const fields = new URLSearchParams(form)
    for (const [name, value] of Object.entries(malformed)) fields.set(name, value)
    assert.equal((await request({ body: fields.toString() })).status, 400)
  }
  assert.equal((await request({ body: form.replace('tE', 'te') })).status, 404)
  assert.equal(ledger.snapshot().coupons!.tickets[0].record, undefined)
})

test('有效期两种算法、仅限线上、待支付占用均不允许核销，32/255 字符边界可提交', async () => {
  const { issued, campaign, save, request } = await setup()
  campaign.channel = 'online'
  save()
  assert.equal((await request()).status, 409)
  campaign.channel = 'both'
  campaign.endsAt = new Date(Date.now() - 5000).toISOString()
  save()
  assert.equal((await request()).status, 409)
  campaign.daysAfterClaim = 1
  issued.claimedAt = new Date(Date.now() - 86400000).toISOString()
  save()
  assert.equal((await request()).status, 409)
  issued.claimedAt = new Date().toISOString()
  issued.lockedBy = 'pending'
  save()
  assert.equal((await request()).status, 409)
  delete issued.lockedBy
  issued.code = 'A'.repeat(32)
  issued.pin = 'p'.repeat(32)
  save()
  assert.equal(
    (
      await request({
        body: new URLSearchParams({
          csn: issued.code,
          cps: issued.pin,
          usf: '字'.repeat(255),
        }).toString(),
      })
    ).status,
    200,
  )
})

test('未取得分店会话或成功确认不报成功，联调客户端拒绝旧版接口', async () => {
  const session = {
    role: 'MERCHANT',
    userId: 'staff',
    tenantId: 'test',
    authenticated: true,
    csrfToken: 'csrf',
  }
  let writes = 0
  const api = branchCouponClient({
    token: () => '',
    adapter: async (config) => {
      if (config.url !== '/auth/status') writes++
      return {
        config,
        headers: {},
        status: 200,
        statusText: 'ok',
        data: config.url === '/auth/status' ? session : { status: 0, msg: '未确认核销' },
      }
    },
  })
  await assert.rejects(api.use(use), { status: 403 })
  session.role = 'BRANCH'
  session.csrfToken = ''
  await assert.rejects(api.use(use), { status: 403 })
  assert.equal(writes, 0)
  session.csrfToken = 'csrf'
  await assert.rejects(api.use(use), /未确认核销/)
  const live = createClient('subbranch', { token: () => '', expired: () => {} })
  await assert.rejects(live.couponRecords(), /分店核销记录接口/)
  const old = { code: '1', pin: '2', productId: 'p', quantity: 1 }
  await assert.rejects(live.checkCoupon(old), /旧版试算/)
  await assert.rejects(live.redeemCoupon({ ...old, expectedPayable: 1, remark: '' }), /分店核销接口/)
})

test('本机 HTTP 回放确认联调请求只发约定字段和当前 CSRF，不带模拟身份或密码查询串', async (t) => {
  const trace: {
    route: string
    auth?: string
    csrf?: string | string[]
    body: string
    type?: string
  }[] = []
  const server = createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += chunk
    trace.push({
      route: request.method + ' ' + request.url,
      auth: request.headers.authorization,
      csrf: request.headers['x-csrf-token'],
      type: request.headers['content-type']?.split(';')[0],
      body,
    })
    response.setHeader('Content-Type', 'application/json')
    response.end(
      JSON.stringify(
        request.url === '/auth/status'
          ? {
              authenticated: true,
              csrfToken: 'only-this-session',
              role: 'BRANCH',
              userId: 'staff',
              tenantId: 'brand',
              branchId: 'shop',
            }
          : { status: 1, msg: '优惠券使用成功' },
      ),
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const client = createClient('subbranch', {
    baseURL: 'http://127.0.0.1:' + address.port + '/',
    token: () => assert.fail('不能读取模拟身份'),
    expired: () => {},
  })
  await client.branchCoupons.use(use)
  assert.deepEqual(trace, [
    { route: 'GET /auth/status', auth: undefined, csrf: undefined, type: undefined, body: '' },
    {
      route: 'POST ' + path + 'useCoupon',
      auth: undefined,
      csrf: 'only-this-session',
      type: contentType,
      body: form,
    },
  ])
})
