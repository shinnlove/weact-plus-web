import type { MerchantApi, Order, OrderAction, OrderLine, Profile } from '@weact/api'
import { officeRequest } from './liveOffice'
import type { OrderFilters } from './orderFilters'

// Console 的分页投影不含商品行、调价和优惠明细，未知金额不得填作 0 或计入净收。
export type DeskOrder = Order & {
  summary?: true
  unverifiedStage?: boolean
  hasAftercare?: boolean
  difference?: boolean
}
export type ConsoleOrder = {
  id: string
  number: string
  store: string
  placedAt: number
  amount: number
  paid: number
  accepted: number
  pickup: number
  stage: number
  disputed: number
  refund: number
  reviewed: number
  tracking: string
}
export type OrderQuery = OrderFilters & { number: string }

export function consoleQuery(filters: OrderQuery, page: number) {
  const query = new URLSearchParams()
  if (filters.number.trim()) query.set('number', filters.number.trim())
  if (filters.customerPhone.trim()) query.set('buyer', filters.customerPhone.trim())
  if (filters.receiverPhone.trim()) query.set('receiver', filters.receiverPhone.trim())
  if (filters.acceptance) query.set('accepted', filters.acceptance === 'accepted' ? '1' : '0')
  if (filters.review) query.set('reviewed', filters.review === 'reviewed' ? '1' : '0')
  query.set('page', String(page))
  return query
}

export function fromConsole(row: ConsoleOrder, profile: Profile): DeskOrder {
  if (!row.id) throw new Error('未取得有效订单编号')
  const can = (key: string) => profile.permissions.includes(key)
  const status =
    row.disputed === 1
      ? row.refund === 2
        ? 'refunded'
        : 'refund_pending'
      : row.stage === -1
        ? 'cancelled'
        : row.paid !== 1
          ? 'unpaid'
          : row.stage === 1
            ? 'paid'
            : row.stage === 2
              ? 'shipped'
              : row.stage === 3 || row.stage === 4
                ? 'completed'
                : undefined
  const actions: OrderAction['type'][] = []
  if (row.disputed === 0 && row.paid === 1 && can('orders')) {
    if (row.stage === 1) {
      if (row.accepted !== 1 && can('receive')) actions.push('accept')
      if (row.accepted === 1 && row.pickup === 1 && can('pickup')) actions.push('pickup')
      if (row.accepted === 1 && row.pickup !== 1 && can('deliver')) actions.push('ship')
    } else if (row.stage === 2 && row.pickup !== 1 && !row.tracking && can('deliver'))
      actions.push('logistics')
  }
  return {
    summary: true,
    hasAftercare: can('refunds') && row.refund > 0,
    id: row.id,
    number: row.number || row.id,
    version: 0,
    storeId: profile.scope === 'subbranch' ? profile.storeId : row.store,
    storeName: row.store || profile.storeName,
    createdAt: row.placedAt > 0 ? new Date(row.placedAt * 1000).toISOString() : '',
    // 旧单可能已付款但履约阶段未知。仅保留付款事实，不归入待发货或开放操作。
    status: status ?? 'paid',
    unverifiedStage: !status,
    actions,
    accepted: row.accepted === 1,
    reviewed: row.reviewed === 1,
    deliveryMethod: row.pickup === 1 ? 'pickup' : 'express',
    logistics: row.tracking ? { trackingNo: row.tracking, carrier: '', shippedAt: '' } : null,
    items: [],
    history: [],
    customer: '',
    receiver: '',
    phone: '',
    address: '',
    paymentMethod: '',
    remark: '',
    cancelReason: '',
    subtotal: NaN,
    adjustment: NaN,
    freight: NaN,
    payable: row.amount ?? NaN,
    paidAmount: row.paid === 1 ? (row.amount ?? NaN) : NaN,
  }
}

interface DetailLine {
  order_id: string
  product_id: string
  product_name: string
  product_number?: string
  sku_id: string
  pro_size: string
  pro_color: string
  amount: number
  unit_price: number
  micro_path?: string
}
function toLine(item: DetailLine, id: string): OrderLine {
  if (item.order_id !== id) throw new Error('订单明细不匹配，请刷新')
  return {
    productId: item.product_id,
    skuId: item.sku_id,
    name: item.product_name,
    code: item.product_number || item.product_id,
    color: item.pro_color,
    size: item.pro_size,
    quantity: item.amount,
    unitPrice: item.unit_price,
    image: item.micro_path || '',
  }
}

