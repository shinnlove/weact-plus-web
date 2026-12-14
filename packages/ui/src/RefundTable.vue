<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { RefreshCw, Search } from '@lucide/vue'
import { ElMessage } from 'element-plus'
import type { MerchantApi, Order, Profile, Refund, RefundReview } from '@weact/api'
import { dateShortcuts, failureText, orderCurrency as money, orderTime } from './OrderList'
import OrderDetail from './OrderDetail.vue'
import RefundReviewDialog from './RefundReviewDialog.vue'

type Row = Order & { refund: Refund }
const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const admin = computed(() => profile.scope === 'admin')
const readable = computed(() =>
  ['order:read', 'refund:read'].every((p) => profile.permissions.includes(p)),
)
const writable = computed(() => admin.value && profile.permissions.includes('refund:review'))
const demo = __WEACT_BACKEND__ !== 'api'
const labels = { all: '全部', pending: '待审核', refunded: '已退款', rejected: '已驳回' }
const tones = { pending: 'warning', refunded: 'success', rejected: 'info' } as const
const rows = ref<Row[]>([])
const loading = ref(false)
const error = ref('')
const route = useRoute()
const status = ref<keyof typeof labels>('all')
watch(
  () => route.query.status,
  (value) => {
    status.value = value === 'pending' ? 'pending' : 'all'
  },
  { immediate: true },
)
const period = ref<string[] | null>(null)
const store = ref('')
const previous = ref<Refund['previousStatus'] | 'reviewed' | 'waitingReview' | ''>('')
const dateKind = ref<'placed' | 'applied' | 'resolved'>('placed')
const term = ref('')
const page = ref(1)
const detail = ref<Row>()
const review = ref<{ row: Row; decision: RefundReview['decision'] }>()
const stores = computed(() => Array.from(new Map(rows.value.map((row) => [row.storeId, row.storeName]))))
const matches = computed(() =>
  rows.value.filter((row) => {
    if (store.value && store.value !== row.storeId) return false
    if (previous.value === 'reviewed' || previous.value === 'waitingReview') {
      if (
        row.refund.previousStatus !== 'completed' ||
        Boolean(row.reviewed) !== (previous.value === 'reviewed')
      )
        return false
    } else if (previous.value && previous.value !== row.refund.previousStatus) return false
    if (period.value?.length) {
      const at =
        dateKind.value === 'placed'
          ? row.createdAt
          : dateKind.value === 'applied'
            ? row.refund.appliedAt
            : row.refund.resolvedAt
      if (!at) return false
      const day = orderTime(at).slice(0, 10)
      if (day < period.value[0] || day > period.value[1]) return false
    }
    const query = term.value.trim().toLowerCase()
    return (
      !query ||
      [
        row.number,
        row.customer,
        row.customerId,
        row.receiver,
        row.phone,
        row.refund.reason,
        row.refund.rejectionReason,
        ...row.items.map((i) => i.name),
      ].some((s) => s?.toLowerCase().includes(query))
    )
  }),
)
const counts = computed(() => {
  const count = { all: matches.value.length, pending: 0, refunded: 0, rejected: 0 }
  for (const row of matches.value) count[row.refund.status]++
  return count
})
const filtered = computed(() =>
  matches.value.filter((row) => status.value === 'all' || status.value === row.refund.status),
)
const shown = computed(() => filtered.value.slice((page.value - 1) * 10, page.value * 10))
const total = computed(
  () =>
    filtered.value.reduce(
      (sum, { refund }) =>
        sum + (refund.status === 'refunded' ? Math.round((refund.amount ?? 0) * 100) : 0),
      0,
    ) / 100,
)
watch([term, period, store, previous, status, dateKind], () => {
  page.value = 1
})
watch(filtered, (list) => {
  page.value = Math.max(1, Math.min(page.value, Math.ceil(list.length / 10)))
})

