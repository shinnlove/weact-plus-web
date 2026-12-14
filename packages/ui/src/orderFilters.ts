import type { Order, MerchantOrderQuery, MerchantOrderHit } from '@weact/api'

export interface OrderFilters {
  acceptance: '' | 'waiting' | 'accepted'
  review: '' | 'pending' | 'reviewed'
  customerPhone: string
  receiverPhone: string
}

export function emptyOrderFilters(): OrderFilters {
  return { acceptance: '', review: '', customerPhone: '', receiverPhone: '' }
}

// MerchantOrderSearch 只有一个 searchcondition。收件电话可另用 rtel，其他交集在当前权限内计算。
export function merchantQuery(filters: OrderFilters): MerchantOrderQuery | undefined {
  const customer = filters.customerPhone.trim()
  const receiver = filters.receiverPhone.trim()
  const extra = receiver ? { rtel: receiver } : {}
  if (customer) return { searchcondition: 'customer_tel', searchcontent: customer, ...extra }
  if (filters.review)
    return {
      searchcondition: 'normal_status',
      searchcontent: filters.review === 'pending' ? '3' : '4',
      ...extra,
    }
  if (filters.acceptance)
    return {
      searchcondition: 'receive_status',
      searchcontent: filters.acceptance === 'waiting' ? '0' : '1',
      ...extra,
    }
  if (receiver) return { searchcondition: 'receive_tel', searchcontent: receiver }
}

// 主单行没有明细、操作权限和版本。只能补充同一已授权订单的查询字段，不能凭网格行创建可操作订单。
export function merchantRows(orders: Order[], hits: Map<string, MerchantOrderHit>) {
  return orders.flatMap((order) => {
    const hit = hits.get(order.id)
    if (!hit) return []
    const accepted =
      hit.receive_status === 0 || hit.receive_status === 1 ? hit.receive_status === 1 : undefined
    const reviewed =
      hit.status_flag === 0 && (hit.normal_status === 3 || hit.normal_status === 4)
        ? hit.normal_status === 4
        : undefined
    return [
      {
        ...order,
        customerPhone: hit.customer_tel ?? undefined,
        phone: hit.receive_tel ?? '',
        accepted: accepted ?? order.accepted,
        reviewed,
        // 页面打开后其他门店可能已接单，旧操作集合不得用于已变化的状态。
        actions: accepted === order.accepted ? order.actions : [],
      },
    ]
  })
}

export function matchesOrderFilters(order: Order, filters: OrderFilters) {
  if (filters.acceptance && order.accepted !== (filters.acceptance === 'accepted')) return false
  if (
    filters.review &&
    (order.status !== 'completed' || order.reviewed !== (filters.review === 'reviewed'))
  )
    return false
  const customer = filters.customerPhone.trim()
  const receiver = filters.receiverPhone.trim()
  return (
    (!customer || !!order.customerPhone?.includes(customer)) &&
    (!receiver || !!order.phone?.includes(receiver))
  )
}

export function reviewLabel(order: Order) {
  if (order.status !== 'completed') return ''
  return order.reviewed === true ? '已评价' : order.reviewed === false ? '待评价' : '评价未记录'
}

export function acceptanceLabel(order: Order) {
  return order.accepted === true ? '已接单' : order.accepted === false ? '未接单' : '接单未记录'
}
