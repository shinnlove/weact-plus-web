import type { CouponDiscount } from './coupons'
import type { Refund } from './refunds'

/** 接单与交易状态正交。签收、退款结果不由商户按钮自行确认。 */
export type OrderStatus =
  'unpaid' | 'paid' | 'shipped' | 'completed' | 'cancelled' | 'refund_pending' | 'refunded'

/** 按展示顺序保存。订单和兑换单各自保留发货时的公司名称。 */
export interface CarrierSettings {
  version: number
  names: string[]
}

export interface OrderLine {
  productId: string
  code: string
  name: string
  image: string
  skuId: string
  color: string
  size: string
  quantity: number
  unitPrice: number
  /** 商品行合计，按下单时规则计算。提成仅商户可见。 */
  commission?: number
  rewardPoints?: number
}

export interface Address {
  receiver: string
  phone: string
  address: string
}

export interface DispatchDetails {
  carrierCode?: string
  senderAddress?: string
  shippingNote?: string
  shippedAt?: string
}

export interface Logistics extends DispatchDetails {
  expressId?: string
  carrier: string
  trackingNo: string
  shippedAt: string
}

/** version 为打开详情或选中列表行时的版本。写入前校验，避免旧页的操作覆盖新结果。 */
export type OrderAction = { version: number } & (
  | { type: 'accept' }
  | { type: 'pickup'; confirmed: true }
  | ({ type: 'ship' | 'logistics'; carrier: string; trackingNo: string } & DispatchDetails)
  | { type: 'remark'; remark: string }
  | ({ type: 'address' } & Address)
  | { type: 'price'; amount: number; reason: string }
  | { type: 'cancel'; reason: string }
)

export interface Order extends Address {
  id: string
  number: string
  version: number
  storeId: string
  storeName: string
  createdAt: string
  customer: string
  customerId?: string
  /** 下单人联系方式，与收货人 phone 独立。历史记录可能缺失。 */
  customerPhone?: string
  guideId?: string
  guideName?: string
  buyerNote?: string
  /** 下单快照，非实际发放或结算凭据。 */
  commission?: number
  rewardPoints?: number
  signedAt?: string
  reviewed?: boolean
  refund?: Refund
  coupon?: CouponDiscount
  status: OrderStatus
  accepted: boolean
  items: OrderLine[]
  /** 金额单位为元。应付 = 商品额 + 运费 + 调整额 - 优惠券抵扣，调整额可以为负。 */
  subtotal: number
  freight: number
  adjustment: number
  payable: number
  paidAmount: number
  paymentMethod: string
  remark: string
  deliveryMethod: 'express' | 'pickup'
  logistics: Logistics | null
  cancelReason: string
  actions: OrderAction['type'][]
  history: { at: string; operator: string; message: string }[]
}