function visible(row: Order): row is Row {
  return (
    !!row.refund && (admin.value || (profile.scope === 'subbranch' && row.storeId === profile.storeId))
  )
}
function canReview(row: Row) {
  return writable.value && row.refund.status === 'pending' && row.status === 'refund_pending'
}
function reset() {
  term.value = store.value = previous.value = ''
  status.value = 'all'
  period.value = null
  dateKind.value = 'placed'
}
async function reload() {
  if (!readable.value || loading.value) return
  loading.value = true
  error.value = ''
  review.value = detail.value = undefined
  try {
    rows.value = (await api.refunds()).filter(visible)
  } catch (e) {
    rows.value = []
    error.value = failureText(e)
  } finally {
    loading.value = false
  }
}
onMounted(reload)
async function open(row: Row, decision?: RefundReview['decision']) {
  if (loading.value || !visible(row)) return
  loading.value = true
  try {
    const latest = await api.order(row.id)
    if (latest.id !== row.id || !visible(latest)) throw new Error('找不到对应的退款申请，请刷新')
    rows.value = rows.value.map((old) => (old.id === row.id ? latest : old))
    if (decision && canReview(latest) && latest.version === row.version) {
      review.value = { row: latest, decision }
    } else {
      if (decision) ElMessage.warning('订单已变更，请核对详情后再操作')
      detail.value = latest
    }
  } catch (e) {
    ElMessage.error(failureText(e))
  } finally {
    loading.value = false
  }
}
function saved(updated: Order) {
  review.value = undefined
  if (!visible(updated)) return void reload()
  rows.value = rows.value.map((row) => (row.id === updated.id ? updated : row))
  if (detail.value) detail.value = updated
  ElMessage.success(
    updated.refund.status === 'rejected' ? '已驳回申请' : demo ? '模拟退款成功' : '退款已处理',
  )
}
</script>
<template>
  <el-result v-if="!readable" icon="warning" title="暂无售后查看权限" />
  <template v-else>
    <div class="page-head">
      <div>
        <h1>{{ admin ? '退款审核' : '本店售后' }}</h1>
        <p>
          {{
            admin
              ? profile.brand + ' · 云总店及旗下分店的退款申请'
              : profile.storeName + ' · 仅可查看本店记录，退款由云总店审核'
          }}{{ demo ? ' · 模拟退款' : '' }}
        </p>
      </div>
      <el-button :icon="RefreshCw" :loading="loading" @click="reload">刷新</el-button>
    </div>
    <section class="panel refunds" v-loading="loading">
      <el-alert v-if="error" type="error" :title="error" :closable="false" show-icon>
        <el-button size="small" @click="reload">重新加载</el-button>
      </el-alert>
      <template v-else>
        <el-tabs v-model="status">
          <el-tab-pane v-for="(label, key) in labels" :key="key" :name="key">
            <template #label
              >{{ label }}<span class="count">{{ counts[key] }}</span></template
            >
          </el-tab-pane>
        </el-tabs>
        <div class="filters">
          <el-input
            v-model="term"
            :prefix-icon="Search"
            aria-label="搜索退款"
            clearable
            placeholder="订单号、客户、电话、商品或原因"
          />
          <el-select v-if="admin" v-model="store" clearable aria-label="所属门店" placeholder="全部门店">
            <el-option v-for="[id, name] of stores" :key="id" :value="id" :label="name" />
          </el-select>
          <el-select
            v-model="previous"
            clearable
            aria-label="申请前订单状态"
            placeholder="申请前订单状态"
          >
            <el-option label="待发货或待自提" value="paid" />
            <el-option label="已发货或已自提" value="shipped" />
            <el-option label="已完成" value="completed" />
            <el-option label="已收货待评价" value="waitingReview" />
            <el-option label="已评价" value="reviewed" />
          </el-select>
          <el-select v-model="dateKind" aria-label="退款日期类型">
            <el-option label="下单时间" value="placed" />
            <el-option label="申请时间" value="applied" />
            <el-option label="处理时间" value="resolved" />
          </el-select>
          <el-date-picker
            v-model="period"
            value-format="YYYY-MM-DD"
            type="daterange"
            :shortcuts="dateShortcuts"
            start-placeholder="开始日"
            end-placeholder="结束日"
            range-separator="至"
          />
          <el-button @click="reset">重置</el-button>
        </div>
        <el-table :data="shown" row-key="id" empty-text="没有符合条件的退款记录">
          <el-table-column label="订单编号 / 申请时间" min-width="163">
            <template #default="{ row }">
              <el-button link type="primary" @click="open(row)">{{ row.number }}</el-button>
              <small>{{ orderTime(row.refund.appliedAt) }}</small>
            </template>
          </el-table-column>
          <el-table-column label="商品 / 申请原因" min-width="182">
            <template #default="{ row }">
              <div class="product">
                <img v-if="row.items[0]" :src="row.items[0].image" alt="" />
                <div>
                  <b>{{ row.items[0]?.name }}{{ row.items.length > 1 ? ' 等' : '' }}</b>
                  <small :title="row.refund.reason">{{ row.refund.reason }}</small>
                </div>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="admin ? '门店 / 顾客' : '顾客 / 联系电话'" min-width="114">
            <template #default="{ row }">
              {{ admin ? row.storeName : row.customer
              }}<small>{{ admin ? row.customer : row.phone }}</small>
            </template>
          </el-table-column>
          <el-table-column label="实付 / 已退" min-width="107">
            <template #default="{ row }">
              <b>{{ money(row.paidAmount) }}</b>
              <small>{{ row.refund.amount != null ? money(row.refund.amount) : '—' }}</small>
            </template>
          </el-table-column>
          <el-table-column label="处理状态" min-width="150">
            <template #default="{ row }">
              <el-tag size="small" :type="tones[row.refund.status as Refund['status']]">
                {{ labels[row.refund.status as Refund['status']] }}
              </el-tag>
              <small v-if="row.refund.resolvedAt">{{ orderTime(row.refund.resolvedAt) }}</small>
              <small v-else-if="row.refund.claimableAt"
                >{{ orderTime(row.refund.claimableAt).slice(5) }} 可申领</small
              >
              <small v-else>商家发起</small>
            </template>
          </el-table-column>
          <el-table-column label="操作" fixed="right" :width="writable ? 190 : 82">
            <template #default="{ row }">
              <el-button link type="primary" @click="open(row)">详情</el-button>
              <template v-if="canReview(row)">
                <el-button link type="primary" @click="open(row, 'approve')">同意退款</el-button>
                <el-button link type="danger" @click="open(row, 'reject')">驳回</el-button>
              </template>
            </template>
          </el-table-column>
        </el-table>
        <footer>
          <span
            >共 {{ filtered.length }} 笔 · 已退合计 <b>{{ money(total) }}</b></span
          >
          <el-pagination
            v-model:current-page="page"
            :page-size="10"
            :total="filtered.length"
            :pager-count="5"
            layout="prev, pager, next"
          />
        </footer>
      </template>
    </section>
    <OrderDetail
      v-if="detail"
      :order="detail"
      :actions="[]"
      :editing="!!review"
      @close="detail = undefined"
    >
      <template #review>
        <template v-if="canReview(detail)">
          <el-button type="danger" plain @click="review = { row: detail, decision: 'reject' }"
            >驳回</el-button
          >
          <el-button type="primary" @click="review = { row: detail, decision: 'approve' }"
            >同意退款</el-button
          >
        </template>
      </template>
    </OrderDetail>
    <RefundReviewDialog
      v-if="review"
      :api="api"
      :order="review.row"
      :decision="review.decision"
      @close="review = undefined"
      @refresh="reload"
      @saved="saved"
    />
  </template>
