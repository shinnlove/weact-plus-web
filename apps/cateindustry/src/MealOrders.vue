<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Banknote,
  RefreshCw,
  ShoppingBasket,
  ReceiptText,
  Check,
  Utensils,
} from '@lucide/vue'
import type { cateringClient, MealHistoryRow, MealOrderDetail, MealOrderHeader } from '@weact/api'
import Scenery from './Scenery.vue'
import MealPayment from './MealPayment.vue'
import RoundAction from './RoundAction.vue'
import { useDiningRefresh } from '@weact/ui/useDiningRefresh'
import type { Addition } from './menuEntry'

const props = defineProps<{
  api: ReturnType<typeof cateringClient>
  oid: string
  submitted: boolean
  page: number
  eid: string
  branchId: string
  example: boolean
}>()
const emit = defineEmits<{
  history: [page: number]
  detail: [oid: string, page: number]
  menu: [branchId?: string]
  basket: [branchId?: string]
  extra: [branchId: string, addition: Addition]
}>()

const size = 20
const historyLimit = 100
const records = ref<MealHistoryRow[]>([])
const detail = ref<MealOrderDetail>()
const order = computed(() => detail.value?.order)
const summary = computed(() => records.value.find((row) => row.order_id === props.oid))
// 原收银页以每页 20 单显示本人餐单，new 只高亮所选订单，不触发支付。
const cashierLink = computed(() => {
  if (__WEACT_BACKEND__ !== 'api') return ''
  const sid = summary.value?.consume_subbranch_id || props.branchId
  if (!sid || !props.oid) return ''
  const index = records.value.findIndex((row) => row.order_id === props.oid)
  const page = index >= 0 && index < historyLimit ? Math.floor(index / size) + 1 : props.page
  const query = new URLSearchParams({ e_id: props.eid, sid, new: props.oid, page: String(page) })
  return (
    (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '') +
    '/CateIndustry/CateOrder/index?' +
    query
  )
})
// 只在历史接口返回的同店同次用餐内关联。桌号会变，不能用来配对餐单。
function sameMeal(row: MealHistoryRow, other: MealHistoryRow) {
  return (
    !!row.session_id &&
    row.session_id === other.session_id &&
    !!row.consume_subbranch_id &&
    row.consume_subbranch_id === other.consume_subbranch_id &&
    row.is_outsend === 0 &&
    other.is_outsend === 0
  )
}
const siblings = computed(() => {
  const row = summary.value
  if (!row) return []
  return records.value
    .filter((other) => other.order_id !== row.order_id && sameMeal(row, other))
    .sort((a, b) => (a.round_no ?? 0) - (b.round_no ?? 0))
})
// 同一堂食未结账即可追加，门店是否已接单不影响下一轮。
function showAction(row: MealHistoryRow) {
  return (
    !!row.consume_subbranch_id &&
    !!row.session_id &&
    row.is_payed === 0 &&
    row.is_outsend === 0 &&
    !row.fullyReturned
  )
}
const openRow = ref<MealOrderDetail>()
const viewport = ref<HTMLElement>()
const loading = ref(false)
const acting = ref(false)
const paying = ref(false)
const busy = computed(() => loading.value || acting.value || paying.value)
const error = ref('')
const notice = ref('')
const sheet = ref<HTMLDialogElement>()
type Prompt =
  { kind: 'remove'; entry: MealHistoryRow } | { kind: 'counter' | 'cancel'; entry: MealOrderHeader }
const prompt = ref<Prompt>()
const counter = ref<1 | 3>()
type Order = MealHistoryRow | MealOrderHeader
const unpaid = (o: Order) => o.is_payed === 0 && !o.fullyReturned
const cancellable = (o: Order) => unpaid(o) && (o.receive_status === 0 || o.is_outsend === 1)
const complete = (o: Order) => o.is_payed === 1 && o.is_send === 1 && o.receive_status === 1
const payment = (o: Order) =>
  o.fullyReturned
    ? '无需支付'
    : (['未选择', '现金支付', '微信支付', '刷卡支付'][o.pay_method ?? -1] ?? '未记录')
const status = (o: Order) =>
  o.fullyReturned
    ? '已全部退菜'
    : o.is_payed === 1
      ? '已支付'
      : o.is_payed === 0
        ? '未支付'
        : '付款状态待核'
