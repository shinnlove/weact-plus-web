import test from 'node:test'
import assert from 'node:assert/strict'
import type { GuideDraft, MallOrder, MallQuote, MallSelection } from '@weact/api'
import { profileFor, seedLedger, users, type Ledger } from '../packages/mocks/src/fixtures'
import {
  createGuide,
  guides,
  mallGuides,
  seedGuides,
  selectGuide,
  setGuideActive,
  updateGuide,
} from '../packages/mocks/src/guides'
import { dispatch } from '../packages/mocks/src'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { MemoryStorage } from './memory'
import { handleMall } from './domain'
import { actOnOrder, seedOrders } from '../packages/mocks/src/orders'
import { reviewRefund } from '../packages/mocks/src/refunds'

const admin = profileFor('admin', users.admin[0])
const jinhua = profileFor('subbranch', users.subbranch[0])
const hangzhou = profileFor('subbranch', users.subbranch[1])
const demo = 'demo-customer'
const draft = (input: Partial<GuideDraft> = {}): GuideDraft => ({
  storeId: 'jinhua',
  number: 'jh-91',
  name: '顾羽',
  nickname: '小羽',
  phone: '13900008001',
  level: '中级',
  role: '普通导购',
  sex: '未填写',
  birthday: '2000-02-29',
  introduction: '冬日穿搭',
  ...input,
})
const refuse = (fn: () => unknown, status: number) => assert.throws(fn, { status })
const bind = (db: Ledger, storeId: string, guideId: string, previousGuideId = '') =>
  selectGuide(db, demo, storeId, { guideId, previousGuideId })
const selected = (db: Ledger, storeId = 'jinhua') =>
  mallGuides(db, demo, storeId).find((g) => g.selected)?.id
const mall = (db: Ledger, path: string, data: unknown) =>
  handleMall(db, 'POST', path, data, 'wemall-demo') as MallOrder

function checkout(db: Ledger, guideId = 'jinhua-1') {
  const selection: MallSelection = {
    storeId: 'jinhua',
    guideId,
    deliveryMethod: 'express',
    items: [{ productId: 'SC-26103', skuId: 'SC-26103-OT-M', quantity: 1 }],
  }
  const quote = handleMall(db, 'POST', '/quote', selection, 'wemall-demo') as MallQuote
  return {
    ...selection,
    payment: quote.payable,
    requestId: 'guide-request-01',
    receiver: '顾客甲',
    phone: '13900000000',
    address: '金华市示例路一号',
  }
}

test('总店查看各门店，分店仅管理本店。只读资料脱敏，商城只返回公开信息', () => {
  const db = seedLedger()
  assert.equal(guides(db, admin).length, 6)
  const team = guides(db, jinhua)
  assert.deepEqual(
    team.map((g) => g.name),
    ['陈溪', '方晴'],
  )
  assert.equal(team[0].customers[0].name, '顾**')
  assert.ok(team[0].recentOrders.every((o) => o.customer.endsWith('**')))
  assert.equal(guides(db, admin)[0].customers[0].name, '顾客小禾')
  const publicTeam = mallGuides(db, demo, 'jinhua')
  assert.deepEqual(
    publicTeam.map((g) => g.id),
    ['jinhua-1', 'jinhua-2'],
  )
  assert.equal(publicTeam[0].selected, true)
  assert.ok(publicTeam[0].selectedAt)
  assert.ok(!('selectedAt' in publicTeam[1]))
  for (const key of [
    'phone',
    'sex',
    'birthday',
    'number',
    'customers',
    'recentOrders',
    'sales',
    'commission',
  ])
    assert.ok(!(key in publicTeam[0]))
  const read = { ...admin, permissions: ['guide:read'] }
  const extra = createGuide(db, jinhua, draft())
  const viewer = guides(db, read).find((g) => g.id === extra.id)!
  assert.equal(viewer.birthday, '')
  assert.equal(viewer.phone, '139****8001')
  refuse(() => createGuide(db, read, draft()), 403)
  refuse(() => guides(db, { ...admin, permissions: [] }), 403)
  refuse(() => createGuide(db, hangzhou, draft()), 403)
  refuse(() => updateGuide(db, hangzhou, extra.id, { ...draft(), version: 1 }), 404)
  refuse(() => setGuideActive(db, hangzhou, extra.id, { version: 1, active: false }), 404)
  refuse(() => updateGuide(db, admin, extra.id, { ...draft({ storeId: 'hangzhou' }), version: 1 }), 400)
  assert.deepEqual(guides(db, jinhua).at(-1), extra)
})

