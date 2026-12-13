import { syncOrderPoints } from './members'
import type { Order, Profile, Refund, RefundReview } from '@weact/api'
import type { Ledger } from './fixtures'
import { fail, withinRefundWindow } from './inventory'
import { beginRefund, claimDelay, findOrder, orderDetail, prepareRestock, visibleOrders } from './orders'

export { upgradeRefunds } from './orders'

function requireRefundRead(actor: Profile) {
  if (!actor.permissions.includes('refund:read')) fail(403, '无售后查询权限')
}

export function visibleRefunds(db: Ledger, actor: Profile): Order[] {
  requireRefundRead(actor)
  // 复用订单的登录门店过滤，不接受前端传入的归属门店。
  return visibleOrders(db, actor)
    .filter((row) => row.refund)
    .sort((a, b) => Date.parse(b.refund!.appliedAt) - Date.parse(a.refund!.appliedAt))
}

function validate(order: Order, input: unknown, allowed: string[]) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => key !== 'version' && !allowed.includes(key))
  )
    fail(400, '退款请求字段不正确')
  const data = input as Record<string, unknown>
  if (typeof data.version !== 'number' || !Number.isSafeInteger(data.version) || data.version <= 0)
    fail(400, '请提供有效的订单版本号')
  if (data.version !== order.version) fail(409, '订单信息已更新，请刷新后重试')
  return data
}

function reason(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 200)
    fail(400, '请填写 1 至 200 字的原因')
  return value.trim()
}

function record(order: Order, at: string, operator: string, message: string) {
  order.history.push({ at, operator, message })
  order.version++
  return order
}

/** 订单由商城按登录顾客查得。履约阶段和签收时间来自账本，不能由申请方指定。 */
export function applyRefund(order: Order, input: unknown, now = Date.now()) {
  const data = validate(order, input, ['reason'])
  const note = reason(data.reason)
  if (order.status === 'completed' && !withinRefundWindow(order, now))
    fail(409, '签收时间无效或已超过签收后 7 天的退款申请期限')
  const at = new Date(now).toISOString()
  beginRefund(order, 'customer', note, at)
  return record(order, at, '顾客', '申请退款 · ' + note)
}

function pending(order: Order) {
  if (order.status !== 'refund_pending' || order.refund?.status !== 'pending')
    fail(409, '没有待审核的退款申请，请刷新订单')
  return order.refund
}

/**
 * 整单撤销，协商金额可扣除邮费。已交付时商家同意表示已验收退货；
 * 顾客超时申领只能触发退款，不能代替门店确认收货。
 * Mock 模拟一笔成功回执。真实支付环境应在服务端收到确认后再执行这些动作。
 */
function settle(
  db: Ledger,
  order: Order,
  refund: Refund,
  amount: number,
  resolution: 'merchant' | 'timeout',
  operator: string,
  at: string,
) {
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    Number(amount.toFixed(2)) !== amount ||
    !Number.isFinite(order.paidAmount) ||
    amount > order.paidAmount
  )
    fail(400, '退款金额须大于零、不超过实付金额，最多保留两位小数')
  const restocked = refund.previousStatus === 'paid' || resolution === 'merchant'
  if (restocked) prepareRestock(db, order)()
  order.status = 'refunded'
  order.refund = { ...refund, status: 'refunded', amount, resolution, resolvedAt: at, restocked }
  // 保留下单时返分、导购提成快照。只有签收时已获得的积分才记录冲回。
  const details = [
    resolution === 'timeout' ? '商家超时未响应，顾客申领' : '商家同意整单撤销',
    '模拟退款 ¥' + amount.toFixed(2),
    restocked ? '已回补原仓库存' : '未验收退货，未回补可售库存',
  ]
  if (refund.previousStatus === 'completed' && order.rewardPoints)
    details.push('冲回 ' + order.rewardPoints + ' 积分')
  if (order.commission) details.push('取消预计提成 ¥' + order.commission.toFixed(2))
  syncOrderPoints(db, order)
  return record(order, at, operator, details.join(' · '))
}

export function claimRefund(db: Ledger, order: Order, input: unknown, now = Date.now()) {
  validate(order, input, [])
  const refund = pending(order)
  if (refund.source !== 'customer') fail(409, '仅顾客本人发起的申请可以超时申领')
  // 以服务端保存的申请时间重算，不接受客户端传入的超时时间或退款金额。
  if (!(now >= Date.parse(refund.appliedAt) + claimDelay))
    fail(409, '商家满 72 小时未处理后才可申领退款')
  return settle(db, order, refund, order.paidAmount, 'timeout', '顾客', new Date(now).toISOString())
}

export function reviewRefund(
  db: Ledger,
  actor: Profile,
  id: string,
  input: RefundReview,
  now = Date.now(),
): Order {
  requireRefundRead(actor)
  if (actor.scope !== 'admin' || !actor.permissions.includes('refund:review'))
    fail(403, '仅有审批权限的云总店账号可审核退款')
  const order = findOrder(db, actor, id)
  const approve = input?.decision === 'approve'
  validate(order, input, approve ? ['decision', 'amount', 'received'] : ['decision', 'reason'])
  const refund = pending(order)
  const at = new Date(now).toISOString()
  const operator = actor.name + ' · ' + actor.role
  if (approve) {
    if ((refund.previousStatus !== 'paid' || input.received !== undefined) && input.received !== true)
      fail(400, '请先确认已验收整单退回商品')
    settle(db, order, refund, input.amount, 'merchant', operator, at)
  } else if (input.decision === 'reject') {
    const rejectionReason = reason(input.reason)
    order.status = refund.previousStatus
    order.cancelReason = ''
    order.refund = { ...refund, status: 'rejected', rejectionReason, resolvedAt: at }
    record(order, at, operator, '拒绝退款，恢复履约 · ' + rejectionReason)
  } else {
    fail(400, '请选择通过或拒绝退款')
  }
  return orderDetail(db, actor, id)
}
