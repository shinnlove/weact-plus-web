/** 整单协商撤销。金额单位为元，顾客申请默认全退，商家可协商退款金额。 */
export interface RefundApplication {
  version: number
  reason: string
}

export type RefundReview = { version: number } & (
  { decision: 'approve'; amount: number; received?: true } | { decision: 'reject'; reason: string }
)

/** 与履约状态独立保存。审核拒绝后，订单恢复原履约状态。 */
export interface Refund {
  source: 'customer' | 'merchant'
  status: 'pending' | 'rejected' | 'refunded'
  previousStatus: 'paid' | 'shipped' | 'completed'
  reason: string
  appliedAt: string
  /** 顾客申请且尚未处理，到此时刻可申领。 */
  claimableAt?: string
  resolvedAt?: string
  rejectionReason?: string
  amount?: number
  resolution?: 'merchant' | 'timeout'
  restocked?: boolean
}
