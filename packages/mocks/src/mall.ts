import type { GiftClaim } from '@weact/api'
import { giftWallet, claimGift } from './gifts'
import type {
  MallCheckout,
  RedemptionDraft,
  MallRedemptionAction,
  SupportDraft,
  SupportFollowup,
  ReviewDraft,
  GuideSelection,
  ProfileUpdate,
  MallOrder,
  MallOrderLine,
  MallProduct,
  MallQuote,
  MallSelection,
  Order,
  OrderLine,
  Sku,
} from '@weact/api'
import { mallGuides, orderGuideId, selectGuide } from './guides'
import { memberCenter, updateProfile, syncOrderPoints, requireActiveMember } from './members'
import { addresses, saveAddress, deleteAddress } from './addresses'
import { mallRedemptions, redeemPoints, actOnMallRedemption } from './redemptions'
import { customerSupport, askSupport, followSupport } from './support'
import { orderReviews, submitReview, productReviews, guideReviews } from './reviews'
import { onShelf } from './shelf'
import { mallStores, type Ledger, type StockedProduct } from './fixtures'
import { closeUnpaid } from './orders'
import { applyRefund, claimRefund } from './refunds'
import { wallet, claimCoupon, discountCoupon, lockCoupon, useCoupon } from './coupons'
import { fail } from './inventory'

// 只在 Mock 分发器中识别此演示身份，商户会话和请求体中的顾客编号均不能用于访问。
const customerId = 'demo-customer'
function branch(id: string) {
  return mallStores.find((store) => store.id === id) ?? fail(404, '未找到该门店')
}

function findProduct(db: Ledger, storeId: string, id: string) {
  return (
    db.catalog.find((p) => p.id === id && onShelf(p, storeId)) ?? fail(404, '该商品已下架或不在本店销售')
  )
}

// 公共字段按白名单投影。门店库存只返回可售数，不返回进货记录、其他仓或提成配置。
function presentProduct(p: StockedProduct, storeId: string): MallProduct {
  const {
    id,
    code,
    name,
    category,
    categoryId,
    price,
    originalPrice,
    material,
    sex,
    unit,
    image,
    description,
    tags,
  } = p
  return structuredClone({
    id,
    code,
    name,
    category,
    categoryId,
    categoryOrder: p.categoryOrder,
    price,
    originalPrice,
    material,
    sex,
    unit,
    image,
    description,
    tags,
    storeId,
    kind: p.kind ?? 'apparel',
    images: p.images?.length ? p.images : [image],
    content: (p.content ?? []).map(({ type, value }) => ({ type, value })),
    postage: p.postage ?? 'free',
    delivery: p.delivery ?? 'both',
    rewardPoints: p.rewardPoints ?? 0,
    skus: p.byStore[storeId]
      .map(({ id, size, color, stock, sortOrder }) => ({ id, size, color, stock, sortOrder }))
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
  })
}

function presentLine(item: OrderLine): MallOrderLine {
  const {
    productId,
    code,
    name,
    image,
    skuId,
    color,
    size,
    quantity,
    unitPrice,
    rewardPoints = 0,
  } = item
  return { productId, code, name, image, skuId, color, size, quantity, unitPrice, rewardPoints }
}

function presentOrder(order: Order): MallOrder {
  const {
    id,
    number,
    createdAt,
    version,
    storeId,
    storeName,
    deliveryMethod,
    status,
    accepted,
    receiver,
    phone,
    address,
    subtotal,
    freight,
    adjustment,
    payable,
    paidAmount,
    paymentMethod,
    logistics,
    guideName = '',
    buyerNote = '',
    rewardPoints = 0,
  } = order
  const guideId = orderGuideId(order)
  return {
    id,
    number,
    createdAt,
    version,
    storeId,
    storeName,
    deliveryMethod,
    status,
    accepted,
    receiver,
    phone,
    address,
    subtotal,
    freight,
    adjustment,
    payable,
    paidAmount,
    paymentMethod,
    guideId,
    guideName: guideId ? guideName : '',
    buyerNote,
    rewardPoints,
    ...(order.reviewed && { reviewed: true }),
    logistics: logistics
      ? { carrier: logistics.carrier, trackingNo: logistics.trackingNo, shippedAt: logistics.shippedAt }
      : null,
    items: order.items.map(presentLine),
    ...(order.signedAt && { signedAt: order.signedAt }),
    ...(order.refund && { refund: structuredClone(order.refund) }),
    ...(order.coupon && { coupon: structuredClone(order.coupon) }),
  }
}

