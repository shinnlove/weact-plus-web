<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { RefreshCw } from '@lucide/vue'
import type { MerchantApi, Profile, Order } from '@weact/api'
import OrderDetail from '@weact/ui/OrderDetail.vue'
import { useOffice } from '@weact/ui/useOffice'
import { orderCurrency as money, orderTime, failureText } from '@weact/ui/OrderList'
const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const route = useRoute()
const { data, save, busy, error, ready, reload } = useOffice(
  props.api,
  props.profile,
  'payments',
  () => ({ hidden: [] as string[] }),
)
const loading = ref(false),
  issue = ref(''),
  orders = ref<Order[]>([]),
  detail = ref<Order>(),
  term = ref(String(route.query.number || '')),
  dates = ref<string[] | null>(null),
  archived = ref(false),
  selected = ref<string[]>([]),
  page = ref(1),
  size = ref(10)
async function refresh() {
  if (
    __WEACT_BACKEND__ === 'api' ||
    props.profile.scope !== 'admin' ||
    !['office:payments', 'order:read'].every((p) => props.profile.permissions.includes(p))
  )
    return
  loading.value = true
  issue.value = ''
  selected.value = []
  try {
    orders.value = await props.api.orders()
  } catch (e) {
    issue.value = failureText(e)
    orders.value = []
  } finally {
    loading.value = false
  }
}
function reset() {
  term.value = ''
  dates.value = null
}
function reloadAll() {
  void reload()
  void refresh()
}
onMounted(refresh)
const rows = computed(() =>
  orders.value
    .filter((o) => o.paidAmount > 0 && o.paymentMethod.startsWith('微信'))
    .map((order) => {
      const event = order.history.find(
        (v) => v.message.includes('收款成功') || v.message.includes('支付成功'),
      )
      return {
        order,
        time: event?.at ?? '',
        transaction: 'WX-DEMO-' + order.number,
        amount: Math.round(order.paidAmount * 100),
        method: order.paymentMethod === '微信刷卡' ? 'MICROPAY' : 'JSAPI',
      }
    })
    .sort((a, b) => b.time.localeCompare(a.time)),
)
type Notice = (typeof rows.value)[number]
const results = computed(() =>
  rows.value.filter((r) => {
    const day = r.time ? orderTime(r.time).slice(0, 10) : ''
    return (
      archived.value === data.value.hidden.includes(r.order.id) &&
      (!dates.value?.length || (day >= dates.value[0] && day <= dates.value[1])) &&
      [r.order.number, r.transaction, r.order.storeName].some((v) =>
        v.toLowerCase().includes(term.value.trim().toLowerCase()),
      )
    )
  }),
)
watch([term, dates, archived, size], () => {
  page.value = 1
  selected.value = []
})
watch(page, () => {
  selected.value = []
})
const visible = computed(() =>
  results.value.slice((page.value - 1) * size.value, page.value * size.value),
)
function select(rows: Notice[]) {
  selected.value = rows.map((row) => row.order.id)
}
async function archive() {
  const keys = selected.value.filter((k) => visible.value.some((r) => r.order.id === k))
  if (!keys.length) return
  const restore = archived.value
  if (
    await save((draft) => {
      draft.hidden = restore
        ? draft.hidden.filter((id) => !keys.includes(id))
        : [...new Set([...draft.hidden, ...keys])]
    })
  ) {
    selected.value = []
    page.value = Math.min(page.value, Math.max(1, Math.ceil(results.value.length / size.value)))
  }
}
</script>
<template>
  <div class="page-head">
    <div>
      <h1>支付通知</h1>
      <p>仅展示演示账本中的微信支付与刷卡成功记录。交易号为模拟编号，隐藏记录不影响订单或金额。</p>
    </div>
    <el-button :icon="RefreshCw" :loading="loading || busy" @click="reloadAll">刷新</el-button>
  </div>
  <el-alert v-if="error || issue" type="error" :title="error || issue" :closable="false" />
  <section v-if="ready" v-loading="loading || busy">
    <div class="filters">
      <el-radio-group v-model="archived"
        ><el-radio-button :value="false">支付记录</el-radio-button
        ><el-radio-button :value="true">已隐藏</el-radio-button></el-radio-group
      >
      <el-input v-model="term" style="max-width: 255px" placeholder="订单号、交易号或门店" clearable />
      <el-date-picker
        v-model="dates"
        type="daterange"
        range-separator="至"
        value-format="YYYY-MM-DD"
        start-placeholder="支付开始日"
        end-placeholder="支付结束日"
      />
      <el-button @click="reset">重置</el-button>
      <el-button :disabled="!selected.length || busy" @click="archive"
        >{{ archived ? '恢复选中' : '隐藏选中' }}（{{ selected.length }}）</el-button
      >
    </div>
    <el-table
      :data="visible"
      row-key="order.id"
      @selection-change="select"
      empty-text="暂无匹配的支付记录"
    >
      <el-table-column type="selection" width="44" />
      <el-table-column label="支付时间" min-width="155"
        ><template #default="{ row }">{{
          row.time ? orderTime(row.time) : '未留存'
        }}</template></el-table-column
      >
      <el-table-column label="商户订单号" min-width="194"
        ><template #default="{ row }"
          ><el-button link type="primary" @click="detail = row.order">{{ row.order.number }}</el-button
          ><small>{{ row.order.storeName }} · {{ row.order.guideName || '无导购' }}</small></template
        ></el-table-column
      >
      <el-table-column label="微信交易号" min-width="230" prop="transaction" />
      <el-table-column label="交易类型" min-width="115" prop="method" />
      <el-table-column label="总金额" min-width="105" align="right"
        ><template #default="{ row }"
          ><strong>{{ money(row.amount / 100) }}</strong></template
        ></el-table-column
      >
      <el-table-column label="支付结果" width="101"
        ><template #default><el-tag type="success">模拟成功</el-tag></template></el-table-column
      >
      <el-table-column label="操作" width="100"
        ><template #default="{ row }"
          ><el-button type="primary" link @click="detail = row.order">订单详情</el-button></template
        ></el-table-column
      >
    </el-table>
    <el-pagination
      v-model:current-page="page"
      v-model:page-size="size"
      :page-sizes="[5, 10, 15]"
      :total="results.length"
      layout="total, sizes, prev, pager, next"
    />
  </section>
  <OrderDetail
    v-if="detail"
    :order="detail"
    :actions="[]"
    :editing="false"
    @close="detail = undefined"
  />
</template>
<style scoped>
section {
  background: white;
  border-radius: 14px;
  border: 1px solid var(--el-border-color-lighter);
  padding: 20px;
}
.filters {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 18px;
}
.filters :deep(.el-date-editor) {
  max-width: 300px;
}
small {
  display: block;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.el-pagination {
  margin-top: 18px;
  justify-content: flex-end;
}
</style>
