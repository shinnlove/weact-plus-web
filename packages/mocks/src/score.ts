import type {
  MemberLevel,
  Profile,
  Redemption,
  ScoreRule,
  ScoreOrder,
  ScoreOffer,
  ScoreSku,
} from '@weact/api'
import { cloud, type Ledger, type StockedProduct } from './fixtures'
import { addresses } from './addresses'
import { postRedemptionPoints, memberById } from './members'
import { fail } from './productRules'

type RuleIndex = { id: string; removed: boolean }
export type ScoreRules = Record<string, RuleIndex>

function id() {
  return crypto.randomUUID().replaceAll('-', '')
}
// 兼容旧演示账本的等级数组。软删除后重新启用仍使用该行原 ID。
function index(db: Ledger, product: StockedProduct, level: number) {
  const keys = (db.scoreRules ??= {})
  return (keys[product.id + '/' + level] ??= { id: id(), removed: false })
}
export function removeScoreRules(db: Ledger, product: StockedProduct) {
  for (const rule of rules(db, product)) index(db, product, rule.member_level).removed = true
}
function rules(db: Ledger, product: StockedProduct): ScoreRule[] {
  const result: ScoreRule[] = []
  for (const r of product.exchangeRules ?? []) {
    const existing = db.scoreRules?.[product.id + '/' + r.level]
    if (!r.enabled && !r.points && (!existing || existing.removed)) continue
    const entry = index(db, product, r.level)
    if (r.enabled) entry.removed = false
    if (!entry.removed)
      result.push({
        rule_id: entry.id,
        member_level: r.level,
        score_amount: r.points,
        is_use: r.enabled ? 1 : 0,
      })
  }
  return result.sort((a, b) => a.member_level - b.member_level)
}

const unavailable = '记录不存在、已停用或当前用户没有权限'
class BusinessError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message)
  }
}
function check(condition: unknown, code = 10004, message = unavailable): asserts condition {
  if (!condition) throw new BusinessError(code, message)
}
function available(db: Ledger, pid: string) {
  const p = db.catalog.find((x) => !x.recycledAt && x.id === pid)
  check(p)
  return p
}
function displayed(p: StockedProduct) {
  return (p.score_onshelf ?? Number(p.exchangeEnabled)) === 1 && p.exchangeEnabled
}
// v06 新建规格用 SKU-<UUID>，地址用 UUID。Java 的编号上限 32 位，映射只用于演示报文，不改旧主键。
function wireId(value: string) {
  return /^(?:SKU-)?[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)
    ? value.replace(/^SKU-/, '').replaceAll('-', '')
    : value
}
function skus(db: Ledger, p: StockedProduct): ScoreSku[] {
  return p.byStore[cloud].map((s) => {
    const sold = (db.redemptions?.records ?? []).reduce(
      (count, { order }) =>
        count +
        (order.storeId === cloud &&
        order.status !== 'cancelled' &&
        order.productId === p.id &&
        order.skuId === s.id
          ? (order.amount ?? 1)
          : 0),
      0,
    )
    return {
      sizecolor_id: wireId(s.id),
      skuId: wireId(s.id),
      product_color: s.color,
      product_size: s.size,
      available: s.stock,
      sku_storage_left: s.stock,
      score_sell_amount: sold,
    }
  })
}
function ok<T>(data: T) {
  return { errCode: 0, errMsg: 'ok', data }
}
function integer(form: URLSearchParams, field: string, fallback?: number) {
  const value = form.get(field)
  if (value === null && fallback !== undefined) return fallback
  if (value === null || !/^-?\d+$/.test(value) || +value > 2147483647 || +value < -2147483648)
    fail(400, field + ' 需要整数')
  return Number(value)
}
function updateRule(db: Ledger, form: URLSearchParams, create: boolean) {
  const points = integer(form, 'score_amount'),
    enabled = integer(form, 'is_use', create ? 1 : undefined)
  let product: StockedProduct, level: number
  if (create) {
    level = integer(form, 'member_level')
    check(level >= 1 && level <= 3, 10001, '会员等级应为 1、2、3')
  } else level = 0
  check(
    (enabled === 0 || enabled === 1) && points >= 0 && (!enabled || points > 0),
    10003,
    '生效规则需要正整数积分',
  )
  if (create) product = available(db, form.get('product_id') ?? '')
  else {
    const rid = form.get('rule_id')
    const match = db.catalog.find((p) => {
      if (p.recycledAt) return false
      const rule = rules(db, p).find((x) => x.rule_id === rid)
      if (!rule) return false
      level = rule.member_level
      return true
    })
    check(match)
    product = match
  }
  const record = index(db, product, level)
  record.removed = false
  // 保存规则不会自动上架。旧账本若没有独立陈列字段，先固化原状态。
  product.score_onshelf ??= product.exchangeEnabled ? 1 : 0
  const next = { level: level as MemberLevel, enabled: !!enabled, points }
  product.exchangeRules = ([1, 2, 3] as const).map((n) =>
    n === level
      ? next
      : (product.exchangeRules?.find((x) => x.level === n) ?? { level: n, enabled: false, points: 0 }),
  )
  product.exchangeEnabled = product.exchangeRules.some((x) => x.enabled)
  return ok(create ? { rule_id: record.id } : true)
}
function offers(db: Ledger, form: URLSearchParams) {
  const level = integer(form, 'querytype', 1),
    offset = integer(form, 'nextstart', 0)
  check(level >= 0 && level <= 3 && offset >= 0, 10001, '积分专区或起始位置无效')
  const rows: ScoreOffer[] = []
  for (const p of db.catalog) {
    if (p.recycledAt || !displayed(p)) continue
    for (const r of rules(db, p)) {
      if (!r.is_use || (level && r.member_level !== level)) continue
      rows.push({
        product_id: p.id,
        product_name: p.name,
        product_type: p.kind === 'apparel' ? 2 : 1,
        product_number: p.code,
        macro_path: p.image,
        rule_id: r.rule_id,
        member_level: r.member_level,
        score_amount: r.score_amount,
      })
    }
  }
  const prolist = rows
    .sort((a, b) => b.score_amount - a.score_amount || a.rule_id.localeCompare(b.rule_id))
    .slice(offset, offset + 10)
  return { ...ok({ prolist }), nextstart: offset + prolist.length }
}