</template>
<style scoped>
.refunds {
  padding: 0 20px;
  min-height: 170px;
}
.refunds :deep(.el-tabs__header) {
  margin: 0;
}
.refunds :deep(.el-tabs__item) {
  height: 51px;
}
.refunds :deep(.el-tabs__nav-wrap::after) {
  height: 1px;
}
.refunds :deep(.el-table__cell) {
  padding: 13px 0;
}
.refunds :deep(.el-table .cell) {
  padding-inline: 8px;
}
.count {
  margin-left: 7px;
  font-size: 12px;
}
.filters,
footer,
.product {
  display: flex;
  gap: 10px;
  align-items: center;
}
.filters,
footer {
  flex-wrap: wrap;
  padding: 17px 0;
}
.filters > .el-input {
  width: 272px;
}
.filters > .el-select {
  width: 150px;
}
.filters :deep(.el-date-editor) {
  flex: none;
  width: 250px;
  max-width: 100%;
}
.product img {
  width: 42px;
  height: 46px;
  object-fit: cover;
  border-radius: 6px;
}
.product div {
  min-width: 0;
}
.product b,
.product small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
small {
  display: block;
  font-size: 12px;
  color: #65768e;
  margin-top: 3px;
  line-height: 1.4;
}
footer {
  justify-content: space-between;
  color: #65768e;
  font-size: 13px;
  overflow: auto;
}
footer b {
  color: var(--shade);
}
@media (max-width: 660px) {
  .refunds {
    padding: 0 10px;
  }
  .filters > .el-input {
    width: 100%;
  }
}
</style>
