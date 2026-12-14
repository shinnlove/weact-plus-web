import type { Order, Profile, MerchantOrderHit } from '@weact/api'
import type { Ledger } from './fixtures'
import { fail } from './productRules'
import { archived } from './orderDesk'
import { visibleOrders } from './orders'

function normalStatus(order: Order) {
  const status =
    order.status === 'refund_pending' || order.status === 'refunded'
      ? order.refund?.previousStatus
      : order.status
  switch (status) {
    case 'unpaid':
      return 0
    case 'paid':
      return 1
    case 'shipped':
      return 2
    case 'completed':
      return order.reviewed === true ? 4 : order.reviewed === false ? 3 : null
    case 'cancelled':
      return order.cancelReason === '超过付款时间自动关闭' ? -1 : null
    default:
      return null
  }
}

export function searchMerchantOrders(db: Ledger, actor: Profile, form: Record<string, string>) {
  if (actor.scope !== 'admin' || !actor.permissions.includes('order:read')) fail(403, '无订单查看权限')
  const page = Number(form.page ?? 1),
    size = Number(form.rows ?? 10)
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isInteger(size) || size < 1 || size > 500)
    return { errCode: 10002, errMsg: '分页参数不正确', data: [] }
  const hidden = new Set(archived(db, actor))
  const keyword = form.searchcontent
  const matches = visibleOrders(db, actor)
    .filter((order) => !hidden.has(order.id) && (!form.rtel || order.phone?.includes(form.rtel)))
    .map<MerchantOrderHit>((order) => ({
      order_id: order.id,
      visual_number: order.number,
      customer_tel: order.customerPhone ?? null,
      receive_tel: order.phone ?? null,
      receive_status: typeof order.accepted === 'boolean' ? Number(order.accepted) : null,
      status_flag: ['refund_pending', 'refunded'].includes(order.status) ? 1 : 0,
      normal_status: normalStatus(order),
    }))
    .filter((row) => {
      if (!keyword) return true
      switch (form.searchcondition) {
        case 'customer_tel':
          return row.customer_tel?.includes(keyword)
        case 'receive_tel':
          return row.receive_tel?.includes(keyword)
        case 'receive_status':
          return row.receive_status === Number(keyword)
        case 'normal_status':
          return row.normal_status === Number(keyword)
        default:
          return true
      }
    })
  return { total: matches.length, rows: matches.slice((page - 1) * size, page * size) }
}
