import type { Order, OrderAction, OrderLine, OrderStatus, Profile, Refund, Sku } from '@weact/api'
import { expressCode } from '@weact/api'
import { orderGuideId } from './guides'
import { storeName, type Ledger } from './fixtures'
import { productImage, demoPhoto } from './images'
import { fail, field } from './productRules'
import { releaseCoupon } from './coupons'

type Verb = OrderAction['type']

/** 下单时的商品快照。后续修改商品名称、价格或上下架均不改变订单。 */
function item(
  code: string,
  name: string,
  color: string,
  price: number,
  image: number,
  size = 'M',
  quantity = 1,
): OrderLine {
  return {
    productId: code,
    code,
    name,
    color,
    size,
    quantity,
    unitPrice: price,
    skuId: code + '-OT-' + size,
    image: demoPhoto(code) ?? productImage(image),
  }
}

/** 账本的可用库存已扣除这些订单的占用，不在登录、刷新或首次读取时再扣减。 */
export function seedOrders(): Order[] {
  const coat = item('SC-26103', '双面羊毛大衣', '燕麦棕', 1299, 0)
  const jeans = item('SC-26086', '高腰直筒牛仔裤', '靛蓝', 499, 1, 'L')
  const knit = item('SC-26115', '半高领羊绒衫', '奶杏', 899, 2, 'S', 2)
  const jacket = item('SC-26094', '短款工装夹克', '松绿', 699, 3)
  const wool = item('SC-26124', '羊毛混纺长外套', '焦糖', 1099, 0)
  const white = item('SC-26126', '圆领羊毛打底衫', '米白', 329, 2, 'L')
  const samples: [
    storeId: string,
    status: OrderStatus,
    accepted: boolean,
    items: OrderLine[],
    method?: Order['deliveryMethod'],
    daysAgo?: number,
  ][] = [
    ['jinhua', 'paid', false, [coat]],
    ['jinhua', 'unpaid', false, [jeans, knit]],
    ['hangzhou', 'paid', true, [jacket]],
    ['jinhua', 'paid', true, [wool, white]],
    ['cloud', 'unpaid', false, [coat]],
    ['jinhua', 'shipped', true, [jeans]],
    ['cloud', 'paid', false, [jacket, wool]],
    ['hangzhou', 'unpaid', false, [white]],
    ['shanghai', 'paid', false, [wool]],
    ['hangzhou', 'paid', false, [jeans]],
    ['shanghai', 'unpaid', false, [white, wool]],
    ['cloud', 'paid', true, [knit]],
    ['jinhua', 'paid', false, [white]],
    ['jinhua', 'unpaid', false, [jacket]],
    ['hangzhou', 'shipped', true, [coat]],
    ['shanghai', 'paid', true, [white]],
    ['jinhua', 'refund_pending', true, [knit]],
    ['jinhua', 'completed', true, [wool]],
    ['cloud', 'shipped', true, [white, jeans]],
    ['shanghai', 'completed', true, [white]],
    ['jinhua', 'cancelled', false, [coat]],
    ['jinhua', 'refunded', true, [jacket]],
    ['hangzhou', 'completed', true, [jeans, jacket]],
    ['hangzhou', 'cancelled', false, [jeans]],
    ['hangzhou', 'refund_pending', true, [coat]],
    ['shanghai', 'shipped', true, [wool]],
    ['cloud', 'completed', true, [knit, jeans]],
    ['cloud', 'refunded', true, [wool]],
    ['jinhua', 'paid', true, [white], 'pickup'],
    ['cloud', 'paid', true, [jacket], 'pickup'],
  ]
  // 给四个发货点补齐过去六个自然日的销售，以便按店展示工作台趋势。
  for (let daysAgo = 1; daysAgo <= 6; daysAgo++) {
    const past: OrderStatus = daysAgo === 1 ? 'shipped' : 'completed'
    samples.push(
      ['cloud', past, true, [[knit, jeans, wool, jacket, white, coat][daysAgo - 1]], 'express', daysAgo],
      [
        'jinhua',
        past,
        true,
        [[jacket, white, coat, jeans, wool, knit][daysAgo - 1]],
        'express',
        daysAgo,
      ],
      [
        'hangzhou',
        past,
        true,
        [[wool, jacket, white, coat, jeans, jacket][daysAgo - 1]],
        'express',
        daysAgo,
      ],
      ['shanghai', past, true, daysAgo % 2 ? [white] : [wool], 'express', daysAgo],
    )
  }
  const names = ['许宁', '苏琳', '叶舟', '韩雨', '周桐', '张清', '孙远', '方然', '梁乐', '金盈']
  const cities: Record<string, string> = {
    cloud: '浙江省杭州市西湖区',
    jinhua: '浙江省金华市婺城区',
    hangzhou: '浙江省杭州市拱墅区',
    shanghai: '上海市静安区',
  }
  const now = Date.now()
  const day = 86400000
  const startOfDay = Math.floor((now + 8 * 3600000) / day) * day - 8 * 3600000
  const spacing = Math.min(20 * 60_000, Math.floor((now - startOfDay) / 16))
  const orders = samples
    .map<Order>(([storeId, status, accepted, items, deliveryMethod = 'express', daysAgo], index) => {
      const id = 'O-' + (1001 + index)
      const suffix = String(index + 1).padStart(4, '0')
      const customer = names[index % names.length]
      const created =
        index < 14
          ? now - (index + 1) * spacing
          : startOfDay -
            (daysAgo ?? 1 + Math.floor((index - 14) / 4)) * day +
            (9 + (index % 10)) * 3600000
      const at = (minutes: number) => new Date(Math.min(now, created + minutes * 60_000)).toISOString()
      const subtotal = items.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)
      const freight = deliveryMethod === 'express' && subtotal < 500 ? 10 : 0
      const adjustment = index % 5 === 3 ? -30 : 0
      const payable = subtotal + freight + adjustment
      const paid = status !== 'unpaid' && status !== 'cancelled'
      const shipped = status === 'shipped' || status === 'completed'
      const cancelReason =
        status === 'cancelled'
          ? '超过付款时间自动关闭'
          : ['refunded', 'refund_pending'].includes(status)
            ? '顾客申请更换尺码，取消原单'
            : ''
      const paymentMethod = paid ? (index % 2 ? '支付宝' : '微信支付') : '未支付'
      const logistics = shipped
        ? {
            carrier: '顺丰速运',
            carrierCode: 'CNSF',
            expressId: 'DEMO-EXP-' + id,
            trackingNo: 'SF20261213' + suffix,
            shippedAt: at(45),
          }
        : null
      const history = [{ at: at(0), operator: '顾客', message: '提交订单' }]
      if (paid) history.push({ at: at(2), operator: '支付中心', message: paymentMethod + '收款成功' })
      if (accepted) history.push({ at: at(10), operator: '商家', message: '已接单' })
      if (logistics)
        history.push({
          at: logistics.shippedAt,
          operator: '商家',
          message: '交付' + logistics.carrier + '配送',
        })
      if (status === 'completed')
        history.push({ at: at(24 * 60), operator: '顾客', message: '确认收货' })
      if (cancelReason) history.push({ at: at(30), operator: '系统', message: cancelReason })
      if (status === 'refunded')
        history.push({ at: at(90), operator: '支付中心', message: '历史退款已完成' })
      return {
        id,
        number: 'SC20261213' + suffix,
        version: 1,
        createdAt: at(0),
        storeId,
        storeName: storeId === 'cloud' ? '云总店' : storeName(storeId),
        status,
        accepted,
        customer,
        customerPhone: '1380000' + suffix,
        ...(status === 'completed' && { reviewed: false }),
        receiver: index === 0 ? '许菲' : customer,
        phone: '1390000' + suffix,
        address:
          deliveryMethod === 'pickup'
            ? '到店自提'
            : cities[storeId] + '示例路' + (index + 1) + '号 2 栋 301 室',
        items: items.map((line) => ({ ...line })),
        subtotal,
        freight,
        adjustment,
        payable,
        paidAmount: paid ? payable : 0,
        paymentMethod,
        deliveryMethod,
        logistics,
        cancelReason,
        remark: index % 6 === 3 ? '发货前请再次核对尺码' : '',
        history,
        actions: [],
      }
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  upgradeRefunds(orders)
  return orders
}

function requireRead(actor: Profile) {
  if (!actor.permissions.includes('order:read')) fail(403, '无订单查看权限')
}

function accessible(order: Order, actor: Profile) {
  return actor.scope === 'admin' || order.storeId === actor.storeId
}

// 列表、详情和动作统一按登录门店查找，不接受请求中指定的操作门店。
export function findOrder(db: Ledger, actor: Profile, id: string) {
  requireRead(actor)
  return (
    db.orders.find((order) => order.id === id && accessible(order, actor)) ?? fail(404, '未找到该订单')
  )
}

function permitted(actor: Profile, type: Verb) {
  if (!actor.permissions.includes('order:write')) return false
  if (type === 'pickup') return actor.scope === 'admin'
  if (type === 'cancel') return actor.scope === 'admin' && actor.permissions.includes('order:cancel')
  if (type === 'price') return actor.permissions.includes('order:price')
  return true
}

function actions(order: Order, actor: Profile) {
  const candidates: Verb[] = []
  const express = order.deliveryMethod === 'express'
  if (order.status === 'paid' && typeof order.accepted === 'boolean') {
    if (!order.accepted) candidates.push('accept')
    else if (express) candidates.push('ship')
    else if (order.deliveryMethod === 'pickup') candidates.push('pickup')
  }
  if (express && order.status === 'shipped') candidates.push('logistics')
  if (express && (order.status === 'unpaid' || order.status === 'paid')) candidates.push('address')
  // 用券时保留原报价，避免二次改价绕过门槛。
  if (order.status === 'unpaid' && !order.coupon) candidates.push('price')
  candidates.push('remark')
  if (order.status === 'unpaid' || order.status === 'paid') candidates.push('cancel')
  return candidates.filter((type) => permitted(actor, type))
}

function present(db: Ledger, order: Order, actor: Profile): Order {
  // 可执行操作随本次身份计算，不把一个后台的动作集合写回共享账本。
  const result = structuredClone(order)
  // 与 t_customerinfo 按顾客编号关联，不从收件人反推下单人电话。
  if (order.customerId) {
    const member = db.members?.records.find((m) => m.id === order.customerId)
    if (member) result.customerPhone = member.phone
  }
  // 历史云端订单可能带有旧版导购字段。按成交门店过滤，保留底层历史原文。
  if (!orderGuideId(order)) {
    delete result.guideId
    delete result.guideName
    if (result.commission !== undefined) result.commission = 0
    for (const line of result.items) if (line.commission !== undefined) line.commission = 0
  }
  return { ...result, actions: actions(order, actor) }
}

export function visibleOrders(db: Ledger, actor: Profile): Order[] {
  requireRead(actor)
  return db.orders.filter((row) => accessible(row, actor)).map((row) => present(db, row, actor))
}

export function orderDetail(db: Ledger, actor: Profile, id: string): Order {
  return present(db, findOrder(db, actor, id), actor)
}

/** 签收时间和退款阶段曾只记在订单流水。迁移时不重放扣款、退款和库存动作。 */
export function upgradeRefunds(orders: Order[]) {
  for (const order of orders) {
    if (order.status === 'completed' && !order.signedAt) {
      order.signedAt = order.history.find((h) => h.message.startsWith('确认收货'))?.at
    }
    if (order.refund || (order.status !== 'refund_pending' && order.status !== 'refunded')) continue
    // 旧版仅允许商家在已付款未交付阶段撤单。旧记录不能作为顾客超时申领的依据。
    const applied = order.history.find(
      (h) => h.message.startsWith('已提交退款审核') || h.message === order.cancelReason,
    )
    const appliedAt = applied?.at ?? order.createdAt
    order.refund = {
      source: 'merchant',
      appliedAt,
      previousStatus: 'paid',
      reason: order.cancelReason || '历史订单撤销',
      status: 'pending',
    }
    if (order.status === 'refunded') {
      order.refund = {
        ...order.refund,
        status: 'refunded',
        amount: order.paidAmount,
        resolvedAt: order.history.find((h) => h.message === '历史退款已完成')?.at ?? appliedAt,
        resolution: 'merchant',
        restocked: true,
      }
    }
  }
}

// 原 PHP agreeRefund 的秒数少乘了一次 60。这里统一使用毫秒及服务端时钟。
export const claimDelay = 72 * 60 * 60 * 1000

export function beginRefund(order: Order, source: Refund['source'], reason: string, at: string) {
  if (order.status !== 'paid' && order.status !== 'shipped' && order.status !== 'completed')
    fail(409, '当前订单状态不允许申请退款')
  if (!Number.isFinite(order.paidAmount) || order.paidAmount <= 0) fail(409, '该订单无有效实付金额')
  order.refund = {
    source,
    status: 'pending',
    previousStatus: order.status,
    reason,
    appliedAt: at,
    ...(source === 'customer'
      ? { claimableAt: new Date(Date.parse(at) + claimDelay).toISOString() }
      : {}),
  }
  order.status = 'refund_pending'
  order.cancelReason = reason
}

/** 所有行校验通过后才提交，未付款撤单也须先校验券锁。回补仅影响原仓位，不动在途量。 */
export function prepareRestock(db: Ledger, order: Order) {
  const restore = new Map<Sku, number>()
  for (const item of order.items) {
    const product = db.catalog.find((p) => p.id === item.productId)
    const sku = product?.byStore[order.storeId]?.find((row) => row.id === item.skuId)
    if (!sku || !Number.isSafeInteger(item.quantity) || item.quantity < 1) {
      fail(409, '库存记录异常，请核对订单所属门店及规格')
    }
    const next = (restore.get(sku) ?? sku.stock) + item.quantity
    if (!Number.isSafeInteger(next)) fail(409, '可用库存超出范围')
    restore.set(sku, next)
  }
  return () => {
    for (const [sku, stock] of restore) sku.stock = stock
  }
}

export function closeUnpaid(db: Ledger, order: Order, reason: string) {
  if (order.status !== 'unpaid') fail(409, '只能关闭待付款订单')
  const restock = prepareRestock(db, order)
  if (order.coupon) releaseCoupon(db, order)
  restock()
  order.status = 'cancelled'
  order.cancelReason = reason
}

function execute(db: Ledger, order: Order, action: OrderAction, timestamp: string): string {
  switch (action.type) {
    case 'accept':
      order.accepted = true
      return '确认接单'
    case 'pickup':
      if (action.confirmed !== true) fail(400, '请确认顾客已到店取货')
      // 原 markSendOrder 将 normal_status 置为 2，商家交付后仍需等待买家确认。
      order.status = 'shipped'
      return '商家确认顾客已到店自提，等待买家确认'
    case 'ship':
    case 'logistics': {
      const carrier = field(action.carrier, '物流公司', 30)
      const trackingNo = field(action.trackingNo, '物流单号', 40)
      if (!/^[A-Za-z0-9-]{6,40}$/.test(trackingNo) || !/[A-Za-z0-9]/.test(trackingNo)) {
        fail(400, '物流单号应为 6–40 位字母、数字或连字符')
      }
      const previous = order.logistics
      const carrierCode = expressCode(carrier)
      if (action.carrierCode && carrierCode !== action.carrierCode) fail(400, '快递公司与代码不符')
      const senderAddress = field(
        action.senderAddress ?? previous?.senderAddress ?? '',
        '寄件地址',
        280,
        false,
      )
      const shippingNote = field(
        action.shippingNote ?? previous?.shippingNote ?? '',
        '快递备注',
        200,
        false,
      )
      const shippedAt = action.shippedAt ?? previous?.shippedAt ?? timestamp
      if (typeof shippedAt !== 'string' || !Number.isFinite(Date.parse(shippedAt)))
        fail(400, '发货时间格式有误')
      if (
        previous?.carrier === carrier &&
        previous.trackingNo === trackingNo &&
        (previous.senderAddress ?? '') === senderAddress &&
        (previous.shippingNote ?? '') === shippingNote &&
        Date.parse(previous.shippedAt) === Date.parse(shippedAt)
      )
        fail(409, '物流信息未变化')
      order.logistics = {
        carrier,
        trackingNo,
        shippedAt,
        ...(previous?.expressId || action.senderAddress !== undefined || action.carrierCode
          ? { expressId: previous?.expressId ?? 'DEMO-EXP-' + order.id }
          : {}),
        ...(carrierCode ? { carrierCode } : {}),
        ...(senderAddress ? { senderAddress } : {}),
        ...(shippingNote ? { shippingNote } : {}),
      }
      order.status = 'shipped'
      return (action.type === 'ship' ? '确认发货' : '更新物流') + ' · ' + carrier + ' ' + trackingNo
    }
    case 'remark': {
      const remark = field(action.remark, '备注', 200, false)
      if (remark === order.remark) fail(409, '备注未变化')
      order.remark = remark
      return remark ? '更新商家备注' : '清空商家备注'
    }
    case 'address': {
      const receiver = field(action.receiver, '收件人', 30)
      const phone = field(action.phone, '手机号码', 11)
      const address = field(action.address, '收货地址', 200)
      if (!/^1[3-9]\d{9}$/.test(phone)) fail(400, '请填写 11 位手机号码')
      if (order.receiver === receiver && order.phone === phone && order.address === address) {
        fail(409, '收货信息未变化')
      }
      Object.assign(order, { receiver, phone, address })
      return '修改收货信息'
    }
    case 'price': {
      const reason = field(action.reason, '改价原因', 200)
      const amount = action.amount
      if (
        !Number.isFinite(amount) ||
        amount < 0.01 ||
        amount > 999999.99 ||
        Number(amount.toFixed(2)) !== amount
      ) {
        fail(400, '应付金额须在 0.01 至 999999.99 元之间，最多保留两位小数')
      }
      if (amount === order.payable) fail(409, '应付金额未变化')
      const previous = order.payable
      order.adjustment =
        (Math.round(amount * 100) - Math.round(order.subtotal * 100) - Math.round(order.freight * 100)) /
        100
      order.payable = amount
      return '修改应付金额 ¥' + previous.toFixed(2) + ' → ¥' + amount.toFixed(2) + ' · ' + reason
    }
    case 'cancel': {
      const reason = field(action.reason, '取消原因', 200)
      if (order.status === 'unpaid') {
        closeUnpaid(db, order, reason)
        return '关闭未付款订单，释放库存' + (order.coupon ? '和优惠券' : '') + ' · ' + reason
      }
      beginRefund(order, 'merchant', reason, timestamp)
      return '已提交退款审核，尚未退款 · ' + reason
    }
  }
}

export function actOnOrder(db: Ledger, actor: Profile, id: string, data: OrderAction): Order {
  const order = findOrder(db, actor, id)
  if (
    !['accept', 'pickup', 'ship', 'logistics', 'remark', 'address', 'price', 'cancel'].includes(
      data?.type,
    )
  ) {
    fail(400, '未知的订单操作')
  }
  if (!permitted(actor, data.type)) fail(403, '当前账号没有该订单操作权限')
  if (!Number.isSafeInteger(data.version) || data.version <= 0) fail(400, '请提供有效的订单版本号')
  if (order.version !== data.version) fail(409, '订单信息已更新，请刷新后重试')
  if (!actions(order, actor).includes(data.type)) fail(409, '当前订单状态不支持此操作')
  const at = new Date().toISOString()
  const message = execute(db, order, data, at)
  order.history.push({ at, operator: actor.name + ' · ' + actor.role, message })
  order.version++
  return present(db, order, actor)
}
