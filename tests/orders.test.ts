import { MemoryStorage } from './memory'
import assert from 'node:assert/strict'
import test from 'node:test'
import type { OrderAction, Scope } from '@weact/api'
import { profileFor, seedLedger, users } from '../packages/mocks/src/fixtures'
import { actOnOrder, orderDetail, visibleOrders } from '../packages/mocks/src/orders'

function account(scope: Scope, username: string) {
  return profileFor(
    scope,
    users[scope].find((user) => user.username === username)!,
  )
}

const admin = account('admin', 'suchuan.ops')
const jinhua = account('subbranch', 'jinhua.chen')
const hangzhou = account('subbranch', 'hangzhou.lin')
const accept = { type: 'accept', version: 1 } as const
const ship = { type: 'ship', version: 2, carrier: '顺丰速运', trackingNo: 'SF12345678' } as const
const cancel = { type: 'cancel', version: 1, reason: '顾客主动申请' } as const
const price = { type: 'price', version: 1, amount: 780.12, reason: '补活动差价' } as const

test('云总店按品牌查询，各分店只见本店且不可跨店读取和操作', () => {
  const db = seedLedger()
  const all = visibleOrders(db, admin)
  assert.deepEqual(
    new Set(all.map((row) => row.storeId)),
    new Set(['cloud', 'jinhua', 'hangzhou', 'shanghai']),
  )
  for (const actor of [admin, jinhua, hangzhou, account('subbranch', 'shanghai.wu')]) {
    const local = visibleOrders(db, actor).filter((row) => row.storeId === actor.storeId)
    assert.ok(local.some((row) => row.actions.includes('accept')))
    assert.ok(local.some((row) => row.status === 'unpaid'))
    for (const order of local) {
      for (const line of order.items) {
        const product = db.catalog.find((item) => item.id === line.productId)
        assert.ok(product?.byStore[actor.storeId]?.some((item) => item.id === line.skuId))
      }
    }
    if (actor !== admin) assert.equal(visibleOrders(db, actor).length, local.length)
  }
  assert.throws(() => orderDetail(db, hangzhou, 'O-1001'), { status: 404 })
  assert.throws(() => actOnOrder(db, hangzhou, 'O-1001', accept), { status: 404 })
  assert.equal(orderDetail(db, jinhua, 'O-1001').accepted, false)
})

test('套餐和人工调整同时约束返回的动作与实际写入', () => {
  const db = seedLedger()
  const reader = account('admin', 'suchuan.extra')
  const limited = account('admin', 'suchuan.limited')
  assert.throws(() => visibleOrders(db, limited), { status: 403 })
  assert.throws(() => actOnOrder(db, limited, 'O-1001', accept), { status: 403 })
  assert.deepEqual(orderDetail(db, reader, 'O-1001').actions, [])
  assert.throws(() => actOnOrder(db, reader, 'O-1001', accept), { status: 403 })
  for (const name of ['jinhua.pro100', 'jinhua.limited']) {
    const staff = account('subbranch', name)
    assert.ok(!orderDetail(db, staff, 'O-1002').actions.includes('price'))
    assert.throws(() => actOnOrder(db, staff, 'O-1002', price), { status: 403 })
  }
  assert.throws(() => actOnOrder(db, jinhua, 'O-1002', cancel), { status: 403 })
  assert.throws(() => actOnOrder(db, account('admin', 'suchuan.pro200'), 'O-1002', cancel), {
    status: 403,
  })
  const changed = actOnOrder(db, account('subbranch', 'jinhua.pro200'), 'O-1002', price)
  assert.equal(changed.payable, price.amount)
  assert.equal(changed.paidAmount, 0)
  assert.equal(changed.adjustment, -1516.88)
  assert.match(changed.history.at(-1)!.message, /补活动差价/)
  assert.throws(() => actOnOrder(db, admin, changed.id, price), { status: 409 })
  assert.throws(() => actOnOrder(db, admin, 'O-1001', price), { status: 409 })
})

