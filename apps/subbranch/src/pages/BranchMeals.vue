<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useDiningRefresh } from '@weact/ui/useDiningRefresh'
import { Bell, Coffee, RefreshCw, Search } from '@lucide/vue'
import type {
  BranchBill,
  BranchMeal,
  BranchMealDetail,
  BranchReceipt,
  MerchantApi,
  Profile,
} from '@weact/api'
import { errorText } from './inventory'

const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const demo = __WEACT_BACKEND__ !== 'api'
const canWork = computed(() => profile.permissions.includes('cate-order-receive'))
const canCollect = computed(() => demo && profile.permissions.includes('cate-order-collect'))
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
const filter = ref('all')
const selection = ref<string[]>([])
const visible = computed(() =>
  rows.value.filter((r) => filter.value === 'all' || r.receive_status === Number(filter.value)),
)
const checked = computed(() => visible.value.filter((r) => selection.value.includes(r.order_id)))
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
// 预览的 orderIds 定义收款范围。仅用同一用餐记录的展示编号和轮次帮助店员辨认。
function billLabel(id: string, sessionId: string) {
  const row = rows.value.find((r) => r.order_id === id && r.session_id === sessionId)
  if (!row) return '主单 ' + id
  return [seat(row), row.round_no ? '第 ' + row.round_no + ' 轮' : '', number(row)]
    .filter(Boolean)
    .join(' · ')
}
const waiting = (r: BranchMeal) => r.receive_status === 0
const preparing = (r: BranchMeal) => r.receive_status === 1 && r.is_send === 0
const payable = (r: BranchMeal) =>
  canCollect.value &&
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
}
const labels = {
  receive: ['接收餐单', '确认接单'],
  serve: ['整单上齐', '确认上齐'],
  remark: ['整单备注', '保存备注'],
  detail: ['餐单明细', ''],
  collect: ['单笔收款', '确认模拟收款'],
  combine: ['核对本次用餐', '确认模拟合结'],
}
const sheet = ref<Sheet>()
const note = ref('')
const formError = ref('')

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

