<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import { useDiningRefresh } from '@weact/ui/useDiningRefresh'
import { Bell, Coffee, RefreshCw, Search } from '@lucide/vue'
import type {
  BranchBill,
  BranchMeal,
  BranchMealDetail,
  BranchReceipt,
  MealOrderLine,
  MerchantApi,
  Profile,
} from '@weact/api'
import { errorText } from './inventory'
import { readMealPage, type MealFilter } from './mealQuery'

const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const demo = __WEACT_BACKEND__ !== 'api'
const StaffMeal = defineAsyncComponent(() => import('./StaffMeal.vue'))
const ordering = ref<BranchMeal>()
const canWork = computed(() => profile.permissions.includes('cate-order-receive'))
const canCollect = computed(() => profile.permissions.includes('cate-order-collect'))
const rows = ref<BranchMeal[]>([])
const total = ref(0)
const pending = ref<number>()
const countChanged = ref(false)
const busy = ref(false)
const failure = ref('')
const notice = ref('')
const receipt = ref<BranchReceipt>()
const page = ref(1)
const size = ref(10)
const query = ref('')
const applied = ref('')
const filter = ref<MealFilter>('all')
type MealFacts = { nickname?: string; paid?: number }
const facts = ref(new Map<string, MealFacts>())
const selection = ref<string[]>([])
const checked = computed(() => rows.value.filter((r) => selection.value.includes(r.order_id)))
const pages = computed(() => Math.max(1, Math.ceil(total.value / size.value)))
const date = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Shanghai',
})
const yuan = (amount: number | null) => (amount == null ? '—' : '¥' + amount.toFixed(2))
const money = (fen: number) => '¥' + Math.floor(fen / 100) + '.' + String(fen % 100).padStart(2, '0')
const method = (id: number | null) => ['未选方式', '现金', '微信支付', '刷卡'][id ?? -1] ?? '方式待核'
const number = (r: BranchMeal) => r.visual_number || r.order_id
const seat = (r: BranchMeal) =>
  r.is_outsend === 1 ? '外送' : r.consume_table_id ? r.consume_table_id + ' 桌' : '未登记桌号'
const round = (r: BranchMeal) =>
  r.round_no ? (r.round_no > 1 ? '追加 · ' : '') + '第 ' + r.round_no + ' 轮' : ''
// 预览的 orderIds 定义收款范围。仅用同一用餐记录的展示编号和轮次帮助店员辨认。
function billLabel(id: string, sessionId: string) {
  const row = rows.value.find((r) => r.order_id === id && r.session_id === sessionId)
  if (!row) return '主单 ' + id
  return [seat(row), round(row), number(row)].filter(Boolean).join(' · ')
}
const waiting = (r: BranchMeal) => !r.fullyReturned && r.receive_status === 0
const preparing = (r: BranchMeal) => !r.fullyReturned && r.receive_status === 1 && r.is_send === 0
const canOrder = (r: BranchMeal) =>
  canWork.value &&
  !r.fullyReturned &&
  !!r.session_id &&
  r.is_outsend === 0 &&
  (r.is_payed === 0 || r.is_payed === 1)
const canReturn = (r: BranchMeal) =>
  canWork.value &&
  !r.fullyReturned &&
  !!r.session_id &&
  r.is_outsend === 0 &&
  r.is_payed === 0 &&
  (r.receive_status === 0 || r.receive_status === 1)
const payable = (r: BranchMeal) =>
  canCollect.value &&
  !r.fullyReturned &&
  r.is_outsend === 0 &&
  r.receive_status === 1 &&
  r.is_payed === 0 &&
  (r.pay_method === 1 || r.pay_method === 3) &&
  (r.total_price ?? 0) > 0