function orderConfirm(db: Ledger, customerId: string, form: URLSearchParams, key: string) {
  const raw = form.get('shoppingListJson')
  const send = integer(form, 'sendType', 0)
  const deliveryId = send === 0 ? (form.get('deliveryId') ?? '') : ''
  let receiver = send === 1 ? (form.get('receiveName') ?? '') : ''
  let phone = send === 1 ? (form.get('receiveCellphone') ?? '') : ''
  check(/^[A-Za-z0-9_-]{1,64}$/.test(key), 10001, '需要当前兑换请求的 Idempotency-Key')
  check(raw !== null && raw.length <= 4096, 10001, '积分兑换商品参数无效')
  check(send === 0 || send === 1, 10005, '配送方式无效')
  if (send === 0) check(deliveryId && deliveryId.length <= 32, 10006, '需要选择收货地址')
  else
    check(
      receiver.trim() && receiver.length <= 50 && /^[0-9+ -]{6,18}$/.test(phone),
      10008,
      '自提联系人或电话无效',
    )
  let rows: unknown
  try {
    rows = JSON.parse(raw)
  } catch {
    throw new BusinessError(10001, '兑换商品 JSON 格式无效')
  }
  check(
    Array.isArray(rows) &&
      rows.length === 1 &&
      rows[0] &&
      typeof rows[0] === 'object' &&
      !Array.isArray(rows[0]),
    10001,
    '一次兑换仅支持一个规格',
  )
  const item = rows[0] as Record<string, unknown>
  function field(name: string, digits = false) {
    const value = item[name]
    const val = typeof value === 'string' || typeof value === 'number' ? String(value) : ''
    if (digits) check(/^[0-9]{1,9}$/.test(val), 10003, '积分、等级和数量应为正整数')
    else check(/^[a-zA-Z0-9_-]{1,32}$/.test(val), 10001, '商品、SKU 或规则编号无效')
    return val
  }
  const productId = field('product_id'),
    skuId = field('skuId'),
    rule = field('rule_id')
  const level = +field('member_level', true),
    unit = +field('score_amount', true),
    amount = +field('amount', true)
  const points = amount * unit
  check(
    level >= 1 && level <= 3 && amount > 0 && unit > 0 && points <= 2147483647,
    10003,
    '积分、等级或数量超出有效范围',
  )
  const payload = JSON.stringify([
    productId,
    skuId,
    rule,
    unit,
    level,
    amount,
    send,
    deliveryId,
    receiver,
    phone,
  ])
  const buyer = memberById(db, customerId)
  const previous = db.redemptions?.records.find(
    (x) => x.customerId === customerId && x.requestId === key,
  )
  if (previous) {
    check(previous.payload === payload, 10001, '同一兑换请求号已用于其他内容')
    return ok({ oid: previous.order.id, score_pay: previous.order.points })
  }
  if (!buyer.enabled) fail(403, '会员已停用，请联系门店')
  check(buyer.level >= level && buyer.points >= points, 10002, '会员等级或可用积分不足')
  const product = available(db, productId)
  check(displayed(product))
  check(
    rules(db, product).some(
      (r) => r.rule_id === rule && r.member_level === level && r.is_use === 1 && r.score_amount === unit,
    ),
    10004,
    '兑换规则已更改，请刷新后确认',
  )
  const sku = product.byStore[cloud].find((s) => wireId(s.id) === skuId)
  check(sku)
  let address = '顾客到店自提'
  if (send === 0) {
    const saved = addresses(db, customerId).find((a) => wireId(a.id) === deliveryId)
    check(saved)
    receiver = saved.receiver
    phone = saved.phone
    address = [
      saved.province,
      saved.city === saved.province ? '' : saved.city,
      saved.district,
      saved.detail,
    ].join('')
    check(receiver && phone && address, 10007, '收货资料不完整')
  }
  check(Number.isSafeInteger(sku.stock) && sku.stock >= amount, 10010, '该规格可兑换库存不足')
  const order: Redemption = {
    id: id(),
    version: 1,
    createdAt: new Date().toISOString(),
    status: 'pending',
    storeId: cloud,
    storeName: '总部积分商城',
    productId,
    productName: product.name,
    code: product.code,
    image: product.image,
    skuId: sku.id,
    color: sku.color,
    size: sku.size,
    points,
    amount,
    levelName: buyer.levelName,
    deliveryMethod: send ? 'pickup' : 'express',
    receiver,
    phone,
    address,
  }
  postRedemptionPoints(db, customerId, order, 'redeem', order.createdAt, '顾客本人')
  sku.stock -= amount
  const state = (db.redemptions ??= { records: [] })
  state.records.unshift({ order, customerId, requestId: key, payload })
  return ok({ oid: order.id, score_pay: points })
}

