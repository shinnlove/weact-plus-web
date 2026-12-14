import assert from 'node:assert/strict'
import test from 'node:test'
import type { CouponDraft, RedemptionDraft } from '@weact/api'
import { profileFor, seedLedger, users } from '../packages/mocks/src/fixtures'
import { claimCoupon, coupons, createCoupon, wallet, checkCoupon } from '../packages/mocks/src/coupons'
import { memberCenter, memberProgram, updateMemberProgram } from '../packages/mocks/src/members'
import { redeemPoints, actOnMallRedemption } from '../packages/mocks/src/redemptions'
const admin = profileFor('admin', users.admin[0])
const branch = profileFor('subbranch', users.subbranch[0])
const customer = 'demo-customer'
const terms: CouponDraft = {
  name: '金华店冬季双券',
  kind: 'cash',
  value: 30,
  threshold: 300,
  limit: 100,
  channel: 'both',
  storeIds: ['jinhua'],
  productIds: [],
  ownStoreOnly: true,
  originalOnly: true,
  perClaim: 2,
  maxRecipients: 1,
  internalRemark: '仅内部',
  advertise: '冬装',
  startsAt: new Date(Date.now() - 10000).toISOString(),
  endsAt: new Date(Date.now() + 86400000).toISOString(),
}

test('PHP 多张领券模拟整批发放，不分拆尾数，隐藏顾客名单和内部备注，折扣价拒绝正价券', () => {
  const db = seedLedger()
  for (const bad of [
    { perClaim: 0 },
    { perClaim: 500 },
    { maxRecipients: -5 },
    { cover: 'http://invalid' },
    { perClaim: 1.2 },
  ])
    assert.throws(() => createCoupon(db, admin, { ...terms, ...bad }), { status: 400 })
  const { id } = createCoupon(db, admin, terms)
  const result = claimCoupon(db, customer, id, 'jinhua')
  const available = wallet(db, customer, 'jinhua').tickets.filter((t) => t.campaign.id === id)
  assert.equal(available.length, 2)
  assert.notEqual(available[0].code, available[1].code)
  for (const hidden of ['internalRemark', 'recipients', 'maxRecipients', 'limit'])
    assert.ok(!(hidden in result.campaign))
  assert.equal(result.campaign.advertise, '冬装')
  assert.equal(coupons(db, admin)[0].recipients?.[0].count, 2)
  assert.equal(coupons(db, admin)[0].status, 'exhausted')
  assert.throws(() => claimCoupon(db, 'other', id, 'jinhua'), { status: 409 })
  assert.throws(() => claimCoupon(db, customer, id, 'jinhua'), { status: 409 })
  assert.throws(
    () =>
      checkCoupon(db, branch, {
        code: result.code!,
        pin: result.pin!,
        productId: 'SC-26103',
        quantity: 1,
        pri: 0,
      }),
    /正价/,
  )
  const odd = createCoupon(db, admin, { ...terms, maxRecipients: 0, limit: 3 })
  claimCoupon(db, customer, odd.id, 'jinhua')
  assert.throws(() => claimCoupon(db, 'other', odd.id, 'jinhua'), { status: 409 })
  assert.equal(coupons(db, admin)[0].claimed, 2)
})

test('会员卡拒绝脚本、外链和跨端越权，更新沿用既有版本校验', () => {
  const db = seedLedger()
  const program = memberProgram(db, admin)
  for (const image of ['data:image/svg+xml;base64,AAAA', 'https://invalid', 'javascript:test'])
    assert.throws(() => updateMemberProgram(db, admin, { ...program, cover: image }), { status: 400 })
  assert.throws(() => updateMemberProgram(db, branch, program), { status: 403 })
  updateMemberProgram(db, admin, { ...program, benefits: '冬装试穿' })
  assert.equal(memberCenter(db, customer).program.benefits, '冬装试穿')
  assert.throws(() => updateMemberProgram(db, admin, program), { status: 409 })
})