test('接单、发货与物流更正串行推进，旧版本和重复动作不增加流水', () => {
  const db = seedLedger()
  const before = orderDetail(db, admin, 'O-1001')
  assert.throws(() => actOnOrder(db, admin, before.id, { ...ship, version: 1 }), { status: 409 })
  const taken = actOnOrder(db, jinhua, before.id, accept)
  assert.equal(taken.accepted, true)
  assert.equal(taken.status, 'paid')
  assert.deepEqual(taken.actions, ['ship', 'address', 'remark'])
  assert.throws(() => actOnOrder(db, admin, before.id, accept), { status: 409 })
  assert.throws(() => actOnOrder(db, admin, before.id, { ...accept, version: 2 }), { status: 409 })
  assert.throws(() => actOnOrder(db, admin, before.id, { ...ship, trackingNo: '123' }), { status: 400 })
  const sent = actOnOrder(db, admin, before.id, ship)
  assert.equal(sent.status, 'shipped')
  assert.equal(sent.logistics?.trackingNo, ship.trackingNo)
  assert.throws(() => actOnOrder(db, jinhua, before.id, { ...ship, version: sent.version }), {
    status: 409,
  })
  assert.throws(() => actOnOrder(db, admin, before.id, { ...cancel, version: sent.version }), {
    status: 409,
  })
  const updated = actOnOrder(db, jinhua, before.id, {
    type: 'logistics',
    carrier: '中通快递',
    trackingNo: 'ZT78912345',
    version: sent.version,
  })
  assert.equal(updated.logistics?.shippedAt, sent.logistics?.shippedAt)
  assert.equal(updated.history.length, before.history.length + 3)
  assert.equal(orderDetail(db, admin, before.id).logistics?.carrier, '中通快递')
})

test('改收件信息仅限发货前，备注可清空，输入异常不会污染账本', () => {
  const db = seedLedger()
  const original = structuredClone(db)
  const change = {
    type: 'address',
    receiver: '夏雨',
    phone: '13800000088',
    address: '金华示例街 17 号',
    version: 1,
  } as const
  assert.throws(() => actOnOrder(db, jinhua, 'O-1006', change), { status: 409 })
  for (const invalid of [
    { ...change, phone: '1234' },
    { ...change, receiver: '   ' },
    { ...price, reason: '' },
    { ...price, amount: 10.123 },
    { ...price, amount: 0 },
    { ...price, amount: NaN },
    { type: 'remark', version: 1, remark: '字'.repeat(201) },
    { type: 'refund' },
  ]) {
    assert.throws(() => actOnOrder(db, admin, 'O-1002', invalid as OrderAction), { status: 400 })
  }
  assert.deepEqual(db, original)
  const edited = actOnOrder(db, jinhua, 'O-1001', change)
  assert.equal(edited.address, change.address)
  assert.equal(edited.phone, change.phone)
  const note = actOnOrder(db, admin, edited.id, { type: 'remark', remark: '先电话联系', version: 2 })
  assert.equal(note.remark, '先电话联系')
  assert.equal(actOnOrder(db, jinhua, edited.id, { type: 'remark', remark: '', version: 3 }).remark, '')
  assert.equal(orderDetail(db, admin, edited.id).version, 4)
})

test('关闭未付款单只回补订单所属门店的对应 SKU，重复关闭及在途库存均不受影响', () => {
  const db = seedLedger()
  const expected = structuredClone(db.catalog)
  const before = orderDetail(db, admin, 'O-1002')
  for (const line of before.items) {
    const sku = expected
      .find((p) => p.id === line.productId)!
      .byStore.jinhua.find((s) => s.id === line.skuId)!
    sku.stock += line.quantity
  }
  const closed = actOnOrder(db, admin, before.id, cancel)
  assert.equal(closed.status, 'cancelled')
  assert.equal(closed.cancelReason, cancel.reason)
  assert.throws(() => actOnOrder(db, admin, before.id, cancel), { status: 409 })
  assert.throws(() => actOnOrder(db, admin, before.id, { ...cancel, version: closed.version }), {
    status: 409,
  })
  assert.deepEqual(db.catalog, expected)
})

test('未付款单有失效规格时整单不释放，不能仅回补部分商品', () => {
  const db = seedLedger()
  const order = db.orders.find((o) => o.id === 'O-1002')!
  order.items[1].skuId = '已不存在的规格'
  const snapshot = structuredClone(db)
  assert.throws(() => actOnOrder(db, admin, order.id, cancel), { status: 409 })
  assert.deepEqual(db, snapshot)
})