function ownOrder(db: Ledger, id: string) {
  return db.orders.find((o) => o.customerId === customerId && o.id === id) ?? fail(404, '未找到该订单')
}

function fields(raw: unknown, allowed: string[]) {
  if (
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw) ||
    Object.keys(raw).some((key) => !allowed.includes(key))
  ) {
    fail(400, '请求字段不正确，请刷新后重试')
  }
  return raw as Record<string, unknown>
}

function text(value: unknown, label: string, max: number, allowEmpty = false) {
  if (typeof value !== 'string' || value.length > max || (!allowEmpty && !value.trim()))
    fail(400, '请检查' + label)
  return value.trim()
}

const commonKeys = ['storeId', 'guideId', 'deliveryMethod', 'items', 'couponId']
function selection(input: Record<string, unknown>): MallSelection {
  const { items, deliveryMethod } = input
  if (deliveryMethod !== 'express' && deliveryMethod !== 'pickup') fail(400, '请选择配送方式')
  if (!Array.isArray(items) || !items.length || items.length > 50)
    fail(400, '每笔订单请选择 1 至 50 个规格')
  const seen = new Set<string>()
  return {
    storeId: text(input.storeId, '门店', 80),
    ...(input.couponId !== undefined && { couponId: text(input.couponId, '优惠券', 80) }),
    guideId: text(input.guideId, '导购', 80, true),
    deliveryMethod,
    items: Array.from(items, (raw) => {
      const item = fields(raw, ['productId', 'skuId', 'quantity'])
      const productId = text(item.productId, '商品', 80)
      const skuId = text(item.skuId, '规格', 80)
      const quantity = item.quantity
      if (
        typeof quantity !== 'number' ||
        !Number.isSafeInteger(quantity) ||
        quantity < 1 ||
        quantity > 99
      )
        fail(400, '每个规格限购 1 至 99 件')
      if (seen.has(skuId)) fail(400, '相同规格请合并购买')
      seen.add(skuId)
      return { productId, skuId, quantity }
    }),
  }
}

function checkout(raw: unknown): MallCheckout {
  const input = fields(raw, [
    ...commonKeys,
    'receiver',
    'phone',
    'address',
    'buyerNote',
    'quoteKey',
    'requestId',
  ])
  const selected = selection(input)
  const phone = text(input.phone, '手机号码', 11)
  if (!/^1[3-9]\d{9}$/.test(phone)) fail(400, '请填写 11 位手机号码')
  const requestId = text(input.requestId, '下单请求编号', 80)
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(requestId)) fail(400, '下单请求编号无效')
  return {
    ...selected,
    requestId,
    phone,
    quoteKey: text(input.quoteKey, '报价信息', 20000),
    receiver: text(input.receiver, '收件人', 40),
    address: text(input.address, '收货地址', 180, selected.deliveryMethod === 'pickup'),
    buyerNote: input.buyerNote === undefined ? '' : text(input.buyerNote, '买家留言', 200, true),
  }
}

// PHP calcCutProfit 按商品现价计算。百分比以基点参与运算，行合计四舍五入到分。
function commissionCents(p: StockedProduct, quantity: number) {
  const rule = p.commission
  if (!rule || rule.type === 'none') return 0
  if (rule.type === 'fixed') return Math.round(rule.value * 100) * quantity
  return Math.round((Math.round(p.price * 100) * quantity * Math.round(rule.value * 100)) / 10000)
}

