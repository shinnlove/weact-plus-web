import { spring, type WireOptions } from './trade'
import type { MallApi, MallOrder } from './mall'
import type { CouponOffer, CouponTicket, CouponWallet } from './coupons'

type WalletRow = {
  campaignId: string
  name: string
  kind: 1 | 2 | 3
  faceValue: number
  minimum: number
  channel: 1 | 2 | 3
  circulation: number
  originalOnly: number
  days?: number
  instruction?: string
  advertise?: string
  startsAt: number
  endsAt: number
  storeIds: string[]
  productIds: string[]
  ticketId?: string
  storeId?: string
  claimedAt?: number
  ticketState: CouponTicket['status']
  code?: string
  pin?: string
  usedAt?: number
  usedStoreId?: string
  orderId?: string
}

function requireRole(role: string, eid?: string) {
  return (actor: { role: string | null; userId: string | null; tenantId: string | null }) => {
    if (actor.role !== role || !actor.userId || !actor.tenantId || (eid && actor.tenantId !== eid))
      throw new Error('访问身份或企业已变更，请重新登录后再操作')
  }
}
function store(id?: string) {
  return !id || id === '-1' ? 'online' : id
}
const iso = (seconds: number) => new Date(seconds * 1000).toISOString()
function toWallet(rows: WalletRow[]): CouponWallet {
  if (!Array.isArray(rows)) throw new Error('没有取得本次券包，请刷新')
  const result: CouponWallet = { campaigns: [], tickets: [] }
  for (const row of rows) {
    const campaign: CouponOffer = {
      id: row.campaignId,
      name: row.name,
      kind: ({ 1: 'cash', 2: 'discount', 3: 'special' } as const)[row.kind],
      channel: ({ 1: 'offline', 2: 'online', 3: 'both' } as const)[row.channel],
      value: row.faceValue,
      threshold: row.minimum,
      originalOnly: row.originalOnly === 1,
      ownStoreOnly: row.circulation === 2 || row.circulation === 4,
      instruction: row.instruction,
      advertise: row.advertise,
      productIds: row.productIds || [],
      storeIds: (row.storeIds || []).map(store),
      startsAt: iso(row.startsAt),
      endsAt: iso(row.endsAt),
      daysAfterClaim: row.days || undefined,
      status: row.ticketState === 'expired' ? 'ended' : 'active',
    }
    if (!row.ticketId) {
      result.campaigns.push(campaign)
      continue
    }
    const visible = row.ticketState === 'available' && campaign.channel !== 'online'
    result.tickets.push({
      id: row.ticketId,
      campaign,
      storeId: store(row.storeId),
      status: row.ticketState,
      claimedAt: iso(row.claimedAt || 0),
      usedAt: row.usedAt && row.usedAt > 0 ? iso(row.usedAt) : undefined,
      usedStoreId: row.ticketState === 'used' ? store(row.usedStoreId) : undefined,
      code: visible ? row.code : undefined,
      pin: visible ? row.pin : undefined,
      orderId: row.orderId || undefined,
    })
  }
  return result
}

/** 顾客操作后重读同一个 Java 订单或券包，不在浏览器推演资金或权益结果。 */
export function createCustomerBenefits(
  opts: WireOptions,
  mall: 'Home' | 'WeMall',
  eid: string,
  readOrder: (oid: string) => Promise<MallOrder>,
  checkSession?: Parameters<typeof spring>[1],
): Pick<MallApi, 'wallet' | 'claimCoupon' | 'applyRefund' | 'claimRefund'> {
  const request = spring(opts, (actor) => {
    requireRole('CUSTOMER', eid)(actor)
    checkSession?.(actor)
  })
  async function post<T>(path: string, fields: Record<string, string>) {
    const result = await request<{ data: T }>('/' + mall + path, new URLSearchParams(fields))
    if (result.data == null) throw new Error('操作结果待确认，请重新加载')
    return result.data
  }
  const branch = (id: string) => (id === 'online' || mall === 'Home' ? '-1' : id)
  async function wallet(id: string) {
    return toWallet(await post<WalletRow[]>('/CouponRequest/wallet', { sid: branch(id) }))
  }
  async function change(oid: string, fields: Record<string, string>, method: string) {
    const receipt = await post<string>('/OrderRequest/' + method, { oid, ...fields })
    if (receipt !== oid) throw new Error('订单号变更，请刷新后核对')
    return readOrder(oid)
  }
  return {
    wallet,
    async claimCoupon(cid, id) {
      const ticketId = await post<string>('/CouponRequest/getCouponConfirm', { cid, sid: branch(id) })
      const ticket = (await wallet(id)).tickets.find((t) => t.id === ticketId)
      if (!ticket) throw new Error('领取已受理，请在我的优惠券中确认')
      return ticket
    },
    applyRefund: (id, data) => change(id, { reason: data.reason.trim() }, 'refundApplyOrder'),
    claimRefund: (id) => change(id, {}, 'remindRefund'),
  }
}

