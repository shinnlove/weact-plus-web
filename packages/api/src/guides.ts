import type { OrderStatus } from './orders'

export interface GuideDraft {
  avatar?: string
  storeId: string
  number: string
  name: string
  nickname: string
  phone: string
  sex: '男' | '女' | '未填写'
  birthday: string
  level: '普通' | '中级' | '高级'
  role: '普通导购' | '大堂经理'
  introduction: string
}

export type GuideEdit = GuideDraft & { version: number }
export interface GuideStatus {
  version: number
  active: boolean
}

export interface GuideCustomer {
  customerId: string
  name: string
  selectedAt: string
}
export interface GuideSale {
  number: string
  createdAt: string
  customer: string
  status: OrderStatus
  paidAmount: number
  commission: number
}
export interface Guide extends GuideDraft, GuideStatus {
  id: string
  storeName: string
  createdAt: string
  customers: GuideCustomer[]
  /** 仅统计已完成的订单，待退款和已撤销的订单不计入业绩。 */
  completedCount: number
  sales: number
  commission: number
  /** 最近三笔关联订单，含未完成订单。 */
  recentOrders: GuideSale[]
}

export interface MallGuide extends Pick<
  Guide,
  'id' | 'storeId' | 'name' | 'nickname' | 'level' | 'role' | 'introduction' | 'version' | 'avatar'
> {
  /** 同店曾选过导购或主动解绑，禁止再次自动勾选第一位。 */
  hasPreference: boolean
  selected: boolean
  selectedAt?: string
}

/** 空串表示未选。提交前一个导购 ID，避免另一个窗口的更新被覆盖。 */
export interface GuideSelection {
  guideId: string
  previousGuideId: string
}