test('积分兑换一行同规格多件，积分与库存整笔扣回，重试不得换量', () => {
  const db = seedLedger()
  const product = db.catalog.find((p) => p.id === 'SC-26126')!
  const sku = product.byStore.jinhua.find((s) => s.id === 'SC-26126-OT-M')!
  product.exchangeRules![0].points = 120
  const input: RedemptionDraft = {
    requestId: 'winter-demo-001',
    storeId: 'jinhua',
    productId: product.id,
    skuId: sku.id,
    expectedLevel: 1,
    expectedPoints: 120,
    amount: 2,
    deliveryMethod: 'pickup',
    receiver: '小禾',
    phone: '13800061001',
    address: '',
  }
  const stock = sku.stock
  for (const amount of [0, 1.1, -1, 999999999])
    assert.throws(() => redeemPoints(db, customer, { ...input, amount }), { status: 400 })
  assert.throws(() => redeemPoints(db, customer, { ...input, amount: 3 }), /积分不足/)
  assert.throws(() => redeemPoints(db, customer, { ...input, amount: stock + 1 }), /库存不足/)
  const order = redeemPoints(db, customer, input)
  assert.equal(order.points, 240)
  assert.equal(sku.stock, stock - 2)
  assert.equal(memberCenter(db, customer).member.points, 60)
  assert.equal(redeemPoints(db, customer, input).id, order.id)
  assert.throws(() => redeemPoints(db, customer, { ...input, amount: 1 }), { status: 409 })
  actOnMallRedemption(db, customer, order.id, { type: 'cancel', version: 1, reason: '换码' })
  assert.equal(sku.stock, stock)
  assert.equal(memberCenter(db, customer).member.points, 300)
})

test('按领取时刻计时，停发不缩短已领券期限，券到期后拒绝使用', () => {
  const db = seedLedger()
  const { id } = createCoupon(db, admin, { ...terms, daysAfterClaim: 7, perClaim: 1 })
  const t = claimCoupon(db, customer, id, 'jinhua')
  assert.equal(Date.parse(t.campaign.endsAt) - Date.parse(t.claimedAt), 7 * 86400000)
  const ticket = db.coupons!.tickets.find((row) => row.id === t.id)!
  ticket.claimedAt = new Date(Date.now() - 8 * 86400000).toISOString()
  assert.equal(wallet(db, customer, 'jinhua').tickets.find((r) => r.id === t.id)?.status, 'expired')
  assert.throws(
    () =>
      checkCoupon(db, branch, {
        code: t.code!,
        pin: t.pin!,
        productId: 'SC-26103',
        quantity: 1,
        pri: 1,
      }),
    /有效期/,
  )
})

test('删除等级前检查会员归属，空级别可移除和重新设置', () => {
  const db = seedLedger()
  const program = memberProgram(db, admin)
  program.tiers[2].removed = true
  assert.throws(() => updateMemberProgram(db, admin, program), /调整正在使用/)
  db.members!.records = db.members!.records.filter((m) => m.level !== 3)
  const saved = updateMemberProgram(db, admin, program)
  assert.equal(saved.tiers[2].removed, true)
  saved.tiers[2].removed = false
  assert.ok(!updateMemberProgram(db, admin, saved).tiers[2].removed)
})

test('特价券要求绑定商品，逐件按商品单价减券后价，禁止错误范围', () => {
  const db = seedLedger()
  const special: CouponDraft = {
    ...terms,
    kind: 'special',
    value: 899,
    perClaim: 1,
    originalOnly: false,
    instruction: '指定大衣可用',
  }
  assert.throws(() => createCoupon(db, admin, special), /绑定商品/)
  const { id } = createCoupon(db, admin, { ...special, productIds: ['SC-26103'] })
  const ticket = claimCoupon(db, customer, id, 'jinhua')
  const data = { code: ticket.code!, pin: ticket.pin!, productId: 'SC-26103', quantity: 2 }
  const quote = checkCoupon(db, branch, data)
  assert.equal(quote.payable, 899 * 2)
  assert.equal(quote.amount, (1299 - 899) * 2)
  assert.throws(() => checkCoupon(db, branch, { ...data, productId: 'SC-26086' }), /适用商品/)
})
