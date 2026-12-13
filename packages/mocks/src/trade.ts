import type { ConfirmBody, Receipt } from '@weact/api'
import type { Ledger } from './fixtures'
import { addresses } from './addresses'
import { mallGuides } from './guides'
import { calculate, customerId, findProduct, submit } from './mall'
import { requireActiveMember } from './members'

export interface CartEntry {
  owner: string
  store: string
  cartid: string
  productId: string
  skuId: string
  quantity: number
}
function reject(code: number, message: string): never {
  throw Object.assign(new Error(message), { code })
}
const id = () => crypto.randomUUID().replaceAll('-', '')
function entry(db: Ledger, online: boolean, cid: string) {
  return (
    db.carts?.find(
      (c) => c.owner === customerId && c.cartid === cid && (c.store === 'online') === online,
    ) ?? reject(online ? 10010 : 10004, '购物车记录不存在或已失效')
  )
}
function describe(db: Ledger, c: CartEntry) {
  const p = findProduct(db, c.store, c.productId)
  const sku = p.byStore[c.store].find((s) => s.id === c.skuId) ?? reject(10002, '请选择商品规格')
  return { p, sku }
}
function cart(db: Ledger, online: boolean, op: string, f: Record<string, string>) {
  const rows = (db.carts ??= [])
  const store = online ? 'online' : f.sid
  if (op === 'Cart/cartView')
    return rows
      .filter((c) => c.owner === customerId && c.store === store && (store === 'online') === online)
      .flatMap((c) => {
        const p = db.catalog.find((p) => p.id === c.productId)
        const sku = p?.byStore[c.store]?.find((s) => s.id === c.skuId)
        if (!p || !sku) return []
        return [
          {
            cart_id: c.cartid,
            amount: c.quantity,
            product_id: p.id,
            sku_id: sku.id,
            subbranch_id: online ? '-1' : store,
            product_size: sku.size,
            product_color: sku.color,
            product_name: p.name,
            current_price: p.price,
            macro_path: p.image,
          },
        ]
      })
  if (op === 'CartRequest/addCart') {
    if (!store || (!online && store === 'online') || !f.pid || !f.skuid)
      reject(10002, '请选择门店与商品规格')
    const count = Number(f.count)
    if (!Number.isSafeInteger(count) || count <= 0) reject(10004, '加入数量必须大于零')
    const old = rows.find(
      (c) => c.owner === customerId && c.store === store && c.productId === f.pid && c.skuId === f.skuid,
    )
    const row = old ?? {
      owner: customerId,
      store,
      productId: f.pid,
      skuId: f.skuid,
      quantity: 0,
      cartid: id(),
    }
    const { p, sku } = describe(db, row)
    if (row.quantity + count > sku.stock) reject(10006, '加入后超过此规格的可用库存')
    row.quantity += count
    if (!old) rows.unshift(row)
    return { cart_id: row.cartid, amount: row.quantity, product_name: p.name, current_price: p.price }
  }
  if (
    op === 'CartRequest/deleteCart' &&
    !rows.some((c) => c.cartid === f.cid && c.owner === customerId && (c.store === 'online') === online)
  )
    reject(10006, '购物车条目不存在')
  const row = entry(db, online, f.cid)
  if (op === 'CartRequest/deleteCart') rows.splice(rows.indexOf(row), 1)
  else if (op === 'CartRequest/updateCart') {
    const n = Number(f.amount)
    if (!Number.isSafeInteger(n) || n < 1) reject(10009, '数量必须大于零')
    if (n > describe(db, row).sku.stock) reject(10010, '库存不足，请刷新购物车')
    row.quantity = n
  } else reject(10009, '未知购物车操作')
  return row.cartid
}
function homeForm(body: string): ConfirmBody {
  const f = Object.fromEntries(new URLSearchParams(body))
  let items
  try {
    items = JSON.parse(f.shoppingListJson)
  } catch {
    reject(10009, '旧版购物车清单无效')
  }
  if (!Array.isArray(items)) reject(10009, '旧版购物车清单无效')
  return {
    items: items.map((r) => ({ cartid: r?.cartId ?? r?.cartid, amount: r?.amount })),
    requestId: f.requestId,
    deliveryType: Number(f.sendType) as 0 | 1,
    customerAddressId: f.deliveryId,
    receivePersonName: f.receiveName,
    receiveMobile: f.receiveCellphone,
    payment: Number(f.payment),
    payType: 2,
    specialMark: f.specialMark,
    useCouponId: f.useCouponId === '0' ? undefined : f.useCouponId,
  }
}
function checkout(db: Ledger, online: boolean, confirm: boolean, body: ConfirmBody) {
  const {
    deliveryType,
    customerAddressId,
    receivePersonName,
    receiveMobile,
    requestId,
    specialMark,
    useCouponId,
    payment,
  } = body
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > 100)
    reject(10009, '请选择 1 至 100 条购物车记录')
  if (deliveryType !== 0 && deliveryType !== 1) reject(10003, '不支持此配送方式')
  if ((specialMark?.length ?? 0) > 255) reject(10009, '订单备注不能超过 255 字')
  if (
    deliveryType === 1 &&
    (!receivePersonName?.trim() ||
      receivePersonName.length > 50 ||
      !/^[+0-9 ()-]{6,18}$/.test(receiveMobile || ''))
  )
    reject(10006, '请填写自提人姓名与联系电话')
  const ids = new Set<string>()
  for (const line of body.items) {
    if (
      typeof line?.cartid !== 'string' ||
      !line.cartid.trim() ||
      ids.has(line.cartid) ||
      !Number.isSafeInteger(line.amount) ||
      line.amount < 1
    )
      reject(10009, '购物车项为空、重复或数量无效')
    ids.add(line.cartid)
  }
  // CheckoutService.validateItems 在生成幂等指纹前对购物车编号排序。
  const items = body.items
    .map(({ cartid, amount }) => ({ cartid, amount }))
    .sort((a, b) => (a.cartid < b.cartid ? -1 : a.cartid > b.cartid ? 1 : 0))
  const key = (online ? '1:' : '2:') + requestId
  const fingerprint = JSON.stringify([
    items,
    deliveryType,
    customerAddressId,
    receivePersonName,
    receiveMobile,
    payment,
    useCouponId,
    specialMark,
    body.payType ?? 2,
  ])
  const receipt = (orderId: string, price: number): Receipt => ({
    order_id: orderId,
    oid: orderId,
    pay_indeed: price,
  })
  if (confirm) {
    if (!requestId || !/^[A-Za-z0-9_.:-]{1,64}$/.test(requestId))
      reject(online ? 10101 : 10009, '需要有效 requestId')
    const prior = db.tradeRequests?.find((r) => r.owner === customerId && r.key === key)
    if (prior) {
      if (prior.fingerprint !== fingerprint)
        reject(online ? 10102 : 10011, '相同 requestId 对应不同订单内容')
      return receipt(prior.orderId, payment)
    }
  }
  const selected = items.map(({ cartid, amount }) => {
    const row = entry(db, online, cartid)
    if (row.quantity !== amount) reject(10010, '购物车数量已变更，请刷新')
    return row
  })
  const storeId = selected[0].store
  if (selected.some((r) => r.store !== storeId)) reject(10009, '请按门店分别结算')
  const address =
    deliveryType === 0 ? addresses(db, customerId).find((a) => a.id === customerAddressId) : undefined
  if (deliveryType === 0 && !address)
    reject(
      online && customerAddressId && customerAddressId !== '0' ? 10005 : 10004,
      '请重新选择收货地址',
    )
  const guideId = online ? '' : mallGuides(db, customerId, storeId).find((g) => g.selected)?.id || ''
  const data = {
    storeId,
    guideId,
    items: selected.map(({ productId, skuId, quantity }) => ({ productId, skuId, quantity })),
    deliveryMethod: deliveryType === 1 ? ('pickup' as const) : ('express' as const),
    couponId: useCouponId,
    province: address?.province,
  }
  if (useCouponId) {
    const ticket = db.coupons?.tickets.find((t) => t.id === useCouponId && t.customerId === customerId)
    if (!ticket || ticket.record) reject(10004, '优惠券不存在或已使用')
    if (ticket.lockedBy) reject(10004, '优惠券已被待付款订单锁定')
  }
  const { quote } = calculate(db, data)
  if (!confirm)
    return { total_price: quote.subtotal, express_fee: quote.freight, pay_indeed: quote.payable }
  if (online && !(payment > 0)) reject(10002, '订单提交失败，支付金额不能为0！')
  if (quote.payable <= 0 || payment !== quote.payable)
    reject(10011, '价格、运费或优惠已变更，请核对后重新下单')
  const order = submit(db, {
    ...data,
    requestId: key,
    payment,
    buyerNote: specialMark ?? '',
    receiver: address?.receiver ?? receivePersonName!,
    phone: address?.phone ?? receiveMobile!,
    address: address
      ? [
          address.province,
          address.city === address.province ? '' : address.city,
          address.district,
          address.detail,
        ].join('')
      : '',
  })
  db.carts = db.carts!.filter((c) => !selected.includes(c))
  db.tradeRequests ??= []
  db.tradeRequests.push({ owner: customerId, key, fingerprint, orderId: order.id })
  return receipt(order.id, order.payable)
}
export function trade(db: Ledger, path: string, body: string) {
  const [url, query] = path.split('?')
  const [, scope, ...tail] = url.split('/')
  const op = tail.join('/')
  try {
    requireActiveMember(db, customerId)
    const data = op.startsWith('Cart')
      ? cart(db, scope === 'Home', op, Object.fromEntries(new URLSearchParams(query ?? body)))
      : checkout(
          db,
          scope === 'Home',
          op === 'OrderRequest/orderConfirm',
          url === '/Home/OrderRequest/orderConfirm' ? homeForm(body) : JSON.parse(body),
        )
    return { errCode: 0, errMsg: 'ok', data }
  } catch (e) {
    const error = e as Error & { code?: number }
    const errCode =
      error.code ??
      (/库存不足/.test(error.message)
        ? 10010
        : /邮费|自提/.test(error.message)
          ? 10003
          : /优惠券/.test(error.message)
            ? 10001
            : 10004)
    return { errCode, errMsg: error.message }
  }
}
