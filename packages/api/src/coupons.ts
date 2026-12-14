/** 金额为元，时间为 ISO 8601 时间戳。可领、可使用区间为 [startsAt, endsAt)。 */
export interface CouponDraft {
  name: string
  kind: 'cash' | 'discount' | 'special'
  /** 特价券的单件现价、满减金额，或折数（8.5 为八五折）。 */
  value: number
  threshold: number
  limit: number
  daysAfterClaim?: number
  perClaim?: number
  maxRecipients?: number
  cover?: string
  advertise?: string
  instruction?: string
  internalRemark?: string
  startsAt: string
  endsAt: string
  channel: 'online' | 'offline' | 'both'
  /** 空数组代表不限。 */
  storeIds: string[]
  productIds: string[]
  /** 仅限领取门店。 */
  ownStoreOnly: boolean
  originalOnly: boolean
}

export interface CouponCampaign extends CouponDraft {
  id: string
  status: 'upcoming' | 'active' | 'stopped' | 'ended' | 'exhausted'
  recipients?: Array<{
    name?: string
    customerId: string
    storeId: string
    claimedAt: string
    count: number
    used: number
  }>
  claimed: number
  locked: number
  used: number
}

// 商城只需要活动规则，不下发品牌的发行配额和领用统计。
export type CouponOffer = Omit<
  CouponCampaign,
  'claimed' | 'locked' | 'used' | 'limit' | 'recipients' | 'maxRecipients' | 'internalRemark'
>

export interface CouponTicket {
  id: string
  campaign: CouponOffer
  storeId: string
  claimedAt: string
  status: 'available' | 'locked' | 'used' | 'expired'
  /** 仅券持有人可见，仅展示可用线下券的凭证。 */
  code?: string
  pin?: string
  orderId?: string
  usedAt?: string
  usedStoreId?: string
}

export interface CouponDiscount {
  id: string
  name: string
  amount: number
}

/** 门店选取一款成交商品，数量按件计，单价从门店商品表读取。 */
export interface CouponCheck {
  pri?: 0 | 1
  code: string
  pin: string
  productId: string
  quantity: number
}

export interface CouponPreview extends CouponDiscount {
  subtotal: number
  payable: number
}

export interface CouponRedeem extends CouponCheck {
  expectedPayable: number
  remark: string
}

export interface CouponRecord extends Omit<CouponDiscount, 'amount'> {
  /** 线下表单仅登记使用，不能从活动面值推算实际抵扣。 */
  amount?: number
  pri?: 0 | 1
  serialSuffix?: string
  customerId?: string
  campaignId: string
  channel: 'online' | 'offline'
  storeId: string
  usedAt: string
  operator: string
  remark: string
  orderId?: string
  productName?: string
  quantity?: number
  subtotal?: number
}

export interface CouponWallet {
  campaigns: CouponOffer[]
  tickets: CouponTicket[]
}
