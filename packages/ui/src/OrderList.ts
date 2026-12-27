import { computed, onMounted, ref, watch } from 'vue'
import { officeOrders, type DeskOrder } from './officeOrders'
import { useRoute, useRouter } from 'vue-router'
import { merchantMatches, type MerchantOrderHit } from '@weact/api'
import {
  acceptanceLabel,
  emptyOrderFilters,
  merchantQuery,
  merchantRows,
  matchesOrderFilters,
  reviewLabel,
} from './orderFilters'
import type { MerchantApi, Order, OrderAction, OrderStatus, Profile } from '@weact/api'

export type ActionType = OrderAction['type']
export const statusText: Record<OrderStatus, string> = {
  unpaid: '待付款',
  paid: '待发货',
  shipped: '已发货',
  completed: '已完成',
  cancelled: '已关闭',
  refund_pending: '退款审核中',
  refunded: '已退款',
}
export const statusTone = {
  unpaid: 'warning',
  paid: 'primary',
  shipped: 'primary',
  completed: 'success',
  cancelled: 'info',
  refund_pending: 'warning',
  refunded: 'info',
} as const
export function actionLabel(action: ActionType, order: DeskOrder) {
  if (order.summary && action === 'logistics') return '补录运单'
  if (order.summary && action === 'ship') return '录入运单'
  return {
    accept: '接单',
    pickup: '确认自提',
    ship: '发货',
    logistics: '修改物流',
    remark: '备注',
    address: '修改收件信息',
    price: '改价',
    cancel: order.status === 'unpaid' ? '关闭订单' : '申请退单',
  }[action]
}
export const orderCurrency = (value: number) =>
  !Number.isFinite(value)
    ? '—'
    : '¥ ' + value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const orderTime = (value: string) =>
  !value ? '—' : new Date(value).toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }).slice(0, 16)
// 日期选择器读取浏览器本地的年月日，先换算到上海营业日。
const dayAt = (offset: number) =>
  new Date(orderTime(new Date(Date.now() - offset * 86400000).toISOString()).slice(0, 10) + 'T12:00:00')
export const dateShortcuts = [
  { text: '今天', value: () => [dayAt(0), dayAt(0)] },
  { text: '昨天', value: () => [dayAt(1), dayAt(1)] },
  { text: '最近 7 天', value: () => [dayAt(6), dayAt(0)] },
  { text: '最近 30 天', value: () => [dayAt(29), dayAt(0)] },
]
export const failureText = (error: unknown) =>
  error instanceof Error ? error.message : '操作未完成，请稍后重试'

export function orderState(order: DeskOrder) {
  if (order.unverifiedStage) return '待核对'
  if (order.summary && order.status === 'shipped') return '待签收'
  if (order.summary && order.status === 'paid' && !order.accepted) return '待接单'
  if (order.deliveryMethod === 'pickup') {
    if (order.status === 'paid') return '待自提'
    if (order.status === 'shipped') return '已交付自提'
  }
  return statusText[order.status]
}

export function allowedActions(order: DeskOrder, profile: Profile, priorities: ActionType[]) {
  if (order.summary) return order.actions
  if (!profile.permissions.includes('order:write')) return []
  return priorities.filter((type) => {
    const permission =
      type === 'cancel' ? 'order:cancel' : type === 'price' ? 'order:price' : 'order:write'
    return order.actions.includes(type) && profile.permissions.includes(permission)
  })
}

function csvCell(value: string | number) {
  const raw = typeof value === 'number' && !Number.isFinite(value) ? '' : String(value)
  const text = typeof value === 'string' && /^[\s\uFEFF]*[=+@\-＝＋－＠]/.test(raw) ? "'" + raw : raw
  return '"' + text.replace(/"/g, '""') + '"'
}

// 导出全部筛选结果，逐单保留应付、实付与退款状态，不能把待审核的金额视作已退款。
export function downloadOrders(title: string, orders: DeskOrder[]) {
  if (!orders.length) return
  const rows = [
    [
      '下单时间',
      '订单编号',
      '所属门店',
      '下单人',
      '商品及规格',
      '商品额（元）',
      '运费（元）',
      '调整额（元）',
      '应付（元）',
      '实付（元）',
      '支付方式',
      '状态',
      '接单',
      '配送方式',
      '收货人',
      '收货人电话',
      '地址',
      '快递公司',
      '快递单号',
      '发货时间',
      '备注',
      '关闭或退单原因',
      '导购',
      '下单提成快照（元）',
      '下单返分快照',
      '买家留言',
      '优惠券',
      '抵扣额（元）',
      '售后状态',
      '退款额（元）',
      '实收净额（元）',
      '下单人电话',
      '评价状态',
    ].join(','),
  ]
  for (const order of orders) {
    const delivery = order.logistics
    const refund = order.status === 'refunded' ? (order.refund?.amount ?? order.paidAmount) : 0
    const net = (Math.round(order.paidAmount * 100) - Math.round(refund * 100)) / 100
    const items = order.items
      .map((i) => [i.code, i.name, i.color, i.size, '×' + i.quantity].join(' '))
      .join(' / ')
    rows.push(
      [
        orderTime(order.createdAt),
        order.number,
        order.storeName,
        order.customer,
        items,
        order.subtotal,
        order.freight,
        order.adjustment,
        order.payable,
        order.paidAmount,
        order.paymentMethod,
        orderState(order),
        acceptanceLabel(order),
        order.deliveryMethod === 'pickup' ? '到店自提' : '快递配送',
        order.receiver,
        order.phone,
        order.address,
        delivery?.carrier || '',
        delivery?.trackingNo || '',
        delivery ? orderTime(delivery.shippedAt) : '',
        order.remark,
        order.cancelReason,
        ['online', 'cloud'].includes(order.storeId) || !order.guideId || order.guideId === '-1'
          ? ''
          : order.guideName || '',
        ['online', 'cloud'].includes(order.storeId) || !order.guideId || order.guideId === '-1'
          ? ''
          : (order.commission ?? ''),
        order.rewardPoints ?? '',
        order.buyerNote || '',
        order.coupon?.name ?? '',
        order.summary ? '' : (order.coupon?.amount ?? 0),
        order.refund
          ? { pending: '待审核', rejected: '已驳回', refunded: '已退款' }[order.refund.status]
          : '',
        order.summary ? '' : refund,
        order.summary ? '' : net,
        order.customerPhone ?? '',
        reviewLabel(order),
      ]
        .map(csvCell)
        .join(','),
    )
  }
  const href = URL.createObjectURL(
    new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
  )
  const a = document.createElement('a')
  a.href = href
  a.download = title + '-' + orderTime(new Date().toISOString()).slice(0, 10) + '.csv'
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(href), 2000)
}