type Operation = 'receive' | 'serve' | 'remark' | 'detail' | 'collect' | 'combine'
type Sheet = {
  kind: Operation
  orders: BranchMeal[]
  details: BranchMealDetail[]
  bill?: BranchBill
  returning?: { line: MealOrderLine; quantity: string; requestId: string }
}
const labels = {
  receive: ['接收餐单', '确认接单'],
  serve: ['整单上齐', '确认上齐'],
  remark: ['整单备注', '保存备注'],
  detail: ['餐单明细', ''],
  collect: ['单笔收款', demo ? '确认模拟收款' : '已收款，确认入账'],
  combine: ['核对本次用餐', demo ? '确认模拟合结' : '已收款，确认合结'],
}
const sheet = ref<Sheet>()
const note = ref('')
const formError = ref('')

// 只预览本行的变化。提交时携带原明细标识和可退份数，金额始终由本店账本计算。
const returnPreview = computed(() => {
  const order = sheet.value?.orders[0]
  const draft = sheet.value?.returning
  if (!draft || !order || !canReturn(order) || order.total_price == null) return
  const { amount, price, returnLineId } = draft.line
  const quantity = Number(draft.quantity)
  if (
    !returnLineId ||
    amount == null ||
    !Number.isSafeInteger(amount) ||
    !/^[1-9]\d*$/.test(draft.quantity) ||
    quantity > amount
  )
    return
  const deduct = Math.round(price * 100) * quantity
  const due = Math.round(order.total_price * 100) - deduct
  if (!Number.isSafeInteger(deduct) || !Number.isSafeInteger(due) || deduct < 0 || due < 0) return
  return { lineId: returnLineId, expectedAmount: amount, quantity, deduct, due }
})

function chooseLine(line: MealOrderLine) {
  const task = sheet.value
  if (busy.value || task?.kind !== 'detail' || !canReturn(task.orders[0]) || !line.returnLineId) return
  task.returning = { line, quantity: '1', requestId: crypto.randomUUID() }
}

async function staffToken() {
  if (__WEACT_BACKEND__ === 'api') {
    await api.branchMeals.staffIdentity(profile.username, profile.storeId, profile.brand)
    return ''
  }
  const token = sessionStorage.getItem('weact:subbranch:token')
  const actor = await api.me()
  if (
    !token ||
    token !== sessionStorage.getItem('weact:subbranch:token') ||
    actor.scope !== 'subbranch' ||
    actor.username !== profile.username ||
    actor.storeId !== profile.storeId
  )
    throw new Error('登录账号已变化，请重新进入。')
  return token
}

function openMenu(order: BranchMeal) {
  if (busy.value || sheet.value || !canOrder(order)) return
  failure.value = notice.value = ''
  busy.value = true
  ordering.value = order
}

async function closeMenu(roundNo?: number) {
  const order = ordering.value
  ordering.value = undefined
  if (roundNo && order) {
    // 新的餐单编号不会命中原单查询。返回第一页，让店员直接看到本轮点单。
    filter.value = 'all'
    query.value = ''
    notice.value =
      order.is_payed === 1 ? '已为原单顾客另开新单。' : '已代顾客追加第 ' + roundNo + ' 轮。'
    await readList(1, '')
  }
  busy.value = false
}

async function confirmReturn(task: Sheet) {
  const draft = task.returning
  const preview = returnPreview.value
  if (!draft || !preview) throw new Error('请核对可退数量。')
  const { lineId, expectedAmount, quantity } = preview
  const token = await staffToken()
  const body = {
    orderId: task.orders[0].order_id,
    lineId,
    expectedAmount,
    expectedTotalFen: preview.due + preview.deduct,
    quantity,
    requestId: draft.requestId,
  }
  if (__WEACT_BACKEND__ === 'api') {
    const receipt = await api.branchMeals.returnLine(body)
    if (receipt.amountFen !== preview.deduct) throw new Error('退菜金额与预览不符，请核对原单。')
  } else {
    await (await import('@weact/mocks')).returnMealLine({ ...body, token })
  }
  const { cate_name, cate_id, unit_name } = draft.line
  notice.value = `${seat(task.orders[0])} · 已退 ${quantity} ${unit_name || '份'}${cate_name || cate_id}，本单减收 ${money(preview.deduct)}。`
}