test('工号与手机品牌内唯一，建档与编辑共用校验，不接受额外字段、无效日期或旧版本', () => {
  const db = seedLedger()
  for (const invalid of [
    { name: '  ' },
    { level: '金牌' },
    { role: '管理员' },
    { sex: 'x' },
    { birthday: '2026-02-29' },
    { birthday: '9999-12-31' },
    { number: '员工A' },
    { introduction: 'a'.repeat(121) },
    { phone: '12345678901' },
    { active: true },
    { account: 'abc' },
  ])
    refuse(() => createGuide(db, admin, { ...draft(), ...invalid } as GuideDraft), 400)
  refuse(() => createGuide(db, admin, draft({ storeId: 'cloud' })), 404)
  const row = createGuide(db, admin, draft())
  assert.equal(row.number, 'JH-91')
  refuse(
    () =>
      createGuide(db, hangzhou, draft({ storeId: 'hangzhou', number: 'JH-91', phone: '13900008002' })),
    409,
  )
  refuse(() => createGuide(db, hangzhou, draft({ storeId: 'hangzhou', number: 'hz-91' })), 409)
  refuse(() => updateGuide(db, jinhua, row.id, { ...draft({ number: 'dg001' }), version: 1 }), 409)
  const edited = updateGuide(db, jinhua, row.id, { ...draft({ name: '顾雨' }), version: 1 })
  assert.equal(edited.version, 2)
  assert.equal(edited.name, '顾雨')
  refuse(() => updateGuide(db, admin, row.id, { ...draft(), version: 1 }), 409)
  refuse(() => setGuideActive(db, jinhua, row.id, { active: false, version: 1 }), 409)
  assert.equal(guides(db, admin).length, 7)
})

test('选、换、解绑按顾客与门店隔离，拒绝越店、伪造会员、重复选择及陈旧请求', () => {
  const db = seedLedger()
  bind(db, 'hangzhou', 'hangzhou-1')
  assert.equal(selected(db, 'hangzhou'), 'hangzhou-1')
  assert.equal(selected(db), 'jinhua-1')
  bind(db, 'jinhua', 'jinhua-2', 'jinhua-1')
  refuse(() => bind(db, 'jinhua', 'jinhua-2', 'jinhua-2'), 409)
  refuse(() => bind(db, 'jinhua', '', 'jinhua-1'), 409)
  refuse(() => bind(db, 'jinhua', 'hangzhou-2', 'jinhua-2'), 400)
  const invalid = { customerId: 'M1002', guideId: '', previousGuideId: 'jinhua-2' }
  refuse(() => selectGuide(db, demo, 'jinhua', invalid), 400)
  assert.equal(guides(db, admin)[1].customers.length, 2)
  bind(db, 'jinhua', '', 'jinhua-2')
  assert.equal(selected(db), undefined)
  assert.ok(mallGuides(db, demo, 'jinhua').every((g) => g.hasPreference))
  assert.equal(selected(db, 'hangzhou'), 'hangzhou-1')
  assert.equal(guides(db, admin)[1].customers[0].customerId, 'M1002')
  assert.deepEqual(
    db.guides?.changes.map((change) => change.previousGuideId),
    ['', 'jinhua-1', 'jinhua-2'],
  )
  db.members!.records.find((m) => m.id === demo)!.enabled = false
  refuse(() => bind(db, 'jinhua', 'jinhua-1'), 403)
})

test('升级时保留未选状态，首次主动选择无导购后持久化该偏好', () => {
  const db = seedLedger()
  db.guides = seedGuides()
  assert.ok(mallGuides(db, demo, 'jinhua').every((g) => !g.selected && !g.hasPreference))
  assert.ok(bind(db, 'jinhua', '').every((g) => !g.selected && g.hasPreference))
  assert.ok(mallGuides(db, demo, 'hangzhou').every((g) => !g.selected && !g.hasPreference))
})

test('停用同步解除所有顾客的本店绑定，复启不恢复旧关系，重新绑定前不能归属该导购', () => {
  const db = seedLedger()
  bind(db, 'jinhua', 'jinhua-2', 'jinhua-1')
  const input = checkout(db, 'jinhua-2')
  const row = setGuideActive(db, jinhua, 'jinhua-2', { version: 1, active: false })
  assert.equal(row.customers.length, 0)
  assert.equal(db.guides!.changes.filter((c) => c.source === 'disabled').length, 2)
  assert.deepEqual(
    mallGuides(db, demo, 'jinhua').map((g) => g.id),
    ['jinhua-1'],
  )
  assert.equal(selected(db), undefined)
  refuse(() => bind(db, 'jinhua', 'jinhua-2'), 400)
  assert.throws(() => mall(db, '/orders', input))
  setGuideActive(db, admin, 'jinhua-2', { version: 2, active: true })
  assert.ok(mallGuides(db, demo, 'jinhua').every((g) => !g.selected && g.hasPreference))
  bind(db, 'jinhua', 'jinhua-2')
  // 重新绑定后，Java 按成交时的有效绑定及实付金额校验。
  const result = mall(db, '/orders', input) as MallOrder
  assert.equal(result.guideId, 'jinhua-2')
  assert.equal(db.catalog[0].byStore.jinhua[1].stock, 7)
})