export interface RefundRow {
  order_id: string
  visual_number: string
  subbranch_name?: string
  subbranch_id?: string
  consult_reason?: string
  refund_reason?: string
  refund_fee?: number
  pay_indeed: number
  normal_status: number
  refund_status: number
  status_flag: number
}
export interface RefundBalance {
  reviewNo: string
  refunded: number
  pending: number
  retryAmount: number
  remaining: number
  requiresReceipt: boolean
  reminded: boolean
  differenceAllowed: boolean
}
type Grid = { total: number; rows: RefundRow[] }

/** 总店按登录权限进行审批，分店不取得审批调用方法。 */
export function merchantAfterSales(opts: WireOptions, tenantId?: string) {
  const request = spring(opts, requireRole('MERCHANT', tenantId))
  const root = '/Admin/RefundManageRequest/'
  async function send<T>(method: string, fields: Record<string, string>) {
    const result = await request<{ data: T }>(root + method, new URLSearchParams(fields))
    return result.data
  }
  return {
    list: (outcome: number, page: number, orderId = '') =>
      request<Grid>(
        root + (outcome !== 1 ? 'getSuccessRefundOrder' : 'getApplyRefundOrder'),
        new URLSearchParams({ page: String(page), rows: '20', outcome: String(outcome), onum: orderId }),
      ),
    async review(oid: string) {
      const data = await send<RefundBalance>('reviewRefund', { oid })
      if (!data.reviewNo || !Number.isFinite(data.remaining)) throw new Error('未取得本次审批信息')
      return data
    },
    async approve(oid: string, review: RefundBalance, amount: string, received: boolean) {
      if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0 || Number(amount) > review.remaining)
        throw new Error('请填写可退余额内的金额，精确到分')
      if (review.pending > 0) throw new Error('渠道正在处理上一笔退款')
      if (review.requiresReceipt && Number(amount) === review.remaining && !received)
        throw new Error('退清前请验收整单商品')
      const data = await send<{ out_refund_no: string; status: string }>('agreeRefund', {
        oid,
        reviewNo: review.reviewNo,
        refundfee: amount,
        received: String(received),
      })
      if (!data || data.status !== 'PROCESSING' || data.out_refund_no !== review.reviewNo)
        throw new Error('审批结果待核对，请刷新后查看原单')
      return data
    },
    reject: (rejectid: string, reviewNo: string, refundreason: string) =>
      send<string>('rejectRefund', { rejectid, reviewNo, refundreason: refundreason.trim() }),
    finish: (oid: string, reviewNo: string) => send<string>('finishDifference', { oid, reviewNo }),
  }
}

export function branchAfterSales(opts: WireOptions, branchId?: string) {
  const request = spring(opts)
  function scoped(row: RefundRow) {
    if (branchId && row.subbranch_id !== branchId) throw new Error('分店已切换，请重新登录')
    return row
  }
  return {
    async list(page: number) {
      const result = await request<{ data: RefundRow[] }>(
        '/Subbranch/ProOrder/getAllSubOrder?nextstart=' + String((page - 1) * 50),
      )
      if (!Array.isArray(result.data)) throw new Error('当前登录身份无法读取本店订单')
      return {
        rows: result.data.map(scoped).filter((row) => row.refund_status > 0),
        more: result.data.length === 50,
      }
    },
    async detail(id: string) {
      const result = await request<{ data: { order: RefundRow } }>(
        '/Subbranch/ProOrder/getSubOrderDetail?oid=' + encodeURIComponent(id),
      )
      if (result.data.order.order_id !== id) throw new Error('订单号变更，请刷新后核对')
      return scoped(result.data.order)
    },
  }
}
