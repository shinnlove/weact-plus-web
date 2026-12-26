import type { MallApi, MallOrder, Refund, Review } from '@weact/api'
import type { ShopContext } from './context'

export interface SalesOrder {
  order_id: string
  mall_type: number
  subbranch_id: string
  visual_number: string
  order_time: number
  pay_indeed: number
  is_payed: number
  status_flag: number
  normal_status: number
  refund_status: number
  receive_status: number
  logistics_method: number
  guide_id?: string
  total_price?: number
  express_fee?: number
  receive_person?: string
  receive_tel?: string
  receive_address?: string
  special_remark?: string
  is_appraised?: number
  signed_time?: number
  tracking_number?: string
  coupon_id?: string
  consult_reason?: string
  refund_reason?: string
  refund_fee?: number
  refund_apply_time?: number
  refund_time?: number
  refund_reminded_at?: number
}
interface OrderDetail {
  product_id: string
  sku_id: string
  product_name: string
  amount: number
  unit_price: number
  get_score: number
  pro_size: string
  pro_color: string
}
interface History {
  order: SalesOrder
  detail: OrderDetail[]
  status: { normal_status: number; add_time: number; status_flag: number }[]
}
const iso = (seconds: number) => new Date(seconds * 1000).toISOString()

function aftercare(o: SalesOrder): Refund | undefined {
  const pending = o.status_flag === 1 && o.refund_status === 1
  const rejected = o.status_flag === 0 && o.refund_status === 3
  const complete =
    (o.status_flag === 1 && o.refund_status === 2) || (o.status_flag === 0 && o.refund_status === 4)
  if (!pending && !rejected && !complete) return
  return {
    source: o.refund_apply_time ? 'customer' : 'merchant',
    previousStatus: o.normal_status >= 3 ? 'completed' : o.normal_status === 2 ? 'shipped' : 'paid',
    status: pending ? 'pending' : rejected ? 'rejected' : 'refunded',
    amount: o.refund_fee,
    reason: o.consult_reason || '',
    rejectionReason: rejected ? o.refund_reason : undefined,
    appliedAt: o.refund_apply_time ? iso(o.refund_apply_time) : '',
    resolvedAt: !pending && o.refund_time ? iso(o.refund_time) : undefined,
    claimableAt:
      pending && o.refund_apply_time && !o.refund_reminded_at
        ? iso(o.refund_apply_time + 72 * 3600)
        : undefined,
  }
}
export function toMallOrder(
  o: SalesOrder,
  detail: OrderDetail[] = [],
  progress: History['status'] = [],
): MallOrder {
  const refund = aftercare(o)
  const normal = o.normal_status
  const status: MallOrder['status'] =
    refund?.status === 'pending'
      ? 'refund_pending'
      : o.status_flag === 1 && o.refund_status === 2
        ? 'refunded'
        : normal < 0
          ? 'cancelled'
          : normal >= 3
            ? 'completed'
            : normal === 2
              ? 'shipped'
              : o.is_payed === 1
                ? 'paid'
                : 'unpaid'
  const storeId = o.mall_type === 1 ? 'online' : o.subbranch_id
  const items = detail.map((d) => ({
    productId: d.product_id,
    code: d.product_id,
    name: d.product_name || d.product_id,
    skuId: d.sku_id,
    color: d.pro_color || '',
    size: d.pro_size || '',
    quantity: d.amount,
    image: '',
    unitPrice: d.unit_price,
    rewardPoints: d.get_score || 0,
  }))
  const subtotal = o.total_price ?? o.pay_indeed
  const freight = o.express_fee || 0
  const difference = Math.round((o.pay_indeed - subtotal - freight) * 100) / 100
  const coupon =
    o.coupon_id && !['-1', '0'].includes(o.coupon_id) && difference < 0
      ? { id: o.coupon_id, name: '订单优惠', amount: -difference }
      : undefined
  const shipped = progress.find((s) => s.normal_status === 2 && s.status_flag === 0)?.add_time
  return {
    id: o.order_id,
    number: o.visual_number || o.order_id,
    version: 0,
    storeId,
    storeName: storeId === 'online' ? '云总店' : '实体分店 ' + storeId,
    createdAt: iso(o.order_time),
    status,
    accepted: o.receive_status === 1,
    reviewed: normal === 4 || o.is_appraised === 1,
    signedAt: o.signed_time ? iso(o.signed_time) : undefined,
    receiver: o.receive_person || '',
    phone: o.receive_tel || '',
    address: o.receive_address || '',
    guideId: o.guide_id || '',
    guideName: '',
    buyerNote: o.special_remark || '',
    subtotal,
    freight,
    adjustment: coupon ? 0 : difference,
    payable: o.pay_indeed,
    paidAmount: o.is_payed === 1 ? o.pay_indeed : 0,
    paymentMethod: '',
    deliveryMethod: o.logistics_method === 1 ? 'pickup' : 'express',
    logistics: o.tracking_number
      ? { carrier: '物流单号', trackingNo: o.tracking_number, shippedAt: shipped ? iso(shipped) : '' }
      : null,
    items,
    rewardPoints: items.reduce((n, i) => n + i.rewardPoints, 0),
    coupon,
    refund,
  }
}

