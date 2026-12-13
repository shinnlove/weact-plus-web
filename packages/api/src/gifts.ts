/** 品牌礼品活动只占用活动名额，与 SKU 积分兑换单分开。 */
export interface GiftDraft {
  requestId: string
  name: string
  points: number
  total: number
  description: string
  image: string
}
export interface GiftCampaign extends Omit<GiftDraft, 'requestId'> {
  id: string
  version: number
  active: boolean
  claimed: number
}
export interface GiftClaim {
  requestId: string
  version: number
  expectedPoints: number
}
export interface GiftCheck {
  version: number
  code: string
}
export type GiftIssue = GiftCheck & { confirmed: true }
interface Receipt {
  id: string
  version: number
  giftId: string
  name: string
  points: number
  claimedAt: string
  issuedAt?: string
}
export interface GiftReceipt extends Receipt {
  description: string
  image: string
  code?: string
}
export interface GiftRecord extends Receipt {
  memberName: string
  cardNumber: string
  maskedPhone: string
  operator?: string
}
export interface VerifiedGift {
  record: GiftRecord
  phone: string
  address: string
}
export interface GiftBoard {
  activities: GiftCampaign[]
  claims: GiftRecord[]
}
export interface GiftWallet {
  activities: GiftCampaign[]
  claims: GiftReceipt[]
  enabled: boolean
  balance: number
}