let tick: number | undefined
let generation = 0
let polling = false
// 原模板每 10 秒检查新单。只更新本店总数，不覆盖店员正在核对的列表和勾选项。
async function checkPending() {
  if (document.hidden || polling || busy.value || sheet.value) return
  const current = generation
  polling = true
  try {
    const result = await api.branchMeals.newCount()
    if (current !== generation) return
    if (pending.value !== result.newordernumber) countChanged.value = true
    pending.value = result.newordernumber
  } catch {
    if (current === generation) pending.value = undefined
  } finally {
    polling = false
  }
}

async function readList(
  next = page.value,
  search = applied.value,
  limit = size.value,
  background?: () => boolean,
) {
  if (!background) {
    generation++
    selection.value = []
    applied.value = search
    size.value = limit
  }
  const stamp = generation
  const current = () => stamp === generation && (!background || background())
  try {
    const [list, count] = await Promise.all([
      readMealPage(
        api.branchMeals.list,
        { page: next, size: limit, number: search, filter: filter.value },
        current,
      ),
      api.branchMeals.newCount().catch(() => undefined),
    ])
    if (!current() || !list) return
    let info = new Map<string, MealFacts>()
    if (__WEACT_BACKEND__ !== 'api' && list.rows.length) {
      const { readMealFacts } = await import('@weact/mocks')
      info = await readMealFacts(
        await staffToken(),
        list.rows.map((r) => r.order_id),
      )
    }
    if (!current()) return
    if (!demo) {
      for (const row of list.rows) {
        info.set(row.order_id, {
          nickname: row.nickname ?? undefined,
          paid: row.pay_indeed ?? undefined,
        })
      }
    }
    facts.value = info
    page.value = list.page
    total.value = list.total
    pending.value = count?.newordernumber
    countChanged.value = false
    rows.value = list.rows
  } catch (error) {
    if (!current()) return
    if (background) {
      countChanged.value = true
      return
    }
    facts.value.clear()
    rows.value = []
    total.value = 0
    pending.value = undefined
    failure.value += '读取餐单失败，请刷新餐单。' + errorText(error)
  }
}
async function reload(next = page.value, search = applied.value, limit = size.value) {
  if (busy.value || sheet.value) return
  busy.value = true
  failure.value = notice.value = ''
  await readList(next, search, limit)
  busy.value = false
}
function search(reset = false) {
  if (reset) {
    query.value = ''
    filter.value = 'all'
  }
  if (!reset && !query.value.trim()) {
    failure.value = '请输入订单编号。'
    return
  }
  void reload(1, query.value.trim())
}
// 顾客下单、追加或选付款方式时及时反映。保留勾选、收款核对和正在编辑的备注。
useDiningRefresh(
  () => !busy.value && !sheet.value && !selection.value.length,
  (current) => readList(page.value, applied.value, size.value, current),
  false,
)
onMounted(() => {
  void reload()
  tick = window.setInterval(checkPending, 10000)
})
onBeforeUnmount(() => {
  generation++
  window.clearInterval(tick)
})

// 合结范围由后端按本次用餐确定。每张原单可能分散在不同页面，不能只核对当前列表。
async function inspect(anchor: BranchMeal, bill?: BranchBill) {
  const ids = bill?.orderIds ?? [anchor.order_id]
  if (bill && (bill.sessionId !== anchor.session_id || bill.payMethod !== anchor.pay_method))
    throw new Error('用餐记录或付款方式已变动，请刷新餐单。')
  const details: BranchMealDetail[] = []
  let sum = 0
  for (let i = 0; i < ids.length; i += 4) {
    const batch = await Promise.all(ids.slice(i, i + 4).map((id) => api.branchMeals.detail(id)))
    for (const item of batch) {
      const r = item.order
      if (
        r.receive_status !== 1 ||
        r.is_payed !== 0 ||
        r.pay_method !== anchor.pay_method ||
        !item.rows.length ||
        r.total_price == null ||
        r.total_price <= 0 ||
        (r.order_id === anchor.order_id && r.total_price !== anchor.total_price)
      )
        throw new Error('餐单有变动或明细不完整，请重新核对。')
      const cents = Math.round(r.total_price * 100)
      if (!Number.isSafeInteger(cents) || cents / 100 !== r.total_price)
        throw new Error('餐单金额精度异常，请核对原餐单。')
      sum += cents
      details.push(item)
    }
  }
  // 只校验原单合计。展示和确认始终使用预览响应中的金额、付款方式和指纹。
  if (bill && sum !== bill.amountFen) throw new Error('原单合计与预览不符，请重新核对。')
  return details
}

