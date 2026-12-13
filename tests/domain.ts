// 原账本原子性、回滚和快照测试在领域层构造订单。对外传输只接受 Java 购物车协议。
import { dispatch } from '../packages/mocks/src'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { handleMall as route, calculate, customerId, submit } from '../packages/mocks/src/mall'
import type { MallSelection, MallCheckout } from '@weact/api'
import type { Ledger } from '../packages/mocks/src/fixtures'
import { wallet, discountCoupon } from '../packages/mocks/src/coupons'
import { fail } from '../packages/mocks/src/inventory'
export function handleMall(...args: Parameters<typeof route>) {
  const [db, method, path, data, token] = args
  if (method === 'POST' && token === 'wemall-demo') {
    if (path === '/quote') return quoteOrder(db, selection(fields(data, commonKeys)))
    if (path === '/orders') return submit(db, { ...checkout(data), province: '浙江省' })
  }
  return route(...args)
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
    'payment',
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
    payment: Number(input.payment),
    receiver: text(input.receiver, '收件人', 40),
    address: text(input.address, '收货地址', 180, selected.deliveryMethod === 'pickup'),
    buyerNote: input.buyerNote === undefined ? '' : text(input.buyerNote, '买家留言', 200, true),
  }
}

function quoteOrder(db: Ledger, selected: MallSelection) {
  const { quote, items } = calculate(db, { ...selected, province: '浙江省' })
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

export async function domainDispatch(...args: Parameters<typeof dispatch>) {
  const [scope, req, storage] = args
  if (scope !== 'wemall' || req.method !== 'POST' || !['/quote', '/orders'].includes(req.path))
    return dispatch(...args)
  const { snapshot, persist } = sharedLedger(storage)
  const db = snapshot()
  try {
    const data = handleMall(
      db,
      req.method,
      req.path,
      JSON.parse(req.body!),
      req.authorization?.slice(7) ?? '',
    )
    if (req.path === '/orders') persist(db)
    return { status: 200, data }
  } catch (e) {
    return { status: (e as { status: number }).status ?? 400, data: { message: (e as Error).message } }
  }
}