test('换导购和改名不转移已提交的订单，业绩只计已完成交易，退款流程按状态动态冲销', () => {
  const db = seedLedger()
  const initial = checkout(db)
  bind(db, 'jinhua', 'jinhua-2', 'jinhua-1')
  refuse(() => mall(db, '/orders', initial), 409)
  const created = mall(db, '/orders', checkout(db, 'jinhua-2'))
  const lookup = () => guides(db, admin).find((g) => g.id === 'jinhua-2')!
  const old = lookup()
  assert.equal(created.guideName, '方晴')
  assert.equal(old.recentOrders.length, 3)
  assert.ok(old.recentOrders.some((o) => o.number === created.number))
  bind(db, 'jinhua', 'jinhua-1', 'jinhua-2')
  updateGuide(db, admin, 'jinhua-2', { ...draft({ name: '方青' }), version: 1 })
  const paid = mall(db, '/orders/' + created.id + '/mock-pay', { version: created.version })
  assert.equal(paid.guideName, '方晴')
  const accepted = actOnOrder(db, jinhua, created.id, { type: 'accept', version: paid.version })
  const shipped = actOnOrder(db, jinhua, created.id, {
    type: 'ship',
    version: accepted.version,
    carrier: '顺丰',
    trackingNo: 'SF01234567',
  })
  assert.equal(lookup().sales, old.sales)
  const completed = mall(db, '/orders/' + created.id + '/receive', { version: shipped.version })
  assert.equal(lookup().completedCount, old.completedCount + 1)
  assert.equal(lookup().sales, old.sales + 1299)
  assert.equal(lookup().commission, Math.round(old.commission * 100 + 6495) / 100)
  const pending = mall(db, '/orders/' + created.id + '/refund', {
    version: completed.version,
    reason: '已退货',
  })
  assert.equal(lookup().commission, old.commission)
  const back = reviewRefund(db, admin, created.id, {
    version: pending.version,
    decision: 'reject',
    reason: '尚未收货',
  })
  assert.equal(lookup().completedCount, old.completedCount + 1)
  const retry = mall(db, '/orders/' + created.id + '/refund', {
    version: back.version,
    reason: '退货已签收',
  })
  reviewRefund(db, admin, created.id, {
    version: retry.version,
    decision: 'approve',
    received: true,
    amount: 1299,
  })
  assert.equal(lookup().sales, old.sales)
  assert.equal(lookup().commission, old.commission)
  assert.equal(lookup().completedCount, old.completedCount)
})

test('旧版订单导购保留原始归属与提成，不据成交历史绑定，不为无导购订单补写快照', () => {
  const db = seedLedger()
  const order = mall(db, '/orders', checkout(db))
  db.orders = [db.orders[0], ...seedOrders()]
  delete db.guides
  delete db.members
  const storage = new MemoryStorage()
  storage.setItem('weact:demo:stock:v4', JSON.stringify(db))
  const upgraded = sharedLedger(storage).snapshot()
  assert.equal(selected(upgraded), undefined)
  assert.equal(upgraded.orders[0].id, order.id)
  assert.equal(upgraded.orders[0].guideName, '陈溪')
  assert.equal(upgraded.orders[0].commission, 64.95)
  assert.ok(upgraded.orders.slice(1).every((o) => !o.guideId && o.commission === undefined))
  assert.equal(guides(upgraded, admin)[0].customers.length, 0)
  assert.deepEqual(sharedLedger(storage).snapshot().guides, upgraded.guides)
})

test('两个页面同时换绑、解绑，旧选择只允许变动一次且只写一条成功记录', async () => {
  const storage = new MemoryStorage()
  const select = (guideId: string) =>
    dispatch(
      'wemall',
      {
        method: 'POST',
        path: '/stores/jinhua/guides/select',
        authorization: 'Bearer wemall-demo',
        body: JSON.stringify({ guideId, previousGuideId: 'jinhua-1' }),
      },
      storage,
    )
  const outcomes = await Promise.all([select('jinhua-2'), select('')])
  assert.deepEqual(outcomes.map((o) => o.status).sort(), [200, 409])
  const db = sharedLedger(storage).snapshot()
  assert.equal(db.guides!.changes.length, 1)
  assert.equal(selected(db), outcomes[0].status === 200 ? 'jinhua-2' : undefined)
})

test('结算只允许本店已绑定导购归属提成，禁止同店替换、解绑后重报价，允许本单不计提成', () => {
  const db = seedLedger()
  const old = checkout(db)
  bind(db, 'hangzhou', 'hangzhou-1')
  // 另一家店的绑定不影响金华报价。
  assert.equal(checkout(db).payment, old.payment)
  refuse(() => checkout(db, 'jinhua-2'), 409)
  bind(db, 'jinhua', '', 'jinhua-1')
  refuse(() => checkout(db, 'jinhua-1'), 409)
  refuse(() => mall(db, '/orders', old), 409)
  assert.equal(db.catalog[0].byStore.jinhua[1].stock, 8)
  assert.equal(db.mallSubmissions?.length ?? 0, 0)
  bind(db, 'jinhua', 'jinhua-2')
  const order = mall(db, '/orders', checkout(db, ''))
  assert.equal(order.guideId, '')
  assert.equal(db.orders[0].commission, 0)
  assert.equal(selected(db), 'jinhua-2')
})