/** 报价和最终提交走同一条只读路径，完整校验后才能扣减实际门店 SKU。 */
function calculate(db: Ledger, selection: MallSelection) {
  const { storeId, guideId, deliveryMethod } = selection
  const store = branch(storeId)
  if (storeId === 'online' && deliveryMethod === 'pickup') fail(400, '线上云总店仅支持快递配送')
  if (storeId === 'online' && guideId) fail(400, '线上云总店不支持导购')
  const choices = mallGuides(db, customerId, storeId)
  const guide = choices.find((g) => g.id === guideId)
  if (guideId && !guide) fail(400, '请选择本店导购')
  const guideName = guide?.name ?? ''
  const reservations: { sku: Sku; quantity: number }[] = []
  const modes = new Set<string>()
  let subtotalCents = 0,
    totalCommission = 0,
    rewardPoints = 0,
    freight = 0
  const items: OrderLine[] = selection.items.map(({ productId, skuId, quantity }) => {
    const p = findProduct(db, storeId, productId)
    const sku = p.byStore[storeId].find((row) => row.id === skuId) ?? fail(400, '商品与规格不匹配')
    modes.add(p.delivery ?? 'both')
    if (!Number.isSafeInteger(sku.stock) || sku.stock < quantity)
      fail(409, p.name + ' 可售库存不足，请调整购买数量')
    reservations.push({ sku, quantity })
    const points = (p.rewardPoints ?? 0) * quantity
    const commission = guideId ? commissionCents(p, quantity) : 0
    subtotalCents += Math.round(p.price * 100) * quantity
    totalCommission += commission
    rewardPoints += points
    if (p.postage === 'template' && deliveryMethod === 'express') freight = 8
    return {
      productId,
      skuId,
      quantity,
      code: p.code,
      name: p.name,
      image: p.image,
      color: sku.color,
      size: sku.size,
      unitPrice: p.price,
      rewardPoints: points,
      commission: commission / 100,
    }
  })
  if (modes.size > 1) fail(400, '仅限自提商品请单独下单')
  if (modes.has('pickup') && deliveryMethod !== 'pickup') fail(400, '该商品仅支持到店自提')
  const coupon = selection.couponId
    ? discountCoupon(db, customerId, storeId, selection.couponId, items)
    : undefined
  // OrderRequest::orderConfirm 按结算门店查绑定关系。允许本单不计提成，不能指定未绑定的同店导购。
  if (guide && !guide.selected) fail(409, '本店专属导购已变更，请重新选择')
  const discountCents = Math.round((coupon?.amount ?? 0) * 100)
  // 只对顾客可见的成交条件做快照。该值仅用于发现报价变化，不作为定价、验权或扣款依据。
  const quoteKey = JSON.stringify([
    storeId,
    guideId,
    choices.find((g) => g.selected)?.id ?? '',
    guide?.version ?? 0,
    deliveryMethod,
    freight,
    items.map((i) => [i.productId, i.skuId, i.quantity, i.unitPrice, i.rewardPoints]),
    ...(coupon ? [[coupon.id, discountCents]] : []),
  ])
  const quote: MallQuote = {
    items: items.map(presentLine),
    subtotal: subtotalCents / 100,
    freight,
    payable: (subtotalCents + freight * 100 - discountCents) / 100,
    ...(coupon && { coupon }),
    rewardPoints,
    quoteKey,
  }
  return { store, guideName, items, reservations, quote, commission: totalCommission / 100 }
}

// 试算一次带回可选券及不适用原因，避免结算页按券逐次发请求。提交时只复核所选券。
function quoteOrder(db: Ledger, selected: MallSelection) {
  const { quote, items } = calculate(db, selected)
  const { storeId } = selected
  const available = wallet(db, customerId, storeId).tickets.filter((t) => t.status === 'available')
  if (available.length) {
    quote.couponOptions = available.map(({ id }) => {
      try {
        return { id, amount: discountCoupon(db, customerId, storeId, id, items).amount }
      } catch (error) {
        if (!(error instanceof Error) || !('status' in error)) throw error
        return { id, unavailable: error.message }
      }
    })
  }
  return quote
}

