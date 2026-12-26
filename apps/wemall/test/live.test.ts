import test from 'node:test'
import assert from 'node:assert/strict'
import { quoteBody } from '../src/pricing'
import { homeConfirm, liveTrade } from '../src/live/trade'
import { toMallOrder, type SalesOrder } from '../src/live/orders'
import { catalogProduct } from '../src/live/catalog'
import type { ShopContext } from '../src/live/context'

test('总店立即购买的核价及落单使用同一规格，普通购物车不信任前端提供的商品编号', () => {
  const quote = (cartid: string) =>
    quoteBody({
      storeId: 'online',
      guideId: '',
      deliveryMethod: 'pickup',
      receivePersonName: '样例',
      receiveMobile: '00000000000',
      items: [{ cartid, quantity: 2, productId: 'p', skuId: 's' }],
    })
  const confirm = (cartid: string) =>
    homeConfirm({ ...quote(cartid), requestId: 'test', payType: 2, payment: 98 })
  assert.deepEqual(quote('-1').items, [{ cartid: '-1', amount: 2, pid: 'p', skuid: 's' }])
  assert.deepEqual(JSON.parse(confirm('-1').get('shoppingListJson')!), [
    { cartId: '-1', amount: 2, pid: 'p', skuid: 's' },
  ])
  assert.equal(confirm('-1').get('receiveName'), '样例')
  assert.deepEqual(JSON.parse(confirm('a1').get('shoppingListJson')!), [{ cartId: 'a1', amount: 2 }])
})

test('实体店修改与删除购物车行使用当前站点分店编号', async () => {
  const calls: { path: string; payload: URLSearchParams }[] = []
  const ctx: ShopContext = {
    opts: { token: () => '' },
    mall: 'WeMall',
    eid: 'brand',
    sid: 'shop-7',
    checkSession: () => {},
    request: async <T>(path: string, payload?: object) => {
      assert.ok(payload instanceof URLSearchParams)
      calls.push({ path, payload })
      return { data: 'row' } as T
    },
  }
  const { trade } = liveTrade(ctx)
  await trade.update('shop-7', 'row', 3)
  await trade.remove('shop-7', 'row')
  assert.deepEqual(
    calls.map((c) => [c.path, c.payload.get('sid'), c.payload.get('cid')]),
    [
      ['/WeMall/CartRequest/updateCart', 'shop-7', 'row'],
      ['/WeMall/CartRequest/deleteCart', 'shop-7', 'row'],
    ],
  )
})

test('门店展示自身库存、物流、分类、标签并屏蔽负库存', () => {
  const product = catalogProduct(
    'shop-7',
    {
      product_id: 'p',
      product_name: '长裙',
      nav_id: 'a',
      current_price: 19,
      product_type: 2,
    },
    [
      {
        product_id: 'p',
        sku_id: 'shop-sku',
        product_color: '蓝',
        product_size: 'S',
        available: -1,
        product_number: 'c1',
        nav_name: '女装',
        logistics: 1,
        postage: 0,
        present_score: 5,
        is_new: 1,
        is_feature: 0,
        is_preferential: 1,
      },
    ],
  )
  assert.equal(product.skus[0].stock, 0)
  assert.equal(product.delivery, 'pickup')
  assert.deepEqual(product.tags, ['new', 'preferential'])
  assert.equal(product.category, '女装')
})

const base: SalesOrder = {
  order_id: 'an-order',
  mall_type: 2,
  subbranch_id: 'shop-7',
  visual_number: 'O1',
  order_time: 1700000000,
  pay_indeed: 90,
  is_payed: 1,
  total_price: 100,
  express_fee: 5,
  status_flag: 0,
  normal_status: 2,
  refund_status: 0,
  receive_status: 1,
  logistics_method: 0,
  coupon_id: 'coupon-1',
}
test('订单状态由 Java 记录决定，取消和支付互斥，签收后区分待评与已评', () => {
  const unpaid = toMallOrder({ ...base, normal_status: 0, is_payed: 0 })
  assert.equal(unpaid.paidAmount, 0)
  assert.equal(unpaid.status, 'unpaid')
  assert.equal(unpaid.coupon?.amount, 15)
  assert.equal(toMallOrder({ ...base, normal_status: -1, is_payed: 0 }).status, 'cancelled')
  assert.equal(toMallOrder({ ...base, normal_status: 3 }).reviewed, false)
  assert.equal(toMallOrder({ ...base, normal_status: 4 }).reviewed, true)
})
test('72 小时仅催办一次，退差价不关闭履约，全额退款与拒绝状态独立', () => {
  const pending = { ...base, status_flag: 1, refund_status: 1, refund_apply_time: 1700000000 }
  assert.equal(toMallOrder(pending).status, 'refund_pending')
  assert.equal(
    toMallOrder(pending).refund?.claimableAt,
    new Date((1700000000 + 72 * 3600) * 1000).toISOString(),
  )
  assert.equal(
    toMallOrder({ ...pending, refund_reminded_at: 1700300000 }).refund?.claimableAt,
    undefined,
  )
  assert.equal(toMallOrder({ ...pending, refund_status: 2 }).status, 'refunded')
  assert.equal(toMallOrder({ ...base, refund_status: 3 }).refund?.status, 'rejected')
  const partial = toMallOrder({ ...base, refund_status: 4, refund_fee: 9 })
  assert.equal(partial.status, 'shipped')
  assert.equal(partial.refund?.amount, 9)
})
