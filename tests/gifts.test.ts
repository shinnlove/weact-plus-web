import assert from 'node:assert/strict'
import test from 'node:test'
import { dispatch } from '../packages/mocks/src'
import { resolveAccess } from '../packages/mocks/src/access'
import { profileFor, seedLedger, users } from '../packages/mocks/src/fixtures'
import {
  checkGift,
  claimGift,
  createGift,
  giftBoard,
  giftWallet,
  issueGift,
  stopGift,
} from '../packages/mocks/src/gifts'
import { memberCenter, setMemberStatus } from '../packages/mocks/src/members'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { MemoryStorage } from './memory'
const customer = 'demo-customer'
const admin = profileFor('admin', users.admin[0])
const reader = profileFor('admin', users.admin[4])
const branch = profileFor('subbranch', users.subbranch[0])
const draft = {
  name: '棉布旅行袋',
  points: 100,
  total: 2,
  image: '',
  description: '凭码领取',
  requestId: 'publish-01',
}
const data = { version: 1, expectedPoints: 100, requestId: 'customer-001' }
test('独立活动按份扣品牌积分，允许明确再次兑换，重放不再扣分，不生成普通或 RD 订单', () => {
  const db = seedLedger()
  const before = structuredClone(db)
  const campaign = createGift(db, admin, draft)
  assert.deepEqual(createGift(db, admin, draft), campaign)
  assert.throws(() => createGift(db, admin, { ...draft, points: 1 }), { status: 409 })
  const id = campaign.id
  const receipt = claimGift(db, customer, id, data)
  assert.match(receipt.id, /^GF[A-F0-9]{16}$/)
  assert.match(receipt.code!, /^[0-9A-F]{10}$/)
  assert.deepEqual(claimGift(db, customer, id, data), receipt)
  assert.throws(() => claimGift(db, customer, 'GA01', data), { status: 409 })
  assert.throws(() => claimGift(db, customer, id, { ...data, requestId: 'different' }), { status: 409 })
  const second = claimGift(db, customer, id, { ...data, requestId: 'second-request', version: 2 })
  assert.notEqual(receipt.id, second.id)
  assert.equal(giftBoard(db, admin).activities[0].claimed, 2)
  assert.throws(() => claimGift(db, customer, id, { ...data, requestId: 'third-request', version: 3 }), {
    status: 409,
  })
  const wallet = giftWallet(db, customer)
  assert.equal(wallet.balance, 100)
  assert.deepEqual(wallet.claims, [second, receipt])
  assert.deepEqual(giftWallet(db, 'M1002').claims, [])
  const center = memberCenter(db, customer)
  assert.equal(center.member.version, 3)
  assert.deepEqual(
    center.entries.slice(0, 2).map((e) => [e.reason, e.delta, e.balance, e.orderNumber]),
    [
      ['礼品兑换', -100, 100, second.id],
      ['礼品兑换', -100, 200, receipt.id],
    ],
  )
  assert.deepEqual(db.catalog, before.catalog)
  assert.deepEqual(db.orders, before.orders)
  assert.deepEqual(db.redemptions, before.redemptions)
})
test('停止活动、停用会员后保留原权益，核验前不暴露联系方式，发放时重验，不能重复发放', () => {
  const db = seedLedger()
  const gift = createGift(db, admin, draft)
  const r = claimGift(db, customer, gift.id, data)
  const token = { version: r.version, code: r.code! }
  const wrong = { version: r.version, code: r.code === '1111111111' ? '0000000000' : '1111111111' }
  const record = giftBoard(db, reader).claims[0]
  assert.match(record.maskedPhone, /^138\*{4}/)
  for (const key of ['phone', 'address', 'code', 'memberId', 'request']) assert.ok(!(key in record))
  assert.throws(() => stopGift(db, admin, gift.id, 1), { status: 409 })
  stopGift(db, admin, gift.id, 2)
  assert.throws(
    () => claimGift(db, customer, gift.id, { ...data, version: 3, requestId: 'stopped-gift' }),
    { status: 409 },
  )
  assert.ok(!giftWallet(db, customer).activities.some((a) => a.id === gift.id))
  setMemberStatus(db, admin, customer, { version: 2, enabled: false })
  assert.throws(
    () => claimGift(db, customer, 'GA01', { ...data, requestId: 'disabled-001', expectedPoints: 120 }),
    { status: 403 },
  )
  assert.throws(() => checkGift(db, admin, r.id, wrong), { status: 400 })
  assert.equal(checkGift(db, admin, r.id, token).phone, '13800061001')
  assert.throws(() => issueGift(db, admin, r.id, { ...wrong, confirmed: true }), { status: 400 })
  assert.throws(() => issueGift(db, admin, r.id, { ...token, confirmed: false as true }), {
    status: 400,
  })
  const issued = issueGift(db, admin, r.id, { ...token, confirmed: true })
  assert.ok(issued.issuedAt)
  assert.equal(issued.operator, admin.name)
  assert.throws(() => issueGift(db, admin, r.id, { ...token, confirmed: true }), { status: 409 })
  assert.throws(() => checkGift(db, admin, r.id, { ...token, version: 2 }), { status: 409 })
  const history = claimGift(db, customer, gift.id, data)
  assert.ok(!('code' in history || 'operator' in history))
  assert.equal(history.issuedAt, issued.issuedAt)
  assert.equal(giftWallet(db, customer).balance, 200)
})
test('总店权限依赖、分店伪造总店权限、撤权和多余字段无法绕过后端校验', () => {
  const db = seedLedger()
  const revoked = resolveAccess('admin', { ...users.admin[0], revocations: ['member:read'] })
  assert.ok(!revoked.permissions.some((p) => p.startsWith('gift:')))
  const forged = { ...branch, permissions: admin.permissions }
  assert.throws(() => giftBoard(db, forged), { status: 403 })
  for (const who of [reader, branch, forged]) {
    assert.throws(() => createGift(db, who, draft), { status: 403 })
    assert.throws(() => stopGift(db, who, 'GA01', 1), { status: 403 })
    const token = { version: 1, code: '0123456789' }
    assert.throws(() => checkGift(db, who, 'a', token), { status: 403 })
    assert.throws(() => issueGift(db, who, 'a', { ...token, confirmed: true }), { status: 403 })
  }
  for (const patch of [
    { name: '  ' },
    { image: 'https://invalid.example/p.png' },
    { points: 0 },
    { total: 1.2 },
    { description: 'x'.repeat(301) },
    { active: false },
  ])
    assert.throws(() => createGift(db, admin, { ...draft, ...patch }), { status: 400 })
  for (const patch of [
    { customerId: 'M1002' },
    { storeId: 'jinhua' },
    { requestId: 'short' },
    { quantity: 2 },
    { expectedPoints: 0 },
    { version: 0 },
  ])
    assert.throws(() => claimGift(db, customer, 'GA01', { ...data, ...patch }), { status: 400 })
  assert.throws(() => claimGift(db, customer, 'GA01', data), { status: 409 })
  assert.throws(() => claimGift(db, customer, 'GA03', { ...data, expectedPoints: 600 }), { status: 409 })
  assert.equal(memberCenter(db, customer).member.points, 300)
  assert.equal(giftBoard(db, admin).claims.length, 0)
})
test('多个窗口争抢最后一份，跨端仅一次扣分和占用', async () => {
  const storage = new MemoryStorage()
  const { snapshot, persist } = sharedLedger(storage)
  const db = snapshot()
  const gift = createGift(db, admin, { ...draft, total: 1 })
  persist(db)
  const attempt = (requestId: string) =>
    dispatch(
      'wemall',
      {
        method: 'POST',
        path: '/gifts/' + gift.id + '/claim',
        authorization: 'Bearer wemall-demo',
        body: JSON.stringify({ ...data, requestId }),
      },
      storage,
    )
  const responses = await Promise.all([attempt('last-001'), attempt('last-002'), attempt('last-001')])
  assert.deepEqual(
    responses.map((r) => r.status),
    [200, 409, 200],
  )
  assert.deepEqual(responses[0], responses[2])
  assert.equal(giftWallet(snapshot(), customer).balance, 200)
  assert.equal(giftBoard(snapshot(), admin).claims.length, 1)
  assert.equal(giftBoard(snapshot(), admin).activities[0].claimed, 1)
})

