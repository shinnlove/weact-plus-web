import type {
  MallRedemptionAction,
  Profile,
  Redemption,
  RedemptionAction,
  RedemptionDraft,
} from '@weact/api'
import { mallStores, onlineStore, type Ledger } from './fixtures'
import { exchangePoints, postRedemptionPoints, requireActiveMember } from './members'
import { fail } from './productRules'
import { onShelf } from './shelf'

interface StoredRedemption {
  order: Redemption
  customerId: string
  requestId: string
  payload: string
}

export interface RedemptionState {
  records: StoredRedemption[]
}

function records(db: Ledger) {
  return db.redemptions?.records ?? []
}

/** 未签收前保留原仓位与规格，即使兑换后可用库存为零。 */
export function hasOpenRedemption(db: Ledger, productId: string, storeId?: string, skuId?: string) {
  return records(db).some(
    ({ order }) =>
      (order.status === 'pending' || order.status === 'delivered') &&
      order.productId === productId &&
      (storeId === undefined || order.storeId === storeId) &&
      (skuId === undefined || order.skuId === skuId),
  )
}

function fields(input: unknown, keys: string[]) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((k) => !keys.includes(k))
  )
    fail(400, '兑换请求字段不正确')
}

function text(value: string, label: string, max: number, allowEmpty = false) {
  if (typeof value !== 'string' || value.length > max || (!allowEmpty && !value.trim()))
    fail(400, '请检查' + label)
  return value.trim()
}

function draft(data: RedemptionDraft): RedemptionDraft {
  fields(data, [
    'requestId',
    'amount',
    'storeId',
    'productId',
    'skuId',
    'expectedLevel',
    'expectedPoints',
    'deliveryMethod',
    'receiver',
    'phone',
    'address',
  ])
  const { expectedLevel, expectedPoints, deliveryMethod, requestId } = data
  const { amount = 1 } = data
  if (
    !Number.isSafeInteger(amount) ||
    amount < 1 ||
    amount > 999999999 ||
    amount * expectedPoints > 2147483647
  )
    fail(400, '积分或数量超出有效范围')
  if (![1, 2, 3].includes(expectedLevel)) fail(400, '会员等级不正确')
  if (!Number.isInteger(expectedPoints) || expectedPoints <= 0 || expectedPoints > 999999)
    fail(400, '换购积分须为 1 到 999999 的整数')
  if (deliveryMethod !== 'pickup' && deliveryMethod !== 'express') fail(400, '请选择配送方式')
  const phone = text(data.phone, '手机号码', 11)
  if (!/^1[3-9]\d{9}$/.test(phone)) fail(400, '请填写 11 位手机号码')
  if (typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{8,80}$/.test(requestId))
    fail(400, '兑换请求编号无效')
  return {
    requestId,
    ...(amount !== 1 && { amount }),
    expectedLevel,
    expectedPoints,
    deliveryMethod,
    phone,
    storeId: text(data.storeId, '门店', 80),
    productId: text(data.productId, '商品', 80),
    skuId: text(data.skuId, '规格', 80),
    receiver: text(data.receiver, '收件人', 40),
    address: text(data.address, '收货地址', 180, deliveryMethod === 'pickup'),
  }
}

export function redeemPoints(db: Ledger, customerId: string, data: RedemptionDraft): Redemption {
  const input = draft(data)
  const { requestId, storeId, productId, skuId, deliveryMethod } = input
  // 固定字段顺序后比较。先处理重试，因为第一次成功后等级、可用积分和库存可能已经变化。
  const payload = JSON.stringify(input)
  const replay = records(db).find((r) => r.customerId === customerId && r.requestId === requestId)
  if (replay) {
    if (replay.payload !== payload) fail(409, '兑换请求编号已使用，请核对已有兑换单')
    return structuredClone(replay.order)
  }
  const member = requireActiveMember(db, customerId)
  const store = mallStores.find((s) => s.id === storeId) ?? fail(404, '未找到该门店')
  if (store.id === onlineStore.id && deliveryMethod !== 'express') fail(400, '线上云总店仅支持快递')
  const product = db.catalog.find((p) => p.id === productId && onShelf(p, storeId))
  if (!product) fail(404, '该商品已下架或不在本店销售')
  if (product.delivery === 'pickup' && deliveryMethod !== 'pickup') fail(400, '该商品仅支持到店自提')
  const points = exchangePoints(product, member.level)
  if (input.expectedLevel !== member.level || points !== input.expectedPoints)
    fail(409, '会员等级或兑换规则已变更，请重新确认')
  const sku = product.byStore[storeId].find((s) => s.id === skuId) ?? fail(400, '商品与规格不匹配')
  const amount = input.amount ?? 1
  if (!Number.isSafeInteger(sku.stock) || sku.stock < amount) fail(409, '所选规格库存不足')
  const order: Redemption = {
    id: 'RD' + crypto.randomUUID().replaceAll('-', '').slice(-16).toUpperCase(),
    version: 1,
    createdAt: new Date().toISOString(),
    status: 'pending',
    storeId,
    storeName: store.name,
    productId,
    productName: product.name,
    code: product.code,
    image: product.image,
    skuId,
    color: sku.color,
    size: sku.size,
    points: points * amount,
    ...(amount !== 1 && { amount }),
    levelName: member.levelName,
    deliveryMethod,
    receiver: input.receiver,
    phone: input.phone,
    address: deliveryMethod === 'pickup' ? '到店自提' : input.address,
  }
  // 积分、原仓库存和兑换单由分发器在一次账本写入内提交，兑换不产生现金订单或导购提成。
  postRedemptionPoints(db, customerId, order, 'redeem', order.createdAt, '顾客本人')
  sku.stock -= amount
  const state = (db.redemptions ??= { records: [] })
  state.records.unshift({ order, customerId, requestId, payload })
  return structuredClone(order)
}

