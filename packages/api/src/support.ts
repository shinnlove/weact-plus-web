export const supportCategories = ['商品咨询', '订单物流', '售后服务', '会员权益', '其他'] as const
export const supportStatuses = { pending: '待回复', replied: '已回复', resolved: '已解决' } as const
export interface SupportDraft {
  storeId: string
  category: (typeof supportCategories)[number]
  urgent: boolean
  title: string
  content: string
}
export interface SupportThread extends Omit<SupportDraft, 'content'> {
  id: string
  version: number
  storeName: string
  customer: string
  status: keyof typeof supportStatuses
  createdAt: string
  updatedAt: string
  messages: { role: 'customer' | 'service' | 'system'; content: string; at: string }[]
}
export interface SupportFollowup {
  version: number
  content: string
}
export type SupportAction = ({ type: 'reply' } & SupportFollowup) | { type: 'resolve'; version: number }
export interface ReplyDraft {
  keyword: string
  content: string
}
export interface SavedReply extends ReplyDraft {
  id: string
  version: number
  updatedAt: string
}