test('总店和顾客 HTTP 身份隔离，已发放凭证重放受阻', async () => {
  const storage = new MemoryStorage()
  const request = (
    scope: 'admin' | 'subbranch' | 'wemall',
    authorization: string,
    path: string,
    body?: unknown,
  ) =>
    dispatch(
      scope,
      { method: body ? 'POST' : 'GET', authorization, path, body: JSON.stringify(body) },
      storage,
    )
  const auth = async (scope: 'admin' | 'subbranch', username: string) => {
    const result = await request(scope, '', '/login', { username, password: 'weact123' })
    return 'Bearer ' + (result.data as { token: string }).token
  }
  const owner = await auth('admin', admin.username)
  const ro = await auth('admin', reader.username)
  const local = await auth('subbranch', branch.username)
  const client = 'Bearer wemall-demo'
  assert.equal((await request('wemall', owner, '/gifts')).status, 401)
  assert.equal((await request('admin', client, '/gifts')).status, 401)
  assert.equal((await request('subbranch', local, '/gifts')).status, 403)
  assert.equal((await request('admin', ro, '/gifts', draft)).status, 403)
  const result = await request('wemall', client, '/gifts/GA01/claim', { ...data, expectedPoints: 120 })
  const receipt = result.data as { id: string; version: number; code: string }
  const path = '/gift-claims/' + receipt.id + '/issue'
  const token = { version: receipt.version, code: receipt.code, confirmed: true }
  assert.equal((await request('admin', ro, path, token)).status, 403)
  assert.equal((await request('subbranch', local, path, token)).status, 403)
  const outcomes = await Promise.all([
    request('admin', owner, path, token),
    request('admin', owner, path, token),
  ])
  assert.deepEqual(outcomes.map((r) => r.status).sort(), [200, 409])
})