async function open(kind: Operation, orders: BranchMeal[]) {
  if (busy.value || sheet.value || !orders.length) return
  const anchor = orders[0]
  if ((kind === 'collect' || kind === 'combine') && !payable(anchor)) return
  busy.value = true
  failure.value = notice.value = formError.value = ''
  try {
    const dialog: Sheet = { kind, orders, details: [] }
    if (kind === 'remark') note.value = anchor.remark ?? ''
    if (kind === 'detail') {
      const detail = await api.branchMeals.detail(anchor.order_id)
      dialog.orders = [{ ...anchor, ...detail.order }]
      dialog.details.push(detail)
    }
    if (kind === 'combine') dialog.bill = await api.branchMeals.preview(anchor.order_id)
    if (kind === 'collect' || kind === 'combine') dialog.details = await inspect(anchor, dialog.bill)
    sheet.value = dialog
  } catch (error) {
    failure.value = errorText(error)
    await readList()
  } finally {
    busy.value = false
  }
}

function close() {
  if (!busy.value) sheet.value = undefined
}

async function settle(anchor: BranchMeal, bill: BranchBill) {
  // 网络超时后相同预览重试沿用原键。同店不同操作员或不同入口单不能复用。
  const key = [
    'weact',
    'cateBill',
    profile.storeId,
    profile.username,
    anchor.order_id,
    bill.fingerprint,
  ].join(':')
  const request = sessionStorage.getItem(key) || crypto.randomUUID()
  sessionStorage.setItem(key, request)
  const response = await api.branchMeals.confirm(anchor.order_id, bill, request)
  receipt.value = response
  sessionStorage.removeItem(key)
}

async function submit() {
  const task = sheet.value
  if (busy.value || !task || (task.kind === 'detail' && !task.returning)) return
  const { kind, orders, bill } = task
  const anchor = orders[0]
  if (kind === 'remark' && (!note.value.trim() || note.value.length > 255)) {
    formError.value = '请填写 1 至 255 字的备注。'
    return
  }
  busy.value = true
  formError.value = ''
  const cash = kind === 'collect' || kind === 'combine'
  try {
    if (kind === 'detail') {
      await confirmReturn(task)
    } else if (cash) {
      if (!payable(anchor) || (anchor.pay_method !== 1 && anchor.pay_method !== 3))
        throw new Error('当前餐单不可收款。')
      if (kind === 'combine') {
        if (!bill) throw new Error('请重新预览。')
        await settle(anchor, bill)
        notice.value =
          (demo ? '已完成模拟合结，共 ' : '已完成合结，共 ') + bill.orderIds.length + ' 张餐单。'
      } else {
        // 单收接口不接受合结指纹。避免在核对期间另一店员退菜后仍按原金额确认。
        await inspect(anchor)
        await api.branchMeals.collect(anchor.order_id, anchor.pay_method)
        notice.value =
          (demo ? '已模拟收款，仅结清餐单 ' : '已登记收款，仅结清餐单 ') + number(anchor) + '。'
      }
    } else {
      if (!canWork.value) throw new Error('当前账号没有操作权限。')
      if (kind === 'remark') {
        await api.branchMeals.remark(anchor.order_id, note.value.trim())
        notice.value = '已保存整单备注。'
      } else {
        // 原分店模板限制一次勾选五笔，比服务端的批量上限更小。
        if (orders.length > 5 || !orders.every(kind === 'receive' ? waiting : preparing))
          throw new Error('请勾选 1 至 5 张处于同一阶段的餐单。')
        const ids = orders.map((r) => r.order_id)
        if (kind === 'receive') await api.branchMeals.receive(ids)
        else await api.branchMeals.serve(ids)
        notice.value = orders.length + (kind === 'receive' ? ' 张餐单已接单。' : ' 张餐单已上齐。')
      }
    }
    sheet.value = undefined
  } catch (error) {
    if (kind === 'remark') {
      formError.value = errorText(error)
      return
    }
    sheet.value = undefined
    failure.value = errorText(error) + (cash ? ' 请先核对收款状态，切勿重复收款。' : '')
  } finally {
    if (!sheet.value) await readList()
    busy.value = false
  }
}
</script>

