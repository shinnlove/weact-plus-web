import type { MerchantApi, Profile, Refund } from '@weact/api'
import {
  merchantAfterSales,
  branchAfterSales,
  type RefundBalance,
  type RefundRow,
} from '../../api/src/liveRefunds'
import type { WireOptions } from '../../api/src/trade'
import { fromConsole, type DeskOrder } from './officeOrders'

export type Sale = DeskOrder & { refund: Refund; balance?: RefundBalance }
export const outcomes = ['all', 'pending', 'refunded', 'rejected', 'difference'] as const
export type Outcome = (typeof outcomes)[number]
export const outcomeOf = (row: Sale) => (row.difference ? 'difference' : row.refund.status)

interface Detail extends RefundRow {
  customer_name?: string
  customer_tel?: string
  receive_person?: string
  receive_tel?: string
  receive_address?: string
  order_time?: string | number
  refund_time?: string | number
  is_payed?: number
  receive_status?: number
  logistics_method?: number
  express_number?: string
  express_fee?: number
  payment_name?: string
  remark?: string
}

const seconds = (value?: number | string) => {
  if (!value) return 0
  if (Number.isFinite(Number(value))) return Number(value)
  const time = Date.parse(String(value).replace(' ', 'T') + '+08:00')
  return Number.isFinite(time) ? time / 1000 : 0
}

export function aftercareRow(raw: Detail, profile: Profile): Sale {
  const state = outcomes[raw.refund_status]
  if (!state || state === 'all') throw new Error('未取得订单售后状态')
  if (profile.scope === 'subbranch' && (!profile.storeId || profile.storeId !== raw.subbranch_id))
    throw new Error('分店已切换，请重新登录')
  const order = fromConsole(
    {
      id: raw.order_id,
      number: raw.visual_number,
      store: raw.subbranch_name || (profile.scope === 'subbranch' ? profile.storeName : '云总店'),
      paid: raw.is_payed ?? 1,
      amount: raw.pay_indeed,
      placedAt: seconds(raw.order_time),
      accepted: raw.receive_status ?? 0,
      pickup: raw.logistics_method ?? 0,
      tracking: raw.express_number ?? '',
      stage: raw.normal_status,
      reviewed: Number(raw.normal_status === 4),
      disputed: raw.status_flag,
      refund: raw.refund_status,
    },
    profile,
  )
  const resolved = seconds(raw.refund_time)
  return {
    ...order,
    storeId: raw.subbranch_id || order.storeId,
    receiver: raw.receive_person || '',
    phone: raw.receive_tel || '',
    address: raw.receive_address || '',
    customer: raw.customer_name || '',
    customerPhone: raw.customer_tel,
    freight: raw.express_fee ?? NaN,
    paymentMethod: raw.payment_name || '',
    remark: raw.remark || '',
    difference: state === 'difference',
    actions: [],
    refund: {
      source: 'customer',
      status: state === 'difference' ? 'refunded' : state,
      previousStatus:
        raw.normal_status >= 3 ? 'completed' : raw.normal_status === 2 ? 'shipped' : 'paid',
      reason: raw.consult_reason || '未填写',
      rejectionReason: raw.refund_reason || '',
      amount: raw.refund_fee ?? undefined,
      appliedAt: '',
      resolvedAt: resolved > 0 ? new Date(resolved * 1000).toISOString() : undefined,
    },
  }
}

// Java 的退款按渠道异步确认，演示账本同步回写，二者共享列表、详情和审核弹窗。
export function officeAftercare(
  profile: Profile,
  api: MerchantApi,
  wire: WireOptions = { token: () => '' },
) {
  const remote = __WEACT_BACKEND__ === 'api'
  const can = (key: string) => profile.permissions.includes(key)
  const admin = profile.scope === 'admin'
  const readable = remote ? can('refunds') : can('order:read') && can('refund:read')
  const writable = admin && (remote ? can('refunds') : can('refund:review'))
  const merchant = remote && writable ? merchantAfterSales(wire, profile.brand) : undefined
  const branch = remote && !admin && readable ? branchAfterSales(wire, profile.storeId) : undefined
  const visible = (row: DeskOrder): row is Sale =>
    !!row.refund && (admin || row.storeId === profile.storeId)
  async function single(id: string, outcome?: Outcome) {
    if (!readable) throw new Error('暂无售后查看权限')
    if (!remote) {
      const row = await api.order(id)
      if (row.id !== id || !visible(row)) throw new Error('找不到对应的退款申请，请刷新')
      return row
    }
    if (branch) return aftercareRow(await branch.detail(id), profile)
    if (merchant) {
      for (const n of outcome && outcome !== 'all' ? [outcomes.indexOf(outcome)] : [1, 2, 3, 4]) {
        const result = await merchant.list(n, 1, id)
        const found = result.rows.find((item) => item.order_id === id)
        if (found) return aftercareRow(found, profile)
      }
    }
    throw new Error('未找到当前订单的售后记录，请刷新')
  }
  async function inspect(row: Sale) {
    const latest = await single(row.id, outcomeOf(row))
    if (merchant && latest.status === 'refund_pending' && latest.refund.status === 'pending') {
      latest.balance = await merchant.review(latest.id)
      latest.refund.amount = latest.balance.refunded
    }
    return latest
  }
  async function list(outcome: Outcome, page: number) {
    if (!readable) throw new Error('暂无售后查看权限')
    if (merchant) {
      const data = await merchant.list(outcomes.indexOf(outcome), page)
      if (!Array.isArray(data.rows) || !Number.isFinite(data.total)) throw new Error('未取得退款记录')
      return { rows: data.rows.map((r) => aftercareRow(r, profile)), more: page * 20 < data.total }
    }
    if (branch) {
      const data = await branch.list(page)
      return { rows: data.rows.map((r) => aftercareRow(r, profile)), more: data.more }
    }
    return { rows: (await api.refunds()).filter(visible), more: false }
  }
  async function submit(
    row: Sale,
    action: 'approve' | 'reject' | 'finish',
    amount: string,
    received: boolean,
    reason: string,
  ) {
    const balance = row.balance
    if (!merchant || !balance || balance.pending > 0 || row.refund.status !== 'pending')
      throw new Error('请重新核对审核状态')
    if (action === 'approve') {
      const receipt = await merchant.approve(row.id, balance, amount.trim(), received)
      return '退款已提交，等待渠道结果。退款单号 ' + receipt.out_refund_no
    }
    if ((action === 'finish') !== balance.differenceAllowed)
      throw new Error('退款进度已变更，请重新核对')
    const id =
      action === 'finish'
        ? await merchant.finish(row.id, balance.reviewNo)
        : await merchant.reject(row.id, balance.reviewNo, reason)
    if (id !== row.id) throw new Error('退款回执不匹配，请重新核对')
    return action === 'finish' ? '已完成退差价，库存和权益保持不变。' : '已驳回，订单继续原履约流程。'
  }
  return { remote, readable, writable, list, single, inspect, visible, submit }
}
export type AftercareSource = ReturnType<typeof officeAftercare>
