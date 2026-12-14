export type MemberLevel = 1 | 2 | 3

export interface MemberTier {
  removed?: boolean
  level: MemberLevel
  name: string
  minPoints: number
  benefit: string
}

export interface MemberProgram {
  cover?: string
  privilegeImage?: string
  version: number
  cardName: string
  theme: 'ink' | 'gold' | 'jade'
  benefits: string
  tiers: MemberTier[]
}

export interface MemberProfile {
  name: string
  nickname: string
  phone: string
  gender: '男' | '女' | '保密'
  birthday: string
  email: string
  address: string
}

export interface MemberDraft extends MemberProfile {
  storeId: string
  /** 原有门店会员卡号，可留空，由系统自动发卡。 */
  cardNumber: string
  /** null 代表按积分自动定级。 */
  manualLevel: MemberLevel | null
}

export interface Member extends MemberDraft {
  id: string
  version: number
  enabled: boolean
  createdAt: string
  source: 'online' | 'offline'
  storeName: string
  level: MemberLevel
  levelName: string
  points: number
}

export type BranchMember = Pick<
  Member,
  | 'id'
  | 'name'
  | 'phone'
  | 'level'
  | 'levelName'
  | 'points'
  | 'enabled'
  | 'createdAt'
  | 'source'
  | 'storeId'
  | 'storeName'
  | 'cardNumber'
>

export type MemberUpdate = MemberDraft & { version: number }
export type MemberStatus = { version: number; enabled: boolean }
export type ProfileUpdate = MemberProfile & { version: number }
export type PointsAdjustment = { version: number; delta: number; reason: string }

export interface PointsEntry {
  id: string
  at: string
  type: 'opening' | 'adjust' | 'earn' | 'refund' | 'redeem' | 'return' | 'gift'
  delta: number
  balance: number
  reason: string
  orderNumber?: string
  operator?: string
}

/** 积分和会员等级均为品牌维度。顾客视图不包含内部调整理由或操作员。 */
export interface MemberCenter {
  member: Member
  program: MemberProgram
  entries: PointsEntry[]
  exchangeOffers: { storeId: string; productId: string; points: number }[]
}