async function readList(next = page.value, search = applied.value, limit = size.value): Promise<void> {
  generation++
  selection.value = []
  try {
    const [list, count] = await Promise.all([
      api.branchMeals.list(next, limit, search),
      api.branchMeals.newCount().catch(() => undefined),
    ])
    const last = Math.max(1, Math.ceil(list.total / limit))
    if (next > last) return await readList(last, search, limit)
    page.value = next
    size.value = limit
    total.value = list.total
    applied.value = search
    pending.value = count?.newordernumber
    countChanged.value = false
    rows.value = list.rows
  } catch (error) {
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
  if (reset) query.value = ''
  if (!reset && !query.value.trim()) {
    failure.value = '请输入订单编号。'
    return
  }
  filter.value = 'all'
  void reload(1, query.value.trim())
}
// 顾客下单、追加或选付款方式时及时反映。保留勾选、收款核对和正在编辑的备注。
useDiningRefresh(
  () => demo && !busy.value && !sheet.value && !selection.value.length,
  async (current) => {
    const stamp = generation
    const [list, count] = await Promise.all([
      api.branchMeals.list(page.value, size.value, applied.value),
      api.branchMeals.newCount(),
    ])
    if (!current() || stamp !== generation) return
    if (page.value > 1 && !list.rows.length) {
      await reload(1)
      return
    }
    rows.value = list.rows
    total.value = list.total
    pending.value = count.newordernumber
    countChanged.value = false
  },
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
    if (kind === 'detail') dialog.details.push(await api.branchMeals.detail(anchor.order_id))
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
  if (busy.value || !task || task.kind === 'detail') return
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
    if (cash) {
      if (!payable(anchor) || (anchor.pay_method !== 1 && anchor.pay_method !== 3))
        throw new Error('当前餐单不可收款。')
      if (kind === 'combine') {
        if (!bill) throw new Error('请重新预览。')
        await settle(anchor, bill)
        notice.value = '已完成模拟合结，共 ' + bill.orderIds.length + ' 张餐单。'
      } else {
        await api.branchMeals.collect(anchor.order_id, anchor.pay_method)
        notice.value = '已模拟收款，仅结清餐单 ' + number(anchor) + '。'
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
        <strong>最近模拟合结 · {{ method(receipt.payMethod) }} {{ money(receipt.amountFen) }}</strong>
        <p>合结单号　{{ receipt.billId }}</p>
        <p>收款记录　{{ receipt.collectionId }}</p>
      </div>
      <el-button link type="primary" @click="receipt = undefined">收起回执</el-button>
    </aside>
    <p v-if="countChanged" class="feedback">待接餐单数量有变化，请刷新餐单。</p>

    <section class="panel controls" aria-label="餐单查询">
      <form class="line" @submit.prevent="search()">
        <el-input
          v-model="query"
          :disabled="busy"
          :prefix-icon="Search"
          aria-label="订单编号"
          placeholder="输入订单编号"
          clearable
        />
        <el-button :disabled="busy" native-type="submit" type="primary" plain>查询</el-button>
        <el-button :disabled="busy" @click="search(true)">重置</el-button>
      </form>
      <div class="line">
        <label
          >本页筛选
          <select v-model="filter" :disabled="busy" @change="selection = []">
            <option value="all">全部餐单</option>
            <option value="0">待接单</option>
            <option value="1">已接单</option>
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

    <el-skeleton v-if="busy && !rows.length" :rows="4" animated />
    <section v-else-if="!visible.length && !failure" class="panel blank">
      <Coffee :size="32" />
      <h2>
        {{ rows.length ? '本页没有符合条件的餐单' : applied ? '未找到这个订单编号' : '等待顾客点餐' }}
      </h2>
      <p>
        {{
          rows.length || applied ? '请调整筛选条件或重置查询。' : '顾客下单后，这里会自动显示待接餐单。'
        }}
      </p>
    </section>
    <section v-else class="tickets" aria-label="本店餐单">
      <article
        v-for="r in visible"
        :key="r.order_id"
        class="panel meal-ticket"
        :class="{ waiting: waiting(r), selected: selection.includes(r.order_id) }"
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
            <span v-if="r.round_no" class="round">第 {{ r.round_no }} 轮</span>
          </div>
          <span class="phase">
            {{ waiting(r) ? '待接单' : r.receive_status === 1 ? '已接单' : '接单状态待核' }}
            <template v-if="r.is_send === 1"> · 已上齐</template>
            <template v-else-if="preparing(r)"> · 备餐中</template>
          </span>
        </header>
        <div class="spread minor">
          <span>订单号 {{ number(r) }}</span>
          <span>{{ r.order_time == null ? '—' : date.format(r.order_time * 1000) }}</span>
        </div>
        <p v-if="r.is_outsend === 1 && r.send_address" class="memo">{{ r.send_address }}</p>
        <p v-if="r.remark" class="memo">整单备注　{{ r.remark }}</p>
        <div class="spread price-row">
          <strong>{{ yuan(r.total_price) }}</strong>
          <span>
            {{ method(r.pay_method) }} ·
            {{ r.is_payed === 1 ? '已支付' : r.is_payed === 0 ? '未支付' : '支付状态待核' }}
          </span>
        </div>
        <footer class="spread">
          <div class="line">
            <el-button link type="primary" :disabled="busy" @click="open('detail', [r])"
              >查看明细</el-button
            >
            <el-button v-if="canWork" link :disabled="busy" @click="open('remark', [r])">备注</el-button>
          </div>
          <div class="line">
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
            r.is_outsend === 0 &&
            r.receive_status === 1 &&
            r.is_payed === 0 &&
            !r.pay_method
          "
          class="minor"
        >
          顾客在订单详情选择现金或刷卡后，可在此模拟收款。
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
          <option v-for="n in [5, 10, 20]" :key="n" :value="n">每页 {{ n }} 张</option>
        </select>
      </label>
      <div class="line">
        <el-button :disabled="busy || page <= 1" @click="reload(page - 1)">上一页</el-button>
        <span>{{ page }} / {{ pages }}</span>
        <el-button :disabled="busy || page >= pages" @click="reload(page + 1)">下一页</el-button>
      </div>
    </div>

    <el-dialog
      :model-value="!!sheet"
      :title="sheet ? labels[sheet.kind][0] : ''"
      width="min(540px,94vw)"
      align-center
      :show-close="!busy"
      :close-on-click-modal="false"
      :close-on-press-escape="!busy"
      @close="close"
    >
      <div v-if="sheet" class="sheet">
        <p v-if="sheet.kind === 'serve'">请确认以下餐单中的所有菜品都已上齐。</p>
        <p v-if="sheet.kind === 'receive'">接单后，堂食顾客可以在原桌继续加餐。</p>
        <div v-if="sheet.bill" class="summary">
          <strong
            >{{ sheet.bill.orderIds.length }} 张待收餐单 · {{ method(sheet.bill.payMethod) }}
            {{ money(sheet.bill.amountFen) }}</strong
          >
          <p>用餐编号　{{ sheet.bill.sessionId }}</p>
        </div>
        <template v-else>
          <div v-for="row in sheet.orders" :key="row.order_id" class="spread summary">
            <span>{{ seat(row) }} · {{ number(row) }}</span>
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
        <section v-for="d in sheet.details" :key="d.order.order_id" class="dish-list">
          <div v-if="sheet.bill" class="spread">
            <span>{{ billLabel(d.order.order_id, sheet.bill.sessionId) }}</span>
            <strong>{{ yuan(d.order.total_price) }}</strong>
          </div>
          <div v-for="(dish, i) in d.rows" :key="i" class="spread dish">
            <div>
              <b>{{ dish.cate_name || dish.cate_id }}</b>
              <p class="minor">
                {{ yuan(dish.price) }} / {{ dish.unit_name || '份' }} × {{ dish.amount ?? '—' }}
              </p>
              <p v-if="dish.special_mark" class="mark">制作要求　{{ dish.special_mark }}</p>
            </div>
            <strong>{{ yuan(dish.amount == null ? null : dish.price * dish.amount) }}</strong>
          </div>
          <p v-if="!d.rows.length">没有菜品明细。</p>
        </section>
        <p v-if="sheet.kind === 'collect'" class="memo">
          仅结清此单，按{{ method(sheet.orders[0].pay_method) }}模拟收取
          {{ yuan(sheet.orders[0].total_price) }}。
        </p>
        <p v-if="sheet.bill" class="memo">请逐单核对。确认后将模拟一次收款，结清上列餐单。</p>
        <p v-if="formError" role="alert" class="alert">{{ formError }}</p>
      </div>
      <template #footer>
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
    </el-dialog>
  </div>
</template>

<style scoped src="./branchMeals.css"></style>