export function officeOrders(profile: Profile, api: MerchantApi, request = officeRequest) {
  const admin = profile.scope === 'admin'
  const root = admin ? '/Admin/Console/orders?' : '/Subbranch/Console/orders?'
  const prefix = admin ? '/Admin/OrderManageRequest/' : '/Subbranch/ProOrder/'
  const paged = __WEACT_BACKEND__ === 'api'
  const readable = profile.permissions.includes(paged ? 'orders' : 'order:read')
  async function list(filters: OrderQuery, page: number) {
    if (!readable) throw new Error('暂无订单查看权限')
    if (!paged) {
      const { orderDesk } = await import('../../mocks/src/orderDesk')
      const hidden = await orderDesk(
        localStorage,
        profile.scope,
        sessionStorage.getItem('weact:' + profile.scope + ':token') || '',
      )
      return { hidden, rows: await api.orders(), more: false }
    }
    const data = await request<ConsoleOrder[]>(root + consoleQuery(filters, page))
    if (!Array.isArray(data)) throw new Error('订单查询结果异常')
    return {
      hidden: [] as string[],
      rows: data.slice(0, 20).map((row) => fromConsole(row, profile)),
      more: data.length > 20,
    }
  }
  async function detail(order: DeskOrder): Promise<DeskOrder> {
    if (!paged) return api.order(order.id)
    const data = await request<ConsoleOrder[]>(
      root + new URLSearchParams({ number: order.id, page: '1' }),
    )
    const row = data.find((r) => r.id === order.id)
    if (!row) throw new Error('订单已变更，请刷新列表')
    const latest = fromConsole(row, profile)
    const fields = new URLSearchParams({ oid: row.id })
    if (admin) {
      const result = await request<{ data: { detaillist: DetailLine[] } }>(
        prefix + 'getOrderDetail',
        fields,
      )
      latest.items = result.data.detaillist.map((item) => toLine(item, row.id))
    } else {
      const result = await request<{
        data: {
          order: {
            order_id: string
            subbranch_id: string
            receive_tel?: string
            receive_person?: string
            receive_address?: string
          }
          detail: DetailLine[]
          status: { add_time: number; remark: string }[]
        }
      }>(prefix + 'getSubOrderDetail?' + fields)
      const item = result.data.order
      if (item.order_id !== row.id || item.subbranch_id !== profile.storeId)
        throw new Error('门店或订单已变更，请刷新列表')
      latest.receiver = item.receive_person || ''
      latest.phone = item.receive_tel || ''
      latest.address = item.receive_address || ''
      latest.history = result.data.status.map((item) => ({
        at: item.add_time ? new Date(item.add_time * 1000).toISOString() : '',
        operator: '',
        message: item.remark,
      }))
      latest.items = result.data.detail.map((item) => toLine(item, row.id))
    }
    return latest
  }
  async function fulfil(order: DeskOrder, body: OrderAction) {
    if (!paged || !order.summary || !readable || !order.actions.includes(body.type))
      throw new Error('订单已变更，请刷新核对')
    const fields = new URLSearchParams({ oid: order.id })
    let action: string
    if (body.type === 'accept') action = 'receiveOrder'
    else if (body.type === 'pickup') action = 'markSend'
    else if (body.type === 'ship' || body.type === 'logistics') {
      action = 'deliverConfirm'
      if (!/^\S{1,64}$/.test(body.trackingNo)) throw new Error('请输入不超过 64 位的运单号')
      fields.set('trackingNumber', body.trackingNo)
    } else throw new Error('当前订单不支持此操作')
    const result = await request<{ data: string }>(prefix + action, fields)
    if (result.data !== order.id) throw new Error('订单回执不匹配，请刷新核对')
  }
  return { paged, readable, list, detail, fulfil }
}
export type OrderSource = ReturnType<typeof officeOrders>