export function useOrderList(
  props: { api: MerchantApi; profile: Profile },
  visible: (order: Order) => boolean,
  matches: (order: Order) => boolean,
) {
  const route = useRoute()
  const router = useRouter()
  const rows = ref<DeskOrder[]>([])
  const archived = ref(false)
  const hidden = ref<string[]>([])
  const busy = ref(false)
  const error = ref('')
  const term = ref('')
  const filters = ref(emptyOrderFilters())
  const hits = ref<Map<string, MerchantOrderHit>>()
  const querying = ref(false)
  const queryError = ref('')
  const period = ref<string[] | null>([])
  const status = ref('all')
  const source = officeOrders(props.profile, props.api)
  const readable = computed(() => source.readable)
  const serverPage = ref(1)
  const more = ref(false)
  let applied = { ...emptyOrderFilters(), number: '' }
  function reload() {
    return readPage(serverPage.value)
  }
  function search() {
    applied = { ...filters.value, number: term.value }
    return readPage(1)
  }
  async function readPage(target: number) {
    if (!readable.value || busy.value) return
    busy.value = true
    error.value = ''
    try {
      const result = await source.list(applied, target)
      hidden.value = result.hidden
      rows.value = result.rows.filter(visible)
      more.value = result.more
      serverPage.value = target
    } catch (e) {
      rows.value = []
      more.value = false
      error.value = failureText(e)
    } finally {
      busy.value = false
    }
  }
  function update(order: Order) {
    rows.value = rows.value.map((row) => (row.id === order.id ? order : row)).filter(visible)
  }
  watch(
    () => route.query.status,
    (value) => {
      status.value = typeof value === 'string' && Object.hasOwn(statusText, value) ? value : 'all'
    },
    { immediate: true },
  )
  function changeStatus(value: string) {
    status.value = value
    router.replace({ query: { ...route.query, status: value === 'all' ? undefined : value } })
  }
  function reset() {
    term.value = ''
    filters.value = emptyOrderFilters()
    period.value = []
    archived.value = false
    changeStatus('all')
    if (source.paged) void search()
  }
  // 企业筛选走独立表单。隐藏列表只存在于旧演示账本。分店不能调用云总店接口。
  const query = computed(() =>
    !source.paged && readable.value && props.profile.scope === 'admin' && !archived.value
      ? merchantQuery(filters.value)
      : undefined,
  )
  watch([query, rows], ([fields], _, onCleanup) => {
    hits.value = undefined
    queryError.value = ''
    querying.value = !!fields
    if (!fields) return
    let current = true
    const timer = setTimeout(async () => {
      try {
        const result = await merchantMatches(props.api.postage.orders.search, fields, () => current)
        if (current) hits.value = result
      } catch (e) {
        if (current) queryError.value = failureText(e)
      } finally {
        if (current) querying.value = false
      }
    }, 180)
    onCleanup(() => {
      current = false
      clearTimeout(timer)
    })
  })
  const matchesSearch = computed<DeskOrder[]>(() => {
    if (querying.value || queryError.value) return []
    const keyword = source.paged ? '' : term.value.trim().toLowerCase()
    const range = period.value
    const candidates = hits.value ? merchantRows(rows.value, hits.value) : rows.value
    return candidates.filter((order) => {
      if (!matches(order) || hidden.value.includes(order.id) !== archived.value) return false
      if (!source.paged && !matchesOrderFilters(order, filters.value)) return false
      if (range?.length === 2) {
        const day = orderTime(order.createdAt).slice(0, 10)
        if (day < range[0] || day > range[1]) return false
      }
      return (
        !keyword ||
        [
          order.number,
          order.id,
          order.customerId,
          order.customer,
          order.customerPhone,
          order.receiver,
          order.phone,
          order.logistics?.trackingNo,
          order.remark,
          order.buyerNote,
          order.guideName,
          ...order.items.flatMap((i) => [i.code, i.name, i.skuId]),
        ].some((field) => field?.toLowerCase().includes(keyword))
      )
    })
  })
  const counts = computed(() => {
    const totals: Record<string, number> = { all: matchesSearch.value.length }
    for (const row of matchesSearch.value) {
      if (!row.unverifiedStage) totals[row.status] = (totals[row.status] ?? 0) + 1
    }
    return totals
  })
  const filtered = computed(() =>
    matchesSearch.value.filter(
      (row) => status.value === 'all' || (!row.unverifiedStage && row.status === status.value),
    ),
  )
  onMounted(reload)
  return {
    source,
    more,
    serverPage,
    readPage,
    search,
    rows,
    archived,
    busy,
    error,
    term,
    filters,
    queryError,
    querying,
    period,
    status,
    readable,
    reload,
    update,
    reset,
    counts,
    filtered,
    changeStatus,
  }
}