test('已付款取消只进入退款审核，不伪造资金结果、签收或回补库存', () => {
  const db = seedLedger()
  const inventory = structuredClone(db.catalog)
  const pending = actOnOrder(db, admin, 'O-1001', cancel)
  assert.equal(pending.status, 'refund_pending')
  assert.equal(pending.paidAmount, 1299)
  assert.equal(pending.paymentMethod, '微信支付')
  assert.deepEqual(pending.actions, ['remark'])
  assert.deepEqual(db.catalog, inventory)
  assert.throws(() => actOnOrder(db, admin, pending.id, { ...accept, version: 2 }), { status: 409 })
  assert.throws(() => actOnOrder(db, admin, pending.id, { ...cancel, version: 2 }), { status: 409 })
  assert.equal(orderDetail(db, jinhua, pending.id).history.length, pending.history.length)
})

test('只有已接自提订单可在总店二次确认，交付不创建物流单也不代替顾客签收', () => {
  const db = seedLedger()
  const order = orderDetail(db, admin, 'O-1029')
  const pickup = { type: 'pickup', confirmed: true, version: 1 } as const
  assert.equal(order.deliveryMethod, 'pickup')
  assert.ok(order.actions.includes('pickup'))
  assert.ok(!order.actions.includes('ship') && !order.actions.includes('address'))
  assert.throws(() => actOnOrder(db, jinhua, order.id, pickup), { status: 403 })
  assert.throws(() => actOnOrder(db, admin, order.id, { ...ship, version: 1 }), { status: 409 })
  assert.throws(() => actOnOrder(db, admin, 'O-1004', pickup), { status: 409 })
  assert.throws(() => actOnOrder(db, admin, order.id, { type: 'pickup', version: 1 } as OrderAction), {
    status: 400,
  })
  const done = actOnOrder(db, admin, order.id, pickup)
  assert.equal(done.status, 'shipped')
  assert.equal(done.logistics, null)
  assert.deepEqual(done.actions, ['remark'])
  assert.match(done.history.at(-1)!.message, /到店自提/)
  assert.throws(() => actOnOrder(db, admin, order.id, { ...pickup, version: 2 }), { status: 409 })
})

test('工作台所需样例覆盖各店近七个上海自然日，不改变既有可用库存', () => {
  const db = seedLedger()
  for (const storeId of ['cloud', 'jinhua', 'hangzhou', 'shanghai']) {
    const days = new Set(
      db.orders
        .filter(
          (order) =>
            order.storeId === storeId && ['paid', 'shipped', 'completed'].includes(order.status),
        )
        .map((order) => new Date(Date.parse(order.createdAt) + 8 * 3600000).toISOString().slice(0, 10)),
    )
    assert.equal(days.size, 7)
  }
  const byStore = db.catalog.find((product) => product.id === 'SC-26103')!.byStore
  assert.deepEqual(
    ['cloud', 'jinhua', 'hangzhou'].map((id) => byStore[id].find((s) => s.size === 'M')!.stock),
    [96, 8, 3],
  )
})

test('批量接单同批存在跨店、冲突或重复行时，不写入前面已校验的订单', async () => {
  const { createMockApi } = await import('../packages/mocks/src/engine')
  const storage = new MemoryStorage()
  let token = ''
  const api = createMockApi('subbranch', () => token, storage)
  token = (await api.login('jinhua.chen', 'weact123')).token
  const first = { id: 'O-1001', version: 1 }
  const second = { id: 'O-1013', version: 1 }
  await assert.rejects(api.acceptOrders([first, first]), { status: 400 })
  await assert.rejects(api.acceptOrders([first, { id: 'O-1010', version: 1 }]), { status: 404 })
  await assert.rejects(api.acceptOrders([first, { ...second, version: 2 }]), { status: 409 })
  assert.equal((await api.order(first.id)).accepted, false)
  const results = await api.acceptOrders([first, second])
  assert.ok(results.length === 2 && results.every((order) => order.accepted && order.version === 2))
  await assert.rejects(api.acceptOrders([first, second]), { status: 409 })
})
