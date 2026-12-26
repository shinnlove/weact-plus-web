<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import {
  branchAfterSales,
  merchantAfterSales,
  type RefundBalance,
  type RefundRow,
} from '../../api/src/liveRefunds'

const props = defineProps<{
  role: 'MERCHANT' | 'BRANCH'
  baseUrl?: string
  orderId?: string
  branchId?: string
  tenantId?: string
}>()
const labels = ['全部', '待处理', '已全退', '已驳回', '已退差价']
const orderStages = ['待支付', '待交付', '已交付', '已收货', '已评价']
const wire = () => ({ baseURL: props.baseUrl || '', token: () => '' })
const rows = ref<RefundRow[]>([])
const page = ref(1)
const outcome = ref(1)
const more = ref(false)
const busy = ref(false)
const error = ref('')
const message = ref('')
const current = ref<RefundRow>()
const review = ref<RefundBalance>()
const amount = ref('')
const reason = ref('')
const received = ref(false)
const money = (n: number) => '¥' + Number(n).toFixed(2)

const selected = ref(props.orderId || '')
function showAll() {
  selected.value = ''
  void load()
}
function applyOutcome(index: number) {
  selected.value = ''
  outcome.value = index
  void load()
}
async function load(requested = 1) {
  if (busy.value) return
  busy.value = true
  current.value = undefined
  review.value = undefined
  error.value = ''
  rows.value = []
  more.value = false
  try {
    if (selected.value) {
      // 从订单列表点进来时，按当前身份读取该单。不能用前端缓存的审核单号。
      const id = selected.value
      let match: RefundRow | undefined
      if (props.role === 'BRANCH') {
        match = await branchAfterSales(wire(), props.branchId).detail(id)
      } else {
        const api = merchantAfterSales(wire(), props.tenantId)
        for (const state of [1, 2, 3, 4]) {
          const result = await api.list(state, 1, id)
          match = result.rows.find((item) => item.order_id === id)
          if (match) break
        }
      }
      if (!match || !match.refund_status) throw new Error('未找到当前订单的售后记录')
      rows.value = [match]
      outcome.value = match.refund_status
      if (props.role === 'BRANCH') current.value = match
      else await inspect(match)
    } else if (props.role === 'MERCHANT') {
      const result = await merchantAfterSales(wire(), props.tenantId).list(outcome.value, requested)
      if (!Array.isArray(result.rows)) throw new Error('未取得退款记录')
      rows.value = result.rows
      more.value = requested * 20 < result.total
    } else {
      const result = await branchAfterSales(wire(), props.branchId).list(requested)
      rows.value = result.rows
      more.value = result.more
    }
    page.value = requested
  } catch (e) {
    error.value = e instanceof Error ? e.message : '暂时无法读取售后记录'
  } finally {
    busy.value = false
  }
}
watch(
  () => [props.role, props.baseUrl, props.orderId, props.branchId, props.tenantId],
  () => {
    selected.value = props.orderId || ''
    void load()
  },
)
onMounted(() => load())
async function inspect(row: RefundRow) {
  busy.value = true
  error.value = message.value = ''
  current.value = undefined
  review.value = undefined
  received.value = false
  reason.value = ''
  try {
    if (props.role === 'BRANCH') {
      current.value = await branchAfterSales(wire(), props.branchId).detail(row.order_id)
      return
    }
    if (row.status_flag === 1 && row.refund_status === 1) {
      review.value = await merchantAfterSales(wire(), props.tenantId).review(row.order_id)
      amount.value = review.value.remaining.toFixed(2)
    }
    current.value = row
  } catch (e) {
    error.value = e instanceof Error ? e.message : '未取得当前进度，请重试'
  } finally {
    busy.value = false
  }
}
async function submit(action: 'approve' | 'reject' | 'finish') {
  const row = current.value
  const balance = review.value
  if (!row || !balance || busy.value || props.role !== 'MERCHANT') return
  const prompt = {
    approve: '确认按原交易申请退款 ' + money(Number(amount.value)) + '？',
    reject: '确认驳回并恢复原订单履约？',
    finish: '已与顾客协商仅退差价？将继续履约，不退库存和权益。',
  }[action]
  if (!window.confirm((row.visual_number || row.order_id) + ' · ' + prompt)) return
  busy.value = true
  error.value = message.value = ''
  try {
    const api = merchantAfterSales(wire(), props.tenantId)
    if (action === 'approve') {
      const result = await api.approve(row.order_id, balance, amount.value, received.value)
      message.value = '退款已提交，等待渠道结果。退款单号 ' + result.out_refund_no
    } else if (action === 'reject') {
      await api.reject(row.order_id, balance.reviewNo, reason.value)
      message.value = '已驳回，订单继续原履约流程。'
    } else {
      await api.finish(row.order_id, balance.reviewNo)
      message.value = '已按退差价处理，库存和权益保持不变。'
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : '返回结果待核对，请刷新'
    return
  } finally {
    busy.value = false
  }
  await load(page.value)
}
</script>

<template>
  <section class="panel aftersales" :aria-busy="busy">
    <div class="page-head">
      <div>
        <h1>{{ role === 'MERCHANT' ? '退款审核' : '本店售后' }}</h1>
        <p>
          {{
            role === 'MERCHANT'
              ? '审批后等待渠道确认。全额退清后回补库存和权益。'
              : '本店售后只读，由云总店审核。'
          }}
        </p>
      </div>
      <button v-if="selected" :disabled="busy" @click="showAll">返回售后列表</button>
      <button :disabled="busy" @click="load(page)">刷新</button>
    </div>
    <div v-if="role === 'MERCHANT'" class="tabs">
      <button
        v-for="n in 4"
        :key="n"
        :aria-pressed="outcome === n"
        :disabled="busy"
        @click="applyOutcome(n)"
      >
        {{ labels[n] }}
      </button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="message" role="status">{{ message }}</p>
    <div v-if="current" class="review">
      <div class="headline">
        <strong
          >{{ current.visual_number || current.order_id }} · {{ labels[current.refund_status] }}</strong
        >
        <button :disabled="busy" @click="current = undefined">关闭</button>
      </div>
      <p>申请原因　{{ current.consult_reason || '未填写' }}</p>
      <p v-if="current.refund_reason">处理说明　{{ current.refund_reason }}</p>
      <p>
        原实付 {{ money(current.pay_indeed) }}　已退
        {{ money(review?.refunded ?? current.refund_fee ?? 0) }}
      </p>
      <template v-if="review && role === 'MERCHANT'">
        <p v-if="review.reminded">顾客已等待满 72 小时并提交催办，请尽快处理。</p>
        <p v-if="review.pending > 0">
          渠道处理中 {{ money(review.pending) }}，刷新后查看进度。请勿重复审批。
        </p>
        <template v-else>
          <p>本轮可退 {{ money(review.remaining) }}。先退部分金额，渠道确认后可继续退款或完成退差价。</p>
          <form @submit.prevent="submit('approve')">
            <label
              >退款金额（元）<input v-model="amount" required inputmode="decimal" maxlength="18"
            /></label>
            <label v-if="review.requiresReceipt && Number(amount) === review.remaining">
              <input v-model="received" type="checkbox" required /> 已收到并验收整单退货
            </label>
            <button class="primary" :disabled="busy || review.remaining <= 0">提交原路退款</button>
          </form>
          <button v-if="review.differenceAllowed" :disabled="busy" @click="submit('finish')">
            完成退差价，恢复履约
          </button>
          <form v-else @submit.prevent="submit('reject')">
            <label>驳回原因<input v-model="reason" maxlength="300" required /></label>
            <button :disabled="busy || !reason.trim()">驳回申请</button>
          </form>
        </template>
      </template>
    </div>
    <div class="results">
      <table>
        <thead>
          <tr>
            <th>订单编号</th>
            <th>履约节点</th>
            <th>实付</th>
            <th>售后进度</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.order_id">
            <td>
              {{ row.visual_number || row.order_id
              }}<small v-if="row.subbranch_name">{{ row.subbranch_name }}</small>
            </td>
            <td>{{ orderStages[row.normal_status] || '待核对' }}</td>
            <td>{{ money(row.pay_indeed) }}</td>
            <td>{{ labels[row.refund_status] || '待核对' }}</td>
            <td>
              <button :disabled="busy" @click="inspect(row)">
                {{ row.refund_status === 1 && role === 'MERCHANT' ? '审核' : '查看' }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="!busy && !error && !rows.length">
      {{ role === 'BRANCH' ? '本页订单没有售后记录。' : '暂无符合条件的售后记录。' }}
    </p>
    <div class="pages">
      <button :disabled="busy || page <= 1" @click="load(page - 1)">上一页</button> 第
      {{ page }} 页<button :disabled="busy || !more" @click="load(page + 1)">下一页</button>
    </div>
  </section>
</template>

<style scoped>
.aftersales {
  padding: 20px;
  color: #22354b;
  background: #fff;
  border: 1px solid #dde5ed;
  border-radius: 12px;
}
h1 {
  margin: 0;
  font-size: 20px;
}
p,
small {
  display: block;
  color: #53687d;
  line-height: 1.6;
  margin: 6px 0;
  overflow-wrap: anywhere;
}
[role='alert'] {
  color: #ae361f;
}
[role='status'] {
  color: #056959;
}
.headline,
.page-head,
.pages,
.tabs,
form {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin: 12px 0;
}
.headline,
.page-head {
  justify-content: space-between;
}
.pages {
  justify-content: flex-end;
}
.review {
  background: #f5f8fb;
  padding: 12px 18px;
  border-radius: 8px;
  margin-top: 12px;
}
button,
input {
  font: inherit;
  padding: 7px 12px;
  border-radius: 6px;
  border: 1px solid #cfd9e5;
  background: #fff;
  color: inherit;
}
button {
  cursor: pointer;
}
input {
  margin-left: 8px;
}
button[aria-pressed='true'],
button.primary {
  background: #116262;
  color: #fff;
  border-color: #116262;
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
.results {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
  font-size: 14px;
  white-space: nowrap;
}
th,
td {
  padding: 12px;
  border-bottom: 1px solid #e2e8f0;
}
th {
  background: #f6f8fa;
}
</style>