function submit(db: Ledger, data: MallCheckout): MallOrder {
  const payload = JSON.stringify(data)
  const { requestId, receiver, phone, deliveryMethod, guideId, buyerNote } = data
  // 先查重再检查库存。最后一件卖出、改价、取消之后的超时重试仍应返回原单。
  const replay = db.mallSubmissions?.find(
    (row) => row.customerId === customerId && row.requestId === requestId,
  )
  if (replay) {
    if (replay.payload !== payload) fail(409, '下单请求编号已使用，请核对已有订单')
    return presentOrder(ownOrder(db, replay.orderId))
  }
  const customer = requireActiveMember(db, customerId)
  const { store, guideName, items, reservations, quote, commission } = calculate(db, data)
  if (data.quoteKey !== quote.quoteKey) fail(409, '商品报价已更新，请重新确认订单')
  const createdAt = new Date().toISOString()
  const number = 'WM' + Date.now() + String(db.orders.length + 1).padStart(4, '0')
  const order: Order = {
    id: number,
    number,
    createdAt,
    version: 1,
    storeId: store.id,
    storeName: store.name,
    customerId,
    customer: customer.name,
    receiver,
    phone,
    address: deliveryMethod === 'pickup' ? '到店自提' : data.address,
    guideId,
    guideName,
    buyerNote,
    commission,
    rewardPoints: quote.rewardPoints,
    items,
    subtotal: quote.subtotal,
    freight: quote.freight,
    payable: quote.payable,
    ...(quote.coupon && { coupon: quote.coupon }),
    adjustment: 0,
    status: 'unpaid',
    accepted: false,
    paidAmount: 0,
    paymentMethod: '未支付',
    deliveryMethod,
    logistics: null,
    cancelReason: '',
    remark: '',
    actions: [],
    history: [{ at: createdAt, operator: '顾客', message: '微商城提交订单' }],
  }
  lockCoupon(db, order)
  for (const { sku, quantity } of reservations) sku.stock -= quantity
  db.orders.unshift(order)
  db.mallSubmissions ??= []
  db.mallSubmissions.push({ customerId, requestId, payload, orderId: order.id })
  return presentOrder(order)
}

function advance(db: Ledger, order: Order, op: string, raw: unknown) {
  const { version } = fields(raw, ['version'])
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version <= 0)
    fail(400, '订单版本号无效')
  if (version !== order.version) fail(409, '订单信息已更新，请重新核对订单')
  const at = new Date().toISOString()
  if (op === 'cancel') {
    closeUnpaid(db, order, '顾客取消未付款订单')
    order.history.push({
      at,
      operator: '顾客',
      message: order.coupon ? '关闭未付款订单，释放库存和优惠券' : '关闭未付款订单，释放库存',
    })
  } else if (op === 'mock-pay') {
    if (order.status !== 'unpaid') fail(409, '仅待付款订单可以支付')
    useCoupon(db, order)
    order.paidAmount = order.payable
    order.paymentMethod = '模拟支付'
    order.status = 'paid'
    order.history.push({ at, operator: '演示支付', message: '模拟支付成功，未发生真实扣款' })
  } else {
    if (order.status !== 'shipped') fail(409, '仅已发货或已交付的订单可以签收')
    order.status = 'completed'
    order.signedAt = at
    syncOrderPoints(db, order)
    order.history.push({
      at,
      operator: '顾客',
      message: '确认收货，获得 ' + (order.rewardPoints ?? 0) + ' 积分',
    })
  }
  order.version++
  return presentOrder(order)
}

function decode(value: string) {
  try {
    return decodeURIComponent(value)
  } catch {
    return fail(400, '路径参数格式错误')
  }
}

