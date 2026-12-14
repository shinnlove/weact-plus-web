import { spring, type WireOptions } from './trade'

export interface BranchCouponInput {
  csn: string
  cps: string
  pri: 0 | 1
  usf: string
}

export interface BranchCouponRow {
  customercoupon_id: string
  coupon_name: string
  customer_id: string
  get_time: number | null
  used_time: number | null
  used_for: string | null
  used_remark: string | null
}

const prefix = '/Subbranch/CouponEnroll/'

export function branchCouponClient(options: WireOptions) {
  const request = spring(options, (session) => {
    if (session.role !== 'BRANCH' || !session.userId || !session.tenantId)
      throw Object.assign(new Error('请使用分店账号登录。'), { status: 403 })
  })
  return {
    async use({ csn, cps, pri, usf }: BranchCouponInput) {
      // 本店和经办人取自当前会话，不能由表单指定或覆盖。
      const result = await request<{ status: number; msg: string }>(
        prefix + 'useCoupon',
        new URLSearchParams({ csn, cps, pri: String(pri), usf }),
      )
      if (result.status !== 1) throw new Error(result.msg || '未取得核销确认，请先刷新核销记录。')
      return result
    },
    async list(page = 1, rows = 20, keyword = '') {
      const form = new URLSearchParams({ page: String(page), rows: String(rows) })
      const search = keyword.trim()
      if (search) form.set('searchcontent', search)
      const result = await request<{ total: number; rows: BranchCouponRow[] }>(
        prefix + (search ? 'conditionSearchRecord' : 'read'),
        form,
      )
      if (!Number.isSafeInteger(result.total) || result.total < 0 || !Array.isArray(result.rows))
        throw new Error('未取得本店核销记录，请刷新。')
      return result
    },
  }
}