function history(db: Ledger, customerId: string | undefined, form: URLSearchParams) {
  const offset = integer(form, 'nextstart', 0)
  check(offset >= 0, 10001, '起始位置无效')
  return ok<ScoreOrder[]>(
    (db.redemptions?.records ?? [])
      .filter(
        (r) =>
          r.order.storeId === cloud &&
          r.order.status !== 'cancelled' &&
          (!customerId || r.customerId === customerId),
      )
      .slice(offset, offset + 30)
      .map(({ order: o }) => ({
        order_id: o.id,
        visual_number: 'S' + o.id,
        order_time: Math.floor(Date.parse(o.createdAt) / 1000),
        score_pay: o.points,
        logistics_method: o.deliveryMethod === 'express' ? 0 : 1,
        normal_status: o.status === 'completed' ? 3 : o.status === 'delivered' ? 2 : 1,
        tracking_number: o.trackingNo ?? null,
        receive_person: o.receiver,
        receive_tel: o.phone,
        receive_address: o.address,
        items: [
          {
            order_id: o.id,
            product_id: o.productId,
            product_name: o.productName,
            pro_color: o.color,
            pro_size: o.size,
            amount: o.amount ?? 1,
            unit_score: o.points / (o.amount ?? 1),
          },
        ],
      })),
  )
}
function fulfill(db: Ledger, customerId: string | undefined, form: URLSearchParams) {
  const order = db.redemptions?.records.find(
    (r) =>
      r.order.id === form.get('oid') &&
      r.order.storeId === cloud &&
      (!customerId || customerId === r.customerId),
  )?.order
  check(order && order.status !== 'cancelled')
  if (customerId) {
    if (order.status === 'completed') return ok(true)
    check(order.status === 'delivered', 10003, '商家尚未发货或备货')
    order.status = 'completed'
    order.completedAt = new Date().toISOString()
  } else {
    const pickup = order.deliveryMethod === 'pickup'
    const tracking = pickup ? '' : (form.get('tracking_number') ?? '')
    check(pickup || (tracking.trim() && tracking.length <= 64), 10006, '快递履约需要运单号')
    if (order.status !== 'pending') {
      check((order.trackingNo ?? '') === tracking, 10006, '该订单已使用其他运单发货')
      return ok(true)
    }
    order.status = 'delivered'
    order.deliveredAt = new Date().toISOString()
    order.trackingNo = tracking
  }
  order.version++
  return ok(true)
}
const methods: Record<string, string[]> = {
  '/Admin/ScoreProductManageRequest/getScoreProductStorage': ['GET', 'POST'],
  '/Admin/ScoreProductManageRequest/saveRule': ['POST'],
  '/Admin/ScoreProductManageRequest/changeProductExchangeRule': ['POST'],
  '/Admin/ScoreProductManage/orderList': ['GET'],
  '/Admin/ScoreProductManage/deliverConfirm': ['POST'],
  '/Home/MemberHandle/customerScoreShop': ['GET', 'POST'],
  '/Home/MemberHandle/requestProExchangeList': ['GET', 'POST'],
  '/Home/ProductView/scoreProductShow': ['GET'],
  '/Home/ExchangeOrder/orderConfirm': ['POST'],
  '/Home/ExchangeOrder/myOrder': ['GET'],
  '/Home/ExchangeOrder/signExchangeReceiveOrder': ['POST'],
}
export function scoreRequest(
  db: Ledger,
  actor: Profile | undefined,
  customerId: string,
  method: string,
  req: { path: string; body?: string; contentType?: string; idempotencyKey?: string },
) {
  const { pathname: path, searchParams: form } = new URL(req.path, 'https://weact.invalid')
  if (!methods[path]) return
  if (!methods[path].includes(method)) fail(405, '请求方法不匹配')
  if (path.startsWith('/Admin/')) {
    if (actor?.scope !== 'admin' || actor.storeId !== cloud) fail(403, '请使用云总店账号')
    if (path.startsWith('/Admin/ScoreProductManage/')) {
      if (
        !actor.permissions.includes('redemption:read') ||
        (method === 'POST' && !actor.permissions.includes('redemption:write'))
      )
        fail(403, '无兑换单操作权限')
    } else if (
      !actor.permissions.includes('member:points') ||
      !actor.permissions.includes('product:write')
    )
      fail(403, '当前账号不能管理积分商品')
  } else if (actor) fail(403, '请使用顾客身份')
  if (method === 'POST') {
    if (req.contentType?.split(';')[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded')
      fail(415, '请使用表单提交')
    new URLSearchParams(req.body).forEach((v, k) => form.set(k, v))
  }
  try {
    switch (path) {
      case '/Admin/ScoreProductManageRequest/getScoreProductStorage': {
        const product = available(db, form.get('pid') ?? '')
        const skulist = skus(db, product)
        return ok({ skulist, detaillist: skulist, scorearealist: rules(db, product) })
      }
      case '/Admin/ScoreProductManageRequest/saveRule':
        return updateRule(db, form, true)
      case '/Admin/ScoreProductManageRequest/changeProductExchangeRule':
        return updateRule(db, form, false)
      case '/Home/MemberHandle/customerScoreShop':
      case '/Home/MemberHandle/requestProExchangeList':
        return offers(db, form)
      case '/Home/ProductView/scoreProductShow': {
        const p = available(db, form.get('product_id') ?? ''),
          level = integer(form, 'member_level')
        const r = rules(db, p).find((r) => r.member_level === level && r.is_use)
        check(displayed(p) && r)
        return ok({
          rule_id: r.rule_id,
          member_level: r.member_level,
          score_amount: r.score_amount,
          product_id: p.id,
          product_name: p.name,
          product_type: p.kind === 'apparel' ? 2 : 1,
          units: p.unit,
          html_description: '',
          preview_images: [{ macro_path: p.image, micro_path: p.image }],
          skulist: skus(db, p),
        })
      }
      case '/Home/ExchangeOrder/orderConfirm':
        return orderConfirm(db, customerId, form, req.idempotencyKey ?? '')
      case '/Admin/ScoreProductManage/orderList':
        return history(db, undefined, form)
      case '/Home/ExchangeOrder/myOrder':
        return history(db, customerId, form)
      case '/Admin/ScoreProductManage/deliverConfirm':
        return fulfill(db, undefined, form)
      case '/Home/ExchangeOrder/signExchangeReceiveOrder':
        return fulfill(db, customerId, form)
    }
  } catch (e) {
    if (e instanceof BusinessError) return { errCode: e.code, errMsg: e.message }
    throw e
  }
}