const received = (o: Order) =>
  o.receive_status === 1 ? '已接收' : o.receive_status === 0 ? '等待接收' : '接收状态待核'
const amount = (value: number | null) => (value == null ? '—' : '¥' + value.toFixed(2))
const staffRound = computed(() => {
  if (!summary.value) return
  const current = summary.value.round_no ?? 0
  return siblings.value.filter((row) => row.staffOrdered && (row.round_no ?? 0) > current).at(-1)
})
// 仅作顾客核对。按同店、同次用餐的未付轮次汇总，不作为任何收款请求的金额。
// historyOrder 不返回总数，取满一页时无法判断是否还有较早的餐单，不能把小计写成合计。
const partialHistory = computed(() => records.value.length >= historyLimit)
const mealBalance = computed(() => {
  const row = summary.value
  if (!row || !siblings.value.length || partialHistory.value) return
  let cents = 0
  let count = 0
  const seen = new Set<string>()
  for (const item of [row, ...siblings.value]) {
    if (seen.has(item.order_id)) return
    seen.add(item.order_id)
    if (item.fullyReturned || item.is_payed === 1) continue
    const total = item.total_price
    if (!unpaid(item) || total === null || total < 0 || Math.round(total * 100) / 100 !== total) return
    cents += Math.round(total * 100)
    if (!Number.isSafeInteger(cents)) return
    count++
  }
  return count ? { count, total: cents / 100 } : undefined
})
const moment = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const month = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: 'long',
})
const when = (time?: number | null) => (time ? moment.format(time * 1000) : '时间未记录')
const roundLabel = (n: number | null) => (n ? '第 ' + n + ' 轮' + (n > 1 ? ' · 追加' : '') : '')
const place = (record: MealHistoryRow) => {
  const shop = record.consume_subbranch_id
  const name = props.example && shop === 'cafe-jinhua' ? '金华店' : shop
  const table =
    record.is_outsend === 1 ? '外卖' : record.consume_table_id ? record.consume_table_id + ' 桌' : null
  return [name, table, roundLabel(record.round_no)].filter(Boolean).join(' · ')
}
const groups = computed(() => {
  const data = new Map<string, MealHistoryRow[]>()
  for (const entry of records.value) {
    const key = entry.order_time ? month.format(entry.order_time * 1000) : '其他订单'
    if (!data.has(key)) data.set(key, [])
    data.get(key)!.push(entry)
  }
  return [...data]
})
const message = (e: unknown) => (e instanceof Error ? e.message : '订单暂时无法读取，请重试。')
let version = 0
async function readOrder(id: string) {
  const data = await props.api.orderInfo(id)
  if (data.order.order_id !== id || data.order.cus_mark_del === 1)
    throw Error('未找到该订单，请返回我的订单。')
  return data
}
async function summaryRows(oid: string, page: number) {
  if (!oid) return nearbyRows(oid, page)
  // 顾客留在某一轮详情时，店员追加可能把原单挤到次页。先取包含新轮次的一份快照。
  const { rows } = await props.api.historyOrders(1, historyLimit)
  if (rows.length < historyLimit || rows.some((r) => r.order_id === oid)) return rows
  const nearby = await nearbyRows(oid, page)
  const ids = new Set(rows.map((r) => r.order_id))
  return rows.concat(nearby.filter((r) => !ids.has(r.order_id)))
}
// 详情的历史页定位有可能因为后来新下单而偏移。只允许用原单号找回顾客本人的摘要。
async function nearbyRows(oid: string, page: number) {
  const list = await props.api.historyOrders(page, size)
  if (!oid || list.rows.some((r) => r.order_id === oid)) return list.rows
  const pages = new Set([1, page + 1, page - 1])
  for (const candidate of pages) {
    if (candidate < 1 || candidate === page || (candidate > page && list.rows.length < size)) continue
    const other = await props.api.historyOrders(candidate, size)
    if (other.rows.some((r) => r.order_id === oid)) return other.rows
  }
  return list.rows
}
function syncSummary(rows: MealHistoryRow[], data: MealOrderDetail) {
  const row = rows.find((r) => r.order_id === data.order.order_id)
  if (row)
    Object.assign(row, {
      receive_status: data.order.receive_status,
      is_payed: data.order.is_payed,
      is_outsend: data.order.is_outsend,
      is_send: data.order.is_send,
      pay_method: data.order.pay_method,
      fullyReturned: data.order.fullyReturned,
      staffOrdered: data.order.staffOrdered,
      total_price: data.order.total_price,
    })
}
const activeMeal = computed(() => !!summary.value && showAction(summary.value))
const otherRound = computed(() => siblings.value.find((item) => showAction(item)))
useDiningRefresh(
  () =>
    !busy.value &&
    !prompt.value &&
    (props.oid
      ? !!order.value && ((!order.value.fullyReturned && !complete(order.value)) || !!otherRound.value)
      : records.value.some((row) => !row.fullyReturned && !complete(row))),
  async (current) => {
    const { oid, page } = props
    const previous = version
    // 历史中展开的明细也须重读，防止门店退菜后总价已变、份数仍是旧值。
    const id = oid || openRow.value?.order.order_id
    const [list, info] = await Promise.all([
      summaryRows(oid, page),
      id ? readOrder(id) : Promise.resolve(undefined),
    ])
    if (!current() || previous !== version) return
    if (info && (oid || openRow.value?.order.order_id === id)) {
      syncSummary(list, info)
      if (oid) detail.value = info
      else openRow.value = info
    }
    if (openRow.value && !list.some((r) => r.order_id === openRow.value?.order.order_id))
      openRow.value = undefined
    records.value = list
  },
)
async function refresh(feedback = '', warning = '') {
  const current = ++version
  acting.value = false
  loading.value = true
  detail.value = undefined
  records.value = []
  openRow.value = undefined
  notice.value = feedback
  error.value = warning
  const { oid, page, eid } = props
  try {
    const actor = await props.api.session()
    if (!actor.authenticated || actor.role !== 'CUSTOMER' || !actor.userId || actor.tenantId !== eid)
      throw Error('请使用本店的顾客账号查看订单。')
    if (current !== version) return
    if (oid) {
      // 详情没有桌号、流水号和时间，只能取同一历史主单补充，不能套用当前设备的选桌。
      const [data, list] = await Promise.all([readOrder(oid), summaryRows(oid, page).catch(() => null)])
      if (current !== version) return
      detail.value = data
      records.value = list ?? []
      if (summary.value) syncSummary(records.value, data)
      else
        notice.value = [feedback, '未取得这笔订单的下单时间和桌号，可从「我的订单」重新进入。']
          .filter(Boolean)
          .join(' ')
    } else {
      const list = await props.api.historyOrders(page, size)
      if (current !== version) return
      if (!list.rows.length && page > 1 && feedback) {
        emit('history', page - 1)
        return
      }
      records.value = list.rows
    }
  } catch (e) {
    if (current === version)
      error.value =
        (e as { status?: number }).status === 404 ? '未找到该订单，可能已取消或删除。' : message(e)
  } finally {
    if (current === version) {
      loading.value = false
      if (viewport.value) viewport.value.scrollTop = 0
    }
  }
}
function dismiss() {
  sheet.value?.close()
  prompt.value = undefined
  counter.value = undefined
}
function ask(action: Prompt) {
  if (busy.value) return
  prompt.value = action
  counter.value = undefined
  void nextTick(() => sheet.value?.showModal())
}
async function perform(task: (current: number) => Promise<void>) {
  if (busy.value) return
  const current = version
  acting.value = true
  notice.value = ''
  error.value = ''
  try {
    await task(current)
  } catch (e) {
    if (current === version) await refresh('', message(e))
  } finally {
    if (current === version) acting.value = false
  }
}
function extra(entry: MealHistoryRow) {
  void perform(async (current) => {
    // 下单后门店有可能已结账。重读顾客餐单，避免从过期页面跳到别店或误提示加餐。
    const list = await summaryRows(entry.order_id, props.page)
    if (current !== version) return
    const fresh = list.find((row) => row.order_id === entry.order_id)
    if (
      !fresh?.consume_subbranch_id ||
      !fresh.session_id ||
      !sameMeal(entry, fresh) ||
      !showAction(fresh)
    ) {
      await refresh('餐单状态已更新，请重新查看。')
      return
    }
    emit('extra', fresh.consume_subbranch_id, {
      sessionId: fresh.session_id,
      table: fresh.consume_table_id || '',
    })
  })
}
function confirm() {
  const action = prompt.value
  const method = counter.value
  if (!action || busy.value || (action.kind === 'counter' && !method)) return
  dismiss()
  void perform(async (current) => {
    const id = action.entry.order_id
    if (action.kind === 'remove') {
      await props.api.deleteOrder(id)
      if (current === version) await refresh('该订单已从我的订单中移除。')
    } else if (action.kind === 'cancel') {
      const shop = summary.value?.consume_subbranch_id
      await props.api.cancelOrder(id)
      if (current !== version) return
      if (shop) emit('basket', shop)
      else emit('history', props.page)
    } else if (method) {
      await props.api.payMethod(id, method)
      if (current === version) emit('history', props.page)
    }
  })
}
function edit(entry: MealHistoryRow) {
  void perform(async (current) => {
    const result = await props.api.editOrderCheck(entry.order_id)
    if (current !== version) return
    if (result.errCode === 0) emit('detail', entry.order_id, props.page)
    else await refresh('', result.errMsg || '订单状态已变化，请重新查看。')
  })
}
function toggle(entry: MealHistoryRow) {
  if (openRow.value?.order.order_id === entry.order_id) {
    openRow.value = undefined
    return
  }
  void perform(async (current) => {
    const data = await readOrder(entry.order_id)
    if (current === version) {
      openRow.value = data
      // 展开明细的同时刷新该行的收款及接收状态。
      syncSummary(records.value, data)
    }
  })
}
watch(
  () => [props.eid, props.oid, props.page, props.branchId],
  () => {
    dismiss()
    paying.value = false
    acting.value = false
    document.title = (props.oid ? '订单详情' : '我的订单') + (props.example ? ' · 山岚咖啡' : '')
    void refresh(props.submitted ? '您的订单已经提交，可在我的订单查看。' : '')
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  version++
  dismiss()
})
</script>
<template>
  <main id="page_intelOrder" :class="{ myOrderCon: !!oid }">
    <header class="masthead">
      <Scenery v-if="example" />
      <button
        class="back"
        type="button"
        :aria-label="oid ? '返回我的订单' : '返回菜单'"
        :disabled="busy"
        @click="oid ? emit('history', page) : emit('menu')"
      >
        <ChevronLeft :size="23" />
      </button>
      <div>
        <span class="wordmark">{{ example ? 'SHANLAN COFFEE' : 'ORDER' }}</span>
        <h1>{{ oid ? '订单详情' : '我的订单' }}</h1>
      </div>
      <button type="button" class="reload" :disabled="busy" aria-label="刷新订单" @click="refresh()">
        <RefreshCw :size="17" />
      </button>
    </header>
    <div class="center" ref="viewport" :aria-busy="loading">
      <p v-if="notice" role="status" class="notice-message">{{ notice }}</p>
      <p v-if="error" role="alert" class="notice-message warning">
        {{ error }} <button type="button" :disabled="busy" @click="refresh()">重试</button>
      </p>
      <p v-if="loading" class="hint" role="status">正在读取订单…</p>
      <div v-else-if="oid && detail && order" class="oneHistory">
        <article class="orderinfo" :data-id="oid">
          <div class="content2">
            <div class="conTop"></div>
            <div class="conCenter" :class="{ 'staff-details': order.staffOrdered }">
              <div class="ticket-label">
                <span class="table">
                  {{ (summary && place(summary)) || (order.is_outsend === 1 ? '外卖' : '餐单') }}
                  <strong v-if="order.staffOrdered" class="staff-badge">门店代点</strong>
                </span>
                <span class="pay_status" :class="{ paid: order.is_payed === 1 }">{{
                  status(order)
                }}</span>
              </div>
              <div aria-live="polite">
                <button
                  v-if="staffRound"
                  type="button"
                  class="staff-round-link"
                  :disabled="busy"
                  @click="emit('detail', staffRound.order_id, page)"
                >
                  <strong>门店代点 · {{ roundLabel(staffRound.round_no) }}</strong>
                  查看明细<ChevronRight :size="14" aria-hidden="true" />
                </button>
              </div>
              <h2 class="total">
                {{ summary?.session_id ? '本轮餐单金额' : '本次消费总金额' }}
                <em>{{ amount(order.total_price) }}</em>
              </h2>
              <p v-if="summary" class="buyTime">{{ when(summary.order_time) }}</p>
              <div v-if="mealBalance" class="meal-balance">
                <span>本次用餐未结合计</span>
                <em>{{ amount(mealBalance.total) }}</em>
                <small>
                  共 {{ mealBalance.count }} 轮未结{{ unpaid(order) ? '，下方付款仅限本轮' : '' }}
                </small>
              </div>
              <p v-else-if="summary?.session_id && partialHistory" class="buyTime">
                仅显示部分记录，暂不统计未结合计。
              </p>
              <p v-if="activeMeal" class="extra-tip" aria-live="polite">
                {{ order.receive_status === 0 ? '等待门店接单' : '门店已接单' }}，可直接追加菜品。
              </p>
              <p v-else-if="otherRound" class="extra-tip">
                本次用餐还有未结餐单，可在未结餐单中继续加餐。
              </p>
              <p v-else-if="order.fullyReturned" class="extra-tip">本轮菜品已全部退回，无需支付。</p>
              <p
                v-else-if="!partialHistory && order.is_payed === 1 && summary?.session_id"
                class="extra-tip"
              >
                本轮已支付，重新点餐将开新单。
              </p>
              <table class="details-table">
                <tbody>
                  <tr>
                    <th>订单号</th>
                    <td>{{ summary?.visual_number || oid }}</td>
                  </tr>
                  <tr v-if="!order.fullyReturned">
                    <th>接收状态</th>
                    <td>{{ received(order) }}</td>
                  </tr>
                  <tr
                    v-if="!order.fullyReturned && order.receive_status === 1 && order.is_send !== null"
                  >
                    <th>{{ order.is_outsend === 1 ? '配送状态' : '上餐状态' }}</th>
                    <td>
                      {{
                        order.is_outsend === 1
                          ? order.is_send
                            ? '已送达'
                            : '未送达'
                          : order.is_send
                            ? '已上齐'
                            : '未上齐'
                      }}
                    </td>
                  </tr>
                  <tr>
                    <th>支付方式</th>
                    <td>{{ payment(order) }}</td>
                  </tr>
                </tbody>
              </table>
              <p
                class="notable"
                v-if="
                  summary &&
                  !order.fullyReturned &&
                  order.is_outsend === 0 &&
                  !summary.consume_table_id &&
                  order.is_send === 0
                "
              >
                请扫描桌号绑定订单。
              </p>
              <p
                v-if="unpaid(order) && (order.pay_method === 1 || order.pay_method === 3)"
                class="counter-info"
              >
                请等候店员{{
                  order.pay_method === 1 ? '收取现金' : '刷卡结账'
                }}，收款后刷新订单查看支付状态。
              </p>
              <h3 class="dishes-title">
                点餐明细<span>{{ detail.rows.length }} 项</span>
              </h3>
              <ul>
                <li v-for="(item, index) in detail.rows" :key="index" class="fixed">
                  <p>
                    <span class="seq">{{ index + 1 }}</span>{{ item.cate_name || item.cate_id }}
                    <span class="units">× {{ item.amount ?? '—' }}</span>
                    <small v-if="item.special_mark">{{ item.special_mark }}</small>
                    <small class="returned-count" v-if="item.returnedAmount"
                      >已退 {{ item.returnedAmount }} {{ item.unit_name || '份' }}</small
                    >
                  </p>
                  <em
                    >{{ amount(item.price)
                    }}<small v-if="item.unit_name"> / {{ item.unit_name }}</small></em
                  >
                </li>
              </ul>
              <p v-if="!detail.rows.length" class="hint">暂无菜品明细</p>
              <section class="rounds" v-if="siblings.length">
                <h3 class="dishes-title">
                  本次用餐的其他餐单
                  <span>{{ partialHistory ? '部分记录' : siblings.length + ' 轮' }}</span>
                </h3>
                <button
                  type="button"
                  v-for="item in siblings"
                  :key="item.order_id"
                  :disabled="busy"
                  @click="emit('detail', item.order_id, page)"
                >
                  <span>
                    {{ roundLabel(item.round_no) || item.visual_number || item.order_id }}
                    <strong v-if="item.staffOrdered" class="staff-badge">门店代点</strong>
                    <small
                      >{{ item.fullyReturned ? '' : received(item) + ' · ' }}{{ status(item) }}</small
                    >
                  </span>
                  <em>{{ amount(item.total_price) }}</em>
                  <ChevronRight :size="16" aria-hidden="true" />
                </button>
              </section>
            </div>
            <div class="conBottom"></div>
          </div>
        </article>
      </div>
      <template v-else-if="!oid">
        <section class="content buyHistory" v-for="[label, entries] in groups" :key="label">
          <div class="oneHistory">
            <h2 class="data">{{ label }}</h2>
            <article
              class="orderinfo"
              v-for="item in entries"
              :key="item.order_id"
              :data-id="item.order_id"
            >
              <div class="content3">
                <div class="conTop"></div>
                <div class="conCenter">
                  <div class="operateOrder">
                    <h2>
                      总金额 <em>{{ amount(item.total_price) }}</em>
                    </h2>
                    <button
                      class="small ui-color-button blue editorder"
                      type="button"
                      :disabled="busy"
                      v-if="unpaid(item) && item.pay_method === 0"
                      @click="edit(item)"
                    >
                      编辑
                    </button>
                    <button
                      class="small ui-color-button bright-red delorder"
                      type="button"
                      :disabled="busy"
                      v-if="cancellable(item) || complete(item)"
                      @click="ask({ kind: 'remove', entry: item })"
                    >
                      删除
                    </button>
                  </div>
                  <p class="table" v-if="place(item)">
                    {{ place(item) }}
                    <strong v-if="item.staffOrdered" class="staff-badge">门店代点</strong>
                  </p>
                  <p class="buyTime">订单号 {{ item.visual_number || item.order_id }}</p>
                  <p class="buyTime">下单时间 {{ when(item.order_time) }}</p>
                  <table class="orderstatus">
                    <thead>
                      <tr>
                        <th>订餐方式</th>
                        <th>支付方式</th>
                        <th>订单状态</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td class="orderstyle">
                          {{
                            item.is_outsend === 1 ? '外卖' : item.is_outsend === 0 ? '堂食' : '未记录'
                          }}
                        </td>
                        <td class="paymethod">{{ payment(item) }}</td>
                        <td class="paystatus" :class="{ paid: item.is_payed === 1 }">
                          {{ status(item)
                          }}<small v-if="!item.fullyReturned" class="thisreceived">{{
                            received(item)
                          }}</small>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  <p
                    v-if="unpaid(item) && (item.pay_method === 1 || item.pay_method === 3)"
                    class="counter-info"
                  >
                    已选择{{ item.pay_method === 1 ? '现金' : '刷卡' }}，请等候店员结账。
                  </p>
                  <RoundAction
                    v-if="showAction(item)"
                    :waiting="item.receive_status === 0"
                    :busy="busy"
                    @extra="extra(item)"
                  />
                  <ul v-if="openRow?.order.order_id === item.order_id">
                    <li v-for="(line, index) in openRow.rows" :key="index" class="fixed">
                      <p>
                        {{ line.cate_name || line.cate_id }} × {{ line.amount ?? '—'
                        }}<small v-if="line.special_mark">{{ line.special_mark }}</small>
                        <small class="returned-count" v-if="line.returnedAmount"
                          >已退 {{ line.returnedAmount }} {{ line.unit_name || '份' }}</small
                        >
                      </p>
                      <em
                        >{{ amount(line.price)
                        }}<small v-if="line.unit_name"> / {{ line.unit_name }}</small></em
                      >
                    </li>
                    <li class="hint" v-if="!openRow.rows.length">暂无菜品明细</li>
                  </ul>
                  <div class="view-links">
                    <button
                      type="button"
                      :disabled="busy"
                      :aria-expanded="openRow?.order.order_id === item.order_id"
                      @click="toggle(item)"
                    >
                      {{ openRow?.order.order_id === item.order_id ? '收起明细' : '展开明细'
                      }}<ChevronDown :size="14" aria-hidden="true" />
                    </button>
                    <button
                      class="show-order"
                      type="button"
                      :disabled="busy"
                      @click="emit('detail', item.order_id, page)"
                    >
                      查看详情<ChevronRight :size="15" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div class="conBottom"></div>
              </div>
            </article>
          </div>
        </section>
        <div class="oneHistory" v-if="!records.length && !error">
          <div class="orderinfo">
            <div class="content2">
              <div class="conTop"></div>
              <div class="conCenter empty-orders">
                <ReceiptText :size="36" :stroke-width="1.5" />
                <h2>{{ page === 1 ? '暂时没有任何您的订单信息。' : '本页没有点餐记录。' }}</h2>
              </div>
              <div class="conBottom"></div>
            </div>
          </div>
        </div>
        <nav v-if="page > 1 || records.length === size" aria-label="订单分页">
          <button type="button" :disabled="busy || page <= 1" @click="emit('history', page - 1)">
            上一页
          </button>
          <span>第 {{ page }} 页</span>
          <button
            type="button"
            :disabled="busy || records.length < size"
            @click="emit('history', page + 1)"
          >
            下一页
          </button>
        </nav>
      </template>
    </div>
    <footer class="footFix" v-if="oid">
      <button type="button" class="historyorder" :disabled="busy" @click="emit('history', page)">
        我的订单
      </button>
      <template v-if="order && unpaid(order)">
        <button
          v-if="activeMeal && summary"
          type="button"
          class="extra-now"
          :disabled="busy"
          @click="extra(summary)"
        >
          继续加餐
        </button>
        <button
          type="button"
          v-if="cancellable(order)"
          class="cancelorder"
          :disabled="busy"
          @click="ask({ kind: 'cancel', entry: order })"
        >
          取消订单
        </button>
        <button
          type="button"
          v-if="order.is_outsend === 0"
          class="cashcardpay"
          :disabled="busy"
          @click="ask({ kind: 'counter', entry: order })"
        >
          现金/刷卡
        </button>
        <MealPayment
          :api="api"
          :order="order"
          :cashier-link="cashierLink"
          :number="summary?.visual_number || order.order_id"
          :disabled="busy"
          :example="example"
          @busy="paying = $event"
          @refresh="refresh($event)"
        />
      </template>
      <button
        v-else-if="otherRound"
        type="button"
        class="cateshop"
        :disabled="busy"
        @click="emit('detail', otherRound.order_id, page)"
      >
        查看未结餐单
      </button>
      <button
        type="button"
        v-else
        class="cateshop"
        :disabled="busy"
        @click="emit('menu', summary?.consume_subbranch_id || undefined)"
      >
        {{ order?.is_payed === 1 || order?.fullyReturned ? '重新点餐' : '继续点餐' }}
      </button>
    </footer>
    <footer class="footFix" v-else>
      <button type="button" class="cateshop" :disabled="busy" @click="emit('menu')">
        <Utensils :size="16" />继续点餐
      </button>
      <button type="button" class="mycart" :disabled="busy" @click="emit('basket')">
        <ShoppingBasket :size="17" />我的餐车
      </button>
    </footer>
    <dialog ref="sheet" aria-labelledby="order-action-title" @cancel.prevent="dismiss">
      <template v-if="prompt">
        <h2 id="order-action-title">
          {{
            prompt.kind === 'counter' ? '现金/刷卡' : prompt.kind === 'cancel' ? '取消订单' : '删除订单'
          }}
        </h2>
        <template v-if="prompt.kind === 'counter'">
          <p>请选择到店结账方式，实际收款由店员确认。</p>
          <div class="counter-choices">
            <button
              type="button"
              :aria-pressed="counter === 1"
              :disabled="prompt.entry.pay_method === 1"
              @click="counter = 1"
            >
              <Banknote :size="21" />现金<Check v-if="counter === 1" :size="16" />
            </button>
            <button
              type="button"
              :aria-pressed="counter === 3"
              :disabled="prompt.entry.pay_method === 3"
              @click="counter = 3"
            >
              <CreditCard :size="21" />刷卡<Check v-if="counter === 3" :size="16" />
            </button>
          </div>
        </template>
        <p v-else-if="prompt.kind === 'cancel'">
          确定取消这笔订单吗？菜品会按原来的制作要求退回下单门店的餐车。
        </p>
        <p v-else-if="complete(prompt.entry)">从「我的订单」中删除这笔已完成的订单？此操作无法撤销。</p>
        <p v-else>删除会取消这笔订单，菜品不会退回餐车。确定删除吗？</p>
        <div class="confirm-row">
          <button type="button" @click="dismiss">
            {{ prompt.kind === 'counter' ? '取消' : '暂不' }}
          </button>
          <button
            type="button"
            :class="{ danger: prompt.kind !== 'counter' }"
            :disabled="busy || (prompt.kind === 'counter' && !counter)"
            @click="confirm"
          >
            {{
              prompt.kind === 'counter' ? '确认选择' : prompt.kind === 'cancel' ? '确认取消' : '确认删除'
            }}
          </button>
        </div>
      </template>
    </dialog>
  </main>
</template>
<style scoped src="./mealOrders.css"></style>
