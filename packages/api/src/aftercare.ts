import type { MemberLevel } from './members'
export type RedemptionStatus = 'pending' | 'delivered' | 'completed' | 'cancelled'
export interface RedemptionDraft {
  amount?: number
  requestId: string
  productId: string
  skuId: string
  storeId: string
  expectedPoints: number
  expectedLevel: MemberLevel
  deliveryMethod: 'express' | 'pickup'
  receiver: string
  phone: string
  address: string
}
export interface Redemption {
  visualNumber?: string
  /** 旧积分商城可能一张兑换单包含多行，当前新单仅有一行。 */
  scoreLines?: {
    name: string
    color: string
    size: string
    amount: number
    unitPoints: number
  }[]
  canCancel?: boolean
  amount?: number
  id: string
  version: number
  createdAt: string
  status: RedemptionStatus
  storeId: string
  storeName: string
  productId: string
  productName: string
  code: string
  image: string
  skuId: string
  color: string
  size: string
  points: number
  levelName: string
  deliveryMethod: 'express' | 'pickup'
  receiver: string
  phone: string
  address: string
  carrier?: string
  trackingNo?: string
  deliveredAt?: string
  completedAt?: string
  cancelledAt?: string
  reason?: string
}
export type RedemptionAction = { version: number } & (
  | { type: 'ship'; carrier: string; trackingNo: string }
  | { type: 'pickup'; confirmed: true }
  | { type: 'cancel'; reason: string }
)
export type MallRedemptionAction = { version: number } & (
  { type: 'cancel'; reason: string } | { type: 'receive' }
)
export interface Rating {
  stars: number
  content: string
}
export interface ReviewDraft {
  version: number
  anonymous: boolean
  products: (Rating & { productId: string })[]
  guide?: Rating
}
export interface Review extends Rating {
  id: string
  kind: 'product' | 'guide'
  targetId: string
  targetName: string
  storeId: string
  storeName: string
  author: string
  anonymous: boolean
  createdAt: string
  reply?: string
  repliedAt?: string
}
export interface MerchantReview extends Review {
  version: number
  orderNumber: string
}
export interface ReviewReply {
  version: number
  reply: string
}