interface Comment {
  kind?: Review['kind']
  target_id?: string
  pro_comment_id?: string
  comment_id?: string
  nick_name?: string
  nickname?: string
  star_level: number
  content: string
  comment_time: number | string
}
function review(row: Comment, kind: Review['kind'], storeId: string, targetId: string): Review {
  return {
    id: row.pro_comment_id || row.comment_id || '',
    kind,
    targetId,
    targetName: '',
    storeId,
    storeName: '',
    author: row.nick_name || row.nickname || '顾客',
    anonymous: false,
    createdAt: Number(row.comment_time) ? iso(Number(row.comment_time)) : String(row.comment_time),
    stars: Number(row.star_level),
    content: row.content,
  }
}

export function liveOrders(
  ctx: ShopContext,
): Pick<
  MallApi,
  | 'orders'
  | 'order'
  | 'cancelOrder'
  | 'receive'
  | 'submitReview'
  | 'orderReviews'
  | 'productReviews'
  | 'guideReviews'
> {
  const { mall, request, sid, eid } = ctx
  const read = async <T>(path: string, payload?: object) =>
    (await request<{ data: T }>('/' + mall + '/' + path, payload)).data
  const order = async (oid: string) => {
    const data = await read<History>('Order/orderInfo?' + new URLSearchParams({ oid }))
    if (data.order.order_id !== oid) throw Error('未找到对应订单')
    return toMallOrder(data.order, data.detail, data.status)
  }
  const change = async (op: string, oid: string) => {
    await read('OrderRequest/' + op, new URLSearchParams({ oid }))
    return order(oid)
  }
  const orderReviews = async (oid: string) => {
    const rows = await read<Comment[]>('CommentRequest/orderReviews?' + new URLSearchParams({ oid }))
    return rows.map((r) => review(r, r.kind || 'product', sid || 'online', r.target_id || ''))
  }
  return {
    async orders() {
      const list: MallOrder[] = []
      for (let offset = 0; ; offset += 50) {
        const rows = await read<SalesOrder[]>('Order/myOrder?nextstart=' + offset)
        list.push(...rows.map((o) => toMallOrder(o)))
        if (rows.length < 50) return list
      }
    },
    order,
    cancelOrder: (oid) => change('cancelOrder', oid),
    receive: (oid) => change('signReceiveOrder', oid),
    async productReviews(storeId, pid) {
      const path = mall === 'Home' ? 'ProductView' : 'Product'
      const list: Review[] = []
      for (let offset = 0; ; offset += 20) {
        const rows = await read<Comment[]>(
          path +
            '/queryProductComment?' +
            new URLSearchParams({ eid, sid, pid, nextstart: String(offset) }),
        )
        list.push(...rows.map((c) => review(c, 'product', storeId, pid)))
        if (rows.length < 20) return list
      }
    },
    async guideReviews(storeId, gid) {
      const data = await read<{ gcommentlist: Comment[] }>(
        'Guide/queryGuideCommentList',
        new URLSearchParams({ eid, sid, gid }),
      )
      return data.gcommentlist.map((c) => review(c, 'guide', storeId, gid))
    },
    orderReviews,
    async submitReview(oid, draft) {
      const original = await order(oid)
      if (original.reviewed || original.status !== 'completed') throw Error('订单已更新，请刷新查看')
      await read('CommentRequest/guideProductConfirm', {
        oid,
        products: draft.products.map((p) => ({ id: p.productId, score: p.stars, content: p.content })),
        guide: draft.guide
          ? { id: original.guideId, score: draft.guide.stars, content: draft.guide.content }
          : undefined,
      })
      return orderReviews(oid)
    },
  }
}
