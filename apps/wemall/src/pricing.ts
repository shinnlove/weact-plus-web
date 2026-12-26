import type { MallSelection, QuoteBody, Fees } from '@weact/api'
export function quoteBody(s: MallSelection, useCouponId = s.couponId): QuoteBody {
  const items = s.items.map(({ cartid, quantity, productId, skuId }) => {
    if (!cartid) throw new Error('请从购物车重新选择商品')
    return { cartid, amount: quantity, ...(cartid === '-1' ? { pid: productId, skuid: skuId } : {}) }
  })
  return {
    items,
    ...(s.deliveryMethod === 'express'
      ? { deliveryType: 0, customerAddressId: s.customerAddressId }
      : { deliveryType: 1, receivePersonName: s.receivePersonName, receiveMobile: s.receiveMobile }),
    ...(useCouponId ? { useCouponId } : {}),
  }
}
export function discount(f: Fees) {
  return Math.round((f.total_price + f.express_fee - f.pay_indeed) * 100) / 100
}