export function handleMall(db: Ledger, method: string, path: string, data: unknown, token: string) {
  if (token !== 'wemall-demo') fail(401, '请使用有效的顾客身份访问商城')
  if (method === 'PUT') {
    if (path === '/profile') return updateProfile(db, customerId, data as ProfileUpdate)
    const address = path.match(/^\/addresses\/([^/]+)$/)
    if (address) return saveAddress(db, customerId, data, decode(address[1]))
  }
  if (method === 'GET') {
    if (path === '/gifts') return giftWallet(db, customerId)
    if (path === '/member-center') return memberCenter(db, customerId)
    if (path === '/addresses') return addresses(db, customerId)
    if (path === '/stores') return structuredClone(mallStores)
    if (path === '/redemptions') return mallRedemptions(db, customerId)
    if (path === '/support') return customerSupport(db, customerId)
    const scores = path.match(/^\/orders\/([^/]+)\/reviews$/)
    if (scores) return orderReviews(db, customerId, decode(scores[1]))
    const publicReviews = path.match(/^\/stores\/([^/]+)\/(products|guides)\/([^/]+)\/reviews$/)
    if (publicReviews) {
      const storeId = branch(decode(publicReviews[1])).id
      const id = decode(publicReviews[3])
      return publicReviews[2] === 'products'
        ? productReviews(db, customerId, storeId, id)
        : guideReviews(db, customerId, storeId, id)
    }
    if (path === '/orders') return db.orders.filter((o) => o.customerId === customerId).map(presentOrder)
    const route = path.match(/^\/stores\/([^/]+)\/(guides|products|coupons)(?:\/([^/]+))?$/)
    if (route) {
      const storeId = branch(decode(route[1])).id
      if (route[2] === 'coupons' && !route[3]) return wallet(db, customerId, storeId)
      if (route[2] === 'guides' && !route[3]) return mallGuides(db, customerId, storeId)
      if (route[2] === 'products') {
        if (route[3]) return presentProduct(findProduct(db, storeId, decode(route[3])), storeId)
        return db.catalog.filter((p) => onShelf(p, storeId)).map((p) => presentProduct(p, storeId))
      }
    }
    const detail = path.match(/^\/orders\/([^/]+)$/)
    if (detail) return presentOrder(ownOrder(db, decode(detail[1])))
  }
  if (method === 'POST') {
    const gift = path.match(/^\/gifts\/([^/]+)\/claim$/)
    if (gift) return claimGift(db, customerId, decode(gift[1]), data as GiftClaim)
    if (path === '/redemptions') return redeemPoints(db, customerId, data as RedemptionDraft)
    const redemption = path.match(/^\/redemptions\/([^/]+)\/actions$/)
    if (redemption)
      return actOnMallRedemption(db, customerId, decode(redemption[1]), data as MallRedemptionAction)
    if (path === '/support') return askSupport(db, customerId, data as SupportDraft)
    const support = path.match(/^\/support\/([^/]+)\/messages$/)
    if (support) return followSupport(db, customerId, decode(support[1]), data as SupportFollowup)
    const review = path.match(/^\/orders\/([^/]+)\/reviews$/)
    if (review) return submitReview(db, customerId, decode(review[1]), data as ReviewDraft)
    if (path === '/addresses') return saveAddress(db, customerId, data)
    const address = path.match(/^\/addresses\/([^/]+)\/delete$/)
    if (address)
      return deleteAddress(db, customerId, decode(address[1]), fields(data, ['version']).version)
    const guide = path.match(/^\/stores\/([^/]+)\/guides\/select$/)
    if (guide) return selectGuide(db, customerId, branch(decode(guide[1])).id, data as GuideSelection)
    const claim = path.match(/^\/coupons\/([^/]+)\/claim$/)
    if (claim) {
      const { storeId } = fields(data, ['storeId'])
      requireActiveMember(db, customerId)
      return claimCoupon(db, customerId, decode(claim[1]), branch(text(storeId, '门店', 80)).id)
    }
    if (path === '/quote') return quoteOrder(db, selection(fields(data, commonKeys)))
    if (path === '/orders') return submit(db, checkout(data))
    const action = path.match(/^\/orders\/([^/]+)\/(mock-pay|receive|cancel|refund|claim-refund)$/)
    if (action) {
      const order = ownOrder(db, decode(action[1]))
      if (action[2] === 'refund') return presentOrder(applyRefund(order, data))
      if (action[2] === 'claim-refund') return presentOrder(claimRefund(db, order, data))
      return advance(db, order, action[2], data)
    }
  }
  return fail(404, '未找到该商城接口')
}