<template>
  <div class="meal-desk" :aria-busy="busy">
    <header class="page-head">
      <div>
        <h1>门店接单</h1>
        <p>{{ profile.brand }} · {{ profile.storeName }}{{ demo ? ' · 模拟收款' : '' }}</p>
      </div>
      <div class="line">
        <span class="counter" aria-live="polite">
          <Bell :size="16" />全店待接 <b>{{ pending ?? '—' }}</b>
        </span>
        <el-button type="primary" :disabled="busy" @click="reload()">
          <RefreshCw :size="15" />刷新餐单
        </el-button>
      </div>
    </header>

    <p v-if="failure" class="alert" role="alert">{{ failure }}</p>
    <p v-if="notice" class="feedback" role="status">{{ notice }}</p>
    <aside v-if="receipt" class="feedback receipt">
      <div>
        <strong
          >{{ demo ? '最近模拟合结' : '最近合结' }} · {{ method(receipt.payMethod) }}
          {{ money(receipt.amountFen) }}</strong
        >
        <p>合结单号　{{ receipt.billId }}</p>
        <p>收款记录　{{ receipt.collectionId }}</p>
      </div>
      <el-button link type="primary" @click="receipt = undefined">收起回执</el-button>
    </aside>
    <p v-if="countChanged" class="feedback">餐单信息可能已变化，请刷新餐单后核对。</p>

    <section class="panel controls" aria-label="餐单查询">
      <form class="line" @submit.prevent="search()">
        <el-input
          v-model="query"
          :disabled="busy"
          :prefix-icon="Search"
          aria-label="订单编号"
          placeholder="输入订单编号"
          clearable
          @clear="reload(1, '')"
        />
        <el-button :disabled="busy" native-type="submit" type="primary" plain>查询</el-button>
        <el-button :disabled="busy" @click="search(true)">重置</el-button>
      </form>
      <div class="line">
        <label
          >接单状态
          <select
            v-model="filter"
            aria-label="接单状态"
            :disabled="busy"
            @change="reload(1, query.trim())"
          >
            <option value="all">全部餐单</option>
            <option value="0">新提交 · 待接单</option>
            <option value="1">已接收 · 已接单</option>
            <option value="returned">已全退</option>
          </select>
        </label>
        <span v-if="canWork" class="minor">已选 {{ selection.length }} / 5</span>
        <template v-if="canWork">
          <el-button
            :disabled="busy || !checked.length || !checked.every(waiting)"
            @click="open('receive', checked)"
            >批量接单</el-button
          >
          <el-button
            :disabled="busy || !checked.length || !checked.every(preparing)"
            @click="open('serve', checked)"
            >批量上齐</el-button
          >
        </template>
      </div>
      <p v-if="checked.length && !checked.every(waiting) && !checked.every(preparing)" class="minor">
        批量操作请选择同一阶段的餐单。
      </p>
    </section>

    <p v-if="busy && !sheet && !ordering && filter !== 'all'" class="minor" role="status">
      正在核对全部匹配餐单…
    </p>
    <el-skeleton v-if="busy && !rows.length" :rows="4" animated />
    <section v-else-if="!rows.length && !failure" class="panel blank">
      <Coffee :size="32" />
      <h2>
        {{ filter !== 'all' ? '没有符合条件的餐单' : applied ? '未找到这个订单编号' : '等待顾客点餐' }}
      </h2>
      <p>
        {{
          filter !== 'all' || applied
            ? '请调整筛选条件或重置查询。'
            : '顾客下单后，这里会自动显示待接餐单。'
        }}
      </p>
    </section>
    <section v-else class="tickets" aria-label="本店餐单">
      <article
        v-for="r in rows"
        :key="r.order_id"
        class="panel meal-ticket"
        :class="{
          waiting: waiting(r),
          selected: selection.includes(r.order_id),
          returned: r.fullyReturned,
        }"
      >
        <header class="spread">
          <div class="line">
            <input
              v-if="canWork && (waiting(r) || preparing(r))"
              v-model="selection"
              type="checkbox"
              :aria-label="'选择餐单 ' + number(r)"
              :value="r.order_id"
              :disabled="busy || (selection.length >= 5 && !selection.includes(r.order_id))"
            />
            <h2>{{ seat(r) }}</h2>
            <span v-if="r.round_no" class="round" :class="{ appended: r.round_no > 1 }">{{
              round(r)
            }}</span>
            <span v-if="r.staffOrdered" class="round">门店代点</span>
          </div>
          <span v-if="r.fullyReturned" class="phase">已全退</span>
          <span v-else class="phase">
            {{ waiting(r) ? '待接单' : r.receive_status === 1 ? '已接单' : '接单状态待核' }}
            <template v-if="r.is_send === 1"> · 已上齐</template>
            <template v-else-if="preparing(r)"> · 备餐中</template>
          </span>
        </header>
        <div class="spread minor">
          <span>订单号 {{ number(r) }}</span>
          <span>{{ r.order_time == null ? '—' : date.format(r.order_time * 1000) }}</span>
        </div>
        <div class="spread minor meal-facts">
          <span>顾客昵称　{{ facts.get(r.order_id)?.nickname ?? '—' }}</span>
          <span>实收　{{ yuan(facts.get(r.order_id)?.paid ?? null) }}</span>
        </div>
        <p v-if="r.is_outsend === 1 && r.send_address" class="memo">{{ r.send_address }}</p>
        <p v-if="r.remark" class="memo">整单备注　{{ r.remark }}</p>
        <div class="spread price-row">
          <span
            >总价 <strong>{{ yuan(r.total_price) }}</strong></span
          >
          <span v-if="r.fullyReturned">无需收款</span>
          <span v-else>
            {{ method(r.pay_method) }} ·
            {{ r.is_payed === 1 ? '已支付' : r.is_payed === 0 ? '未支付' : '支付状态待核' }}
          </span>
        </div>
        <footer class="spread">
          <div class="line">
            <el-button link type="primary" :disabled="busy" @click="open('detail', [r])"
              >查看明细</el-button
            >
            <el-button
              v-if="canWork && !r.fullyReturned"
              link
              :disabled="busy"
              @click="open('remark', [r])"
              >备注</el-button
            >
            <el-button
              v-if="canReturn(r)"
              link
              type="danger"
              :disabled="busy"
              @click="open('detail', [r])"
              >退菜</el-button
            >
          </div>
          <div class="line">
            <el-button v-if="canOrder(r)" type="primary" plain :disabled="busy" @click="openMenu(r)">
              {{ r.is_payed ? '另开新单' : '加菜' }}
            </el-button>
            <el-button
              v-if="canWork && waiting(r)"
              type="primary"
              :disabled="busy"
              @click="open('receive', [r])"
              >接单</el-button
            >
            <el-button
              v-if="canWork && preparing(r)"
              type="primary"
              :disabled="busy"
              @click="open('serve', [r])"
              >整单上齐</el-button
            >
          </div>
        </footer>
        <div v-if="payable(r)" class="line pay-actions">
          <el-button :disabled="busy" @click="open('collect', [r])">单笔收款</el-button>
          <el-button
            v-if="r.session_id"
            type="primary"
            plain
            :disabled="busy"
            @click="open('combine', [r])"
            >预览合结</el-button
          >
        </div>
        <p
          v-else-if="
            canCollect &&
            !r.fullyReturned &&
            r.is_outsend === 0 &&
            r.receive_status === 1 &&
            r.is_payed === 0 &&
            !r.pay_method
          "
          class="minor"
        >
          顾客在订单详情选择现金或刷卡后，可在此{{ demo ? '模拟收款' : '登记已收款项' }}。
        </p>
      </article>
    </section>

    <div v-if="total" class="spread paging">
      <label
        >共 {{ total }} 张
        <select
          :value="size"
          aria-label="每页餐单数"
          :disabled="busy"
          @change="reload(1, applied, Number(($event.target as HTMLSelectElement).value))"
        >
          <option v-if="demo" value="2">每页 2 张</option>
          <option v-for="n in [5, 10, 20]" :key="n" :value="n">每页 {{ n }} 张</option>
        </select>
      </label>
      <div class="line">
        <el-button :disabled="busy || page <= 1" @click="reload(page - 1)">上一页</el-button>
        <span>{{ page }} / {{ pages }}</span>
        <el-button :disabled="busy || page >= pages" @click="reload(page + 1)">下一页</el-button>
      </div>
    </div>

    <StaffMeal
      v-if="ordering"
      :api="api.branchMeals"
      :order="ordering"
      :token="staffToken"
      @close="closeMenu"
    />
    <el-dialog
      :model-value="!!sheet"
      :title="sheet?.returning ? '核对退菜' : sheet ? labels[sheet.kind][0] : ''"
      width="min(540px,94vw)"
      align-center
      :show-close="!busy"
      :close-on-click-modal="false"
      :close-on-press-escape="!busy"
      @close="close"
    >
      <div v-if="sheet" class="sheet">
        <p v-if="sheet.kind === 'serve'">请确认以下餐单中的所有菜品都已上齐。</p>
        <p v-if="sheet.kind === 'receive'">请核对桌号和轮次，本次仅接收下列餐单。</p>
        <div v-if="sheet.bill" class="summary">
          <strong
            >{{ sheet.bill.orderIds.length }} 张待收餐单 · {{ method(sheet.bill.payMethod) }}
            {{ money(sheet.bill.amountFen) }}</strong
          >
          <p>用餐编号　{{ sheet.bill.sessionId }}</p>
        </div>
        <template v-else>
          <div v-for="row in sheet.orders" :key="row.order_id" class="spread summary">
            <span>{{ [seat(row), round(row), number(row)].filter(Boolean).join(' · ') }}</span>
            <strong>{{ yuan(row.total_price) }}</strong>
          </div>
        </template>
        <el-input
          v-if="sheet.kind === 'remark'"
          v-model="note"
          aria-label="备注内容"
          type="textarea"
          :rows="4"
          :maxlength="255"
          show-word-limit
          placeholder="请输入整单备注"
          :disabled="busy"
        />
        <section v-if="sheet.returning" class="return-form">
          <div>
            <b>{{ sheet.returning.line.cate_name || sheet.returning.line.cate_id }}</b>
            <p v-if="sheet.returning.line.special_mark" class="mark">
              制作要求　{{ sheet.returning.line.special_mark }}
            </p>
            <p class="minor">
              单价 {{ yuan(sheet.returning.line.price) }} · 可退 {{ sheet.returning.line.amount }}
              {{ sheet.returning.line.unit_name || '份' }}
            </p>
          </div>
          <div class="spread">
            <span>退菜数量</span>
            <div class="line">
              <el-button
                aria-label="退菜减一份"
                :disabled="busy || !returnPreview || returnPreview.quantity <= 1"
                @click="sheet.returning.quantity = String(Number(sheet.returning.quantity) - 1)"
                >−</el-button
              >
              <input
                v-model="sheet.returning.quantity"
                aria-label="退菜数量"
                inputmode="numeric"
                :disabled="busy"
                :aria-invalid="!returnPreview"
              />
              <el-button
                aria-label="退菜加一份"
                :disabled="
                  busy || !returnPreview || returnPreview.quantity >= returnPreview.expectedAmount
                "
                @click="sheet.returning.quantity = String(Number(sheet.returning.quantity) + 1)"
                >+</el-button
              >
            </div>
          </div>
          <div v-if="returnPreview" class="memo" aria-live="polite">
            <div class="spread">
              <span>本次减收</span><b>−{{ money(returnPreview.deduct) }}</b>
            </div>
            <div class="spread">
              <span>退菜后本单应收</span><b>{{ money(returnPreview.due) }}</b>
            </div>
          </div>
          <p v-else role="alert" class="alert">
            请输入 1 至 {{ sheet.returning.line.amount }} 之间的整数。
          </p>
          <p class="minor">仅调整这张未结账餐单的应收金额，不发生实际退款。</p>
        </section>
        <template v-else>
          <section v-for="d in sheet.details" :key="d.order.order_id" class="dish-list">
            <div v-if="sheet.bill" class="spread">
              <span>{{ billLabel(d.order.order_id, sheet.bill.sessionId) }}</span>
              <strong>{{ yuan(d.order.total_price) }}</strong>
            </div>
            <p v-else-if="d.order.fullyReturned" class="minor">已全退，无需收款。</p>
            <p v-else-if="sheet.kind === 'detail' && canReturn(sheet.orders[0])" class="minor">
              {{
                d.rows.some((line) => line.returnLineId)
                  ? '需要退菜时，请按菜品和制作要求选择对应明细。'
                  : '暂无可退菜品，请核对付款状态。'
              }}
            </p>
            <div v-for="(dish, i) in d.rows" :key="dish.returnLineId || i" class="spread dish">
              <div>
                <b>{{ dish.cate_name || dish.cate_id }}</b>
                <p class="minor">
                  {{ yuan(dish.price) }} / {{ dish.unit_name || '份' }} × {{ dish.amount ?? '—' }}
                </p>
                <p v-if="dish.special_mark" class="mark">制作要求　{{ dish.special_mark }}</p>
                <p v-if="dish.returnedAmount" class="mark">
                  已退 {{ dish.returnedAmount }} {{ dish.unit_name || '份' }}
                </p>
              </div>
              <strong>{{ yuan(dish.amount == null ? null : dish.price * dish.amount) }}</strong>
              <el-button
                v-if="sheet.kind === 'detail' && canReturn(sheet.orders[0]) && dish.returnLineId"
                type="danger"
                plain
                :disabled="busy"
                @click="chooseLine(dish)"
                >退菜</el-button
              >
            </div>
            <p v-if="!d.rows.length">没有菜品明细。</p>
          </section>
        </template>
        <p v-if="sheet.kind === 'collect'" class="memo">
          {{ demo ? '仅结清此单，按' : '请先核对已到账金额。仅登记此单的'
          }}{{ method(sheet.orders[0].pay_method) }}{{ demo ? '模拟收取' : '收款' }}
          {{ yuan(sheet.orders[0].total_price) }}。
        </p>
        <p v-if="sheet.bill" class="memo">
          {{
            demo
              ? '请逐单核对。确认后将模拟一次收款，结清上列餐单。'
              : '请逐单核对实际到账金额。确认后将登记收款并结清上列餐单。'
          }}
        </p>
        <p v-if="formError" role="alert" class="alert">{{ formError }}</p>
      </div>
      <template #footer>
        <template v-if="sheet?.returning">
          <el-button :disabled="busy" @click="sheet.returning = undefined">返回明细</el-button>
          <el-button type="danger" :disabled="!returnPreview" :loading="busy" @click="submit"
            >确认退菜</el-button
          >
        </template>
        <template v-else>
          <el-button :disabled="busy" @click="close">{{
            sheet?.kind === 'detail' ? '返回' : '取消'
          }}</el-button>
          <el-button
            v-if="sheet && sheet.kind !== 'detail'"
            type="primary"
            :loading="busy"
            @click="submit"
          >
            {{ labels[sheet.kind][1] }}
          </el-button>
        </template>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped src="./branchMeals.css"></style>