function visibleTo(actor: Profile, write = false) {
  if (
    !actor.permissions.includes('redemption:read') ||
    (write && !actor.permissions.includes('redemption:write'))
  )
    fail(403, '无兑换单操作权限')
  return ({ order }: StoredRedemption) =>
    actor.scope === 'admin' || (order.storeId !== onlineStore.id && order.storeId === actor.storeId)
}

export function redemptions(db: Ledger, actor: Profile): Redemption[] {
  return structuredClone(
    records(db)
      .filter(visibleTo(actor))
      .map((r) => r.order),
  )
}

export function mallRedemptions(db: Ledger, customerId: string): Redemption[] {
  return structuredClone(
    records(db)
      .filter((r) => r.customerId === customerId)
      .map((r) => r.order),
  )
}

function checkVersion(order: Redemption, data: RedemptionAction | MallRedemptionAction) {
  if (!Number.isSafeInteger(data?.version) || data.version < 1) fail(400, '兑换单版本号无效')
  if (order.version !== data.version) fail(409, '兑换单已更新，请刷新重试')
}

function cancel(
  db: Ledger,
  { order, customerId }: StoredRedemption,
  data: Extract<RedemptionAction, { type: 'cancel' }>,
  operator: string,
) {
  fields(data, ['version', 'type', 'reason'])
  const reason = text(data.reason, '取消原因', 120)
  if (order.status !== 'pending') fail(409, '只能取消待交付的兑换单')
  const sku = db.catalog
    .find((p) => p.id === order.productId)
    ?.byStore[order.storeId]?.find((s) => s.id === order.skuId)
  if (
    !sku ||
    !Number.isSafeInteger(sku.stock) ||
    sku.stock < 0 ||
    !Number.isSafeInteger(sku.stock + (order.amount ?? 1))
  )
    fail(409, '原门店库存记录异常，请核对规格')
  const at = new Date().toISOString()
  postRedemptionPoints(db, customerId, order, 'return', at, operator)
  sku.stock += order.amount ?? 1
  order.reason = reason
  order.status = 'cancelled'
  order.cancelledAt = at
  order.version++
  return structuredClone(order)
}

export function actOnRedemption(
  db: Ledger,
  actor: Profile,
  id: string,
  data: RedemptionAction,
): Redemption {
  const visible = visibleTo(actor, true)
  const record = records(db).find((r) => r.order.id === id && visible(r)) ?? fail(404, '未找到兑换单')
  const { order } = record
  checkVersion(order, data)
  if (data.type === 'cancel') return cancel(db, record, data, actor.name)
  if (order.status !== 'pending') fail(409, '该兑换单不在待交付状态')
  if (data.type === 'ship') {
    fields(data, ['type', 'version', 'carrier', 'trackingNo'])
    if (order.deliveryMethod !== 'express') fail(409, '自提兑换单不可快递发货')
    const carrier = text(data.carrier, '快递公司', 30)
    const { trackingNo } = data
    if (
      typeof trackingNo !== 'string' ||
      !/^[A-Za-z0-9-]{6,40}$/.test(trackingNo) ||
      !/[A-Za-z0-9]/.test(trackingNo)
    )
      fail(400, '运单号须为 6 至 40 位字母、数字或连字符，不能全为连字符')
    order.carrier = carrier
    order.trackingNo = trackingNo
  } else if (data.type === 'pickup') {
    fields(data, ['type', 'version', 'confirmed'])
    if (order.deliveryMethod !== 'pickup') fail(409, '快递兑换单不可自提交付')
    if (data.confirmed !== true) fail(400, '请先确认已向顾客交付商品')
  } else fail(400, '无效的商户兑换单操作')
  order.status = 'delivered'
  order.deliveredAt = new Date().toISOString()
  order.version++
  return structuredClone(order)
}

export function actOnMallRedemption(
  db: Ledger,
  customerId: string,
  id: string,
  data: MallRedemptionAction,
): Redemption {
  const record =
    records(db).find((r) => r.order.id === id && r.customerId === customerId) ??
    fail(404, '未找到兑换单')
  const { order } = record
  checkVersion(order, data)
  if (data.type === 'cancel') return cancel(db, record, data, '顾客本人')
  fields(data, ['type', 'version'])
  if (data.type !== 'receive') fail(400, '无效的顾客兑换单操作')
  if (order.status !== 'delivered') fail(409, '请等待商家发货或交付')
  order.status = 'completed'
  order.completedAt = new Date().toISOString()
  order.version++
  return structuredClone(order)
}
