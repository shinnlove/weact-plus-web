<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Download, RefreshCw, Search } from '@lucide/vue'
import { ElMessage } from 'element-plus'
import type { MerchantApi, Profile, Redemption, RedemptionAction } from '@weact/api'
import { downloadCsv } from './csv'
import { failureText, orderTime } from './OrderList'
import RedemptionEditor from './RedemptionEditor.vue'

const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const route = useRoute()
const router = useRouter()
const demo = __WEACT_BACKEND__ !== 'api'
const admin = computed(() => profile.scope === 'admin')
const title = computed(() => (admin.value ? '积分兑换单' : '本店兑换单'))
const readable = computed(() => profile.permissions.includes('redemption:read'))
const writable = computed(() => readable.value && profile.permissions.includes('redemption:write'))
const labels = {
  all: '全部',
  pending: '待处理',
  delivered: '待签收',
  completed: '已完成',
  cancelled: '已取消',
}
const tones = {
  pending: 'warning',
  delivered: 'primary',
  completed: 'success',
  cancelled: 'info',
} as const
const rows = ref<Redemption[]>([])
const loading = ref(false)
const error = ref('')
const term = ref('')
const store = ref('')
const method = ref('')
const period = ref<string[] | null>(null)
const status = ref<keyof typeof labels>('all')
const page = ref(1)
const size = 8
const detail = ref<Redemption>()
const editing = ref<{ row: Redemption; action: RedemptionAction['type'] }>()
const stores = computed(() => Array.from(new Map(rows.value.map((r) => [r.storeId, r.storeName]))))
const matches = computed(() => {
  const text = term.value.trim().toLowerCase()
  return rows.value.filter((r) => {
    if (store.value && store.value !== r.storeId) return false
    if (method.value && method.value !== r.deliveryMethod) return false
    if (period.value?.length) {
      const day = orderTime(r.createdAt).slice(0, 10)
      if (day < period.value[0] || day > period.value[1]) return false
    }
    return (
      !text ||
      [r.id, r.productName, r.code, r.skuId, r.receiver, r.phone, r.trackingNo].some((s) =>
        s?.toLowerCase().includes(text),
      )
    )
  })
})
const counts = computed(() => {
  const result = { all: matches.value.length, pending: 0, delivered: 0, completed: 0, cancelled: 0 }
  for (const row of matches.value) result[row.status]++
  return result
})
const filtered = computed(() =>
  matches.value.filter((r) => status.value === 'all' || r.status === status.value),
)
const shown = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
const total = computed(() =>
  filtered.value.reduce((n, row) => n + (row.status === 'cancelled' ? 0 : row.points), 0),
)
watch([store, method, status, term, period], () => {
  page.value = 1
})
watch(filtered, (items) => {
  page.value = Math.max(1, Math.min(page.value, Math.ceil(items.length / size)))
})
function state(row: Redemption) {
  if (row.status === 'pending')
    return row.deliveryMethod === 'express' ? '待发货' : row.storeId === 'cloud' ? '待备货' : '待自提'
  if (row.status === 'delivered')
    return row.deliveryMethod === 'express' ? '已发货' : row.storeId === 'cloud' ? '待自提' : '已交付'
  return labels[row.status]
}
function methodName(row: Redemption) {
  return row.deliveryMethod === 'express' ? '快递配送' : '到店自提'
}
function visible(row: Redemption) {
  return admin.value || (profile.scope === 'subbranch' && row.storeId === profile.storeId)
}
function canAct(row: Redemption) {
  return writable.value && visible(row) && row.status === 'pending'
}
function edit(row: Redemption, cancel = false) {
  if (!canAct(row) || editing.value || loading.value) return
  editing.value = {
    row,
    action: cancel ? 'cancel' : row.deliveryMethod === 'express' ? 'ship' : 'pickup',
  }
}
function saved(row: Redemption) {
  editing.value = undefined
  rows.value = rows.value.map((r) => (r.id === row.id ? row : r))
  if (detail.value) detail.value = row
  ElMessage.success(
    row.status === 'cancelled' ? '兑换已取消，积分与库存已退回' : state(row) + '，等待顾客签收',
  )
}
function clear() {
  term.value = store.value = method.value = ''
  period.value = null
  status.value = 'all'
  page.value = 1
}
function unlink() {
  if (route.query.id !== undefined) void router.replace({ query: { ...route.query, id: undefined } })
}
function close() {
  detail.value = undefined
  unlink()
}
function reset() {
  clear()
  unlink()
}
let revision = 0
async function load() {
  if (!readable.value) return
  const pass = ++revision
  const id = typeof route.query.id === 'string' ? route.query.id : ''
  loading.value = true
  editing.value = detail.value = undefined
  error.value = ''
  try {
    const list = await api.redemptions()
    if (pass !== revision) return
    rows.value = list.filter(visible)
    if (id) {
      clear()
      term.value = id
      detail.value = rows.value.find((r) => r.id === id)
      if (!detail.value) ElMessage.warning('未找到当前权限范围内的兑换单')
    }
  } catch (e) {
    if (pass !== revision) return
    rows.value = []
    error.value = failureText(e)
  } finally {
    if (pass === revision) loading.value = false
  }
}
watch(
  () => route.query.id,
  (id, old) => {
    if (id || old === undefined) void load()
    else detail.value = undefined
  },
  { immediate: true },
)
function download() {
  if (!filtered.value.length) return
  downloadCsv(title.value + '.csv', [
    [
      '兑换单号',
      '兑换时间',
      '门店',
      '货号',
      '商品',
      'SKU',
      '颜色',
      '尺码',
      '数量',
      '等级',
      '兑换积分',
      '退回积分',
      '配送方式',
      '收货人',
      '电话',
      '地址',
      '状态',
      '快递公司',
      '快递单号',
      '交付时间',
      '签收时间',
      '取消时间',
      '原因',
    ],
    ...filtered.value.map((r) => [
      r.id,
      orderTime(r.createdAt),
      r.storeName,
      r.code,
      r.productName,
      r.skuId,
      r.color,
      r.size,
      r.amount ?? 1,
      r.levelName,
      r.points,
      r.status === 'cancelled' ? r.points : 0,
      methodName(r),
      r.receiver,
      r.phone,
      r.deliveryMethod === 'express' ? r.address : '',
      state(r),
      r.carrier || '',
      r.trackingNo || '',
      r.deliveredAt ? orderTime(r.deliveredAt) : '',
      r.completedAt ? orderTime(r.completedAt) : '',
      r.cancelledAt ? orderTime(r.cancelledAt) : '',
      r.reason || '',
    ]),
  ])
}
</script>
<template>
  <el-result v-if="!readable" icon="warning" title="暂无兑换单查看权限" />
  <template v-else>
    <header class="page-head">
      <div>
        <h1>{{ title }}</h1>
        <p>
          {{ admin ? profile.brand : profile.storeName }} ·
          {{ admin ? '总部积分商城履约及历史演示兑换单' : '仅展示本店历史演示兑换单，新单由总部处理'
          }}{{ writable ? '' : ' · 只读' }}
        </p>
      </div>
      <div>
        <el-button :icon="RefreshCw" :loading="loading" @click="load">刷新</el-button>
        <el-button
          :icon="Download"
          type="primary"
          :disabled="!!error || loading || !filtered.length"
          @click="download"
          >导出兑换单</el-button
        >
      </div>
    </header>
    <section class="panel redemptions" v-loading="loading">
      <el-alert v-if="error" type="error" :title="error" :closable="false" show-icon
        ><el-button @click="load">重新加载</el-button></el-alert
      >
      <template v-else>
        <el-tabs v-model="status">
          <el-tab-pane v-for="(label, key) in labels" :key="key" :name="key">
            <template #label
              >{{ label }}<small class="count">{{ counts[key] }}</small></template
            >
          </el-tab-pane>
        </el-tabs>
        <div class="filters">
          <el-input
            v-model="term"
            aria-label="搜索兑换单"
            placeholder="单号、商品、收货人、手机、运单"
            :prefix-icon="Search"
            clearable
            @input="unlink"
          />
          <el-select v-if="admin" v-model="store" aria-label="兑换门店" placeholder="全部门店" clearable>
            <el-option v-for="[id, name] of stores" :key="id" :label="name" :value="id" />
          </el-select>
          <el-select v-model="method" aria-label="配送方式" placeholder="配送方式" clearable>
            <el-option label="快递配送" value="express" /><el-option label="到店自提" value="pickup" />
          </el-select>
          <el-date-picker
            v-model="period"
            value-format="YYYY-MM-DD"
            type="daterange"
            start-placeholder="兑换起始日"
            end-placeholder="结束日"
            range-separator="至"
          />
          <el-button @click="reset">重置</el-button>
        </div>
        <el-table
          :data="shown"
          row-key="id"
          :empty-text="rows.length ? '没有符合条件的兑换单' : '暂无积分兑换单'"
        >
          <el-table-column label="兑换单号 / 时间" min-width="180">
            <template #default="{ row }"
              ><el-button link type="primary" @click="detail = row">{{ row.id }}</el-button
              ><small>{{ orderTime(row.createdAt) }}</small></template
            >
          </el-table-column>
          <el-table-column label="商品 / 规格" min-width="173">
            <template #default="{ row }"
              ><div class="product">
                <img :src="row.image" alt="" />
                <div>
                  <b>{{ row.productName }}</b><small
                    >{{ row.color }} / {{ row.size }} · {{ row.amount ?? 1 }} 件</small
                  >
                </div>
              </div></template
            >
          </el-table-column>
          <el-table-column v-if="admin" label="门店" prop="storeName" min-width="110" />
          <el-table-column label="兑换积分" min-width="95">
            <template #default="{ row }"
              ><b>{{ row.points }} 分</b
              ><small>{{ row.status === 'cancelled' ? '已退回' : row.levelName }}</small></template
            >
          </el-table-column>
          <el-table-column label="收货人 / 电话" min-width="121">
            <template #default="{ row }"
              >{{ row.receiver }}<small>{{ row.phone }}</small></template
            >
          </el-table-column>
          <el-table-column label="配送状态" min-width="112">
            <template #default="{ row }"
              ><el-tag size="small" :type="tones[(row as Redemption).status]">{{ state(row) }}</el-tag
              ><small>{{ methodName(row) }}</small></template
            >
          </el-table-column>
          <el-table-column label="操作" fixed="right" :width="writable ? 214 : 86">
            <template #default="{ row }">
              <el-button link type="primary" @click="detail = row">详情</el-button>
              <template v-if="canAct(row)">
                <el-button link type="primary" @click="edit(row)">{{
                  row.deliveryMethod === 'express'
                    ? '发货'
                    : row.storeId === 'cloud'
                      ? '确认备货'
                      : '确认自提'
                }}</el-button>
                <el-button v-if="demo" link type="danger" @click="edit(row, true)">取消兑换</el-button>
              </template>
            </template>
          </el-table-column>
        </el-table>
        <footer>
          <span
            >共 {{ filtered.length }} 笔 · 净兑换 <b>{{ total }} 分</b></span
          >
          <el-pagination
            v-model:current-page="page"
            :total="filtered.length"
            :page-size="size"
            layout="prev, pager, next"
            :pager-count="5"
          />
        </footer>
      </template>
    </section>
    <el-drawer
      v-if="detail"
      title="兑换单详情"
      :model-value="true"
      size="min(540px, 96vw)"
      :close-on-click-modal="!editing"
      :close-on-press-escape="!editing"
      @close="close"
    >
      <div class="summary">
        <div>
          <b>{{ detail.id }}</b><small>{{ detail.storeName }} · {{ orderTime(detail.createdAt) }}</small>
        </div>
        <el-tag :type="tones[detail.status]">{{ state(detail) }}</el-tag>
      </div>
      <h3>兑换商品</h3>
      <div class="product detail">
        <img :src="detail.image" alt="" />
        <div>
          <b>{{ detail.productName }} × {{ detail.amount ?? 1 }}</b
          ><small>{{ detail.color }} / {{ detail.size }} · {{ detail.skuId }}</small>
        </div>
      </div>
      <dl>
        <dt>兑换等级</dt>
        <dd>{{ detail.levelName }}</dd>
        <dt>兑换积分</dt>
        <dd>{{ detail.points }} 分{{ detail.status === 'cancelled' ? ' · 已退回' : '' }}</dd>
      </dl>
      <h3>交付信息</h3>
      <dl>
        <dt>配送方式</dt>
        <dd>{{ methodName(detail) }}</dd>
        <dt>收货人</dt>
        <dd>{{ detail.receiver }}　{{ detail.phone }}</dd>
        <template v-if="detail.deliveryMethod === 'express'">
          <dt>收货地址</dt>
          <dd>{{ detail.address }}</dd>
          <dt v-if="detail.trackingNo">快递单号</dt>
          <dd v-if="detail.trackingNo">{{ detail.carrier }}　{{ detail.trackingNo }}</dd>
        </template>
        <template v-else
          ><dt>履约方</dt>
          <dd>{{ detail.storeName }}</dd></template
        >
        <template v-if="detail.deliveredAt"
          ><dt>{{ detail.deliveryMethod === 'express' ? '发货时间' : '提货时间' }}</dt>
          <dd>{{ orderTime(detail.deliveredAt) }}</dd></template
        >
        <template v-if="detail.completedAt"
          ><dt>签收时间</dt>
          <dd>{{ orderTime(detail.completedAt) }}</dd></template
        >
        <template v-if="detail.cancelledAt"
          ><dt>取消时间</dt>
          <dd>{{ orderTime(detail.cancelledAt) }}</dd>
          <dt>取消原因</dt>
          <dd>{{ detail.reason }}</dd></template
        >
      </dl>
      <template #footer>
        <el-button @click="close">关闭</el-button>
        <template v-if="canAct(detail)">
          <el-button v-if="demo" type="danger" plain @click="edit(detail, true)">取消兑换</el-button>
          <el-button type="primary" @click="edit(detail)">{{
            detail.deliveryMethod === 'express'
              ? '发货'
              : detail.storeId === 'cloud'
                ? '确认备货'
                : '确认自提'
          }}</el-button>
        </template>
      </template>
    </el-drawer>
    <RedemptionEditor
      v-if="editing"
      :api="api"
      :row="editing.row"
      :action="editing.action"
      @close="editing = undefined"
      @refresh="load"
      @saved="saved"
    />
  </template>
</template>
<style scoped>
.redemptions {
  padding: 0 20px;
  min-height: 172px;
}
.redemptions :deep(.el-tabs__header) {
  margin: 0;
}
.redemptions :deep(.el-tabs__item) {
  height: 51px;
}
.redemptions :deep(.el-tabs__nav-wrap::after) {
  height: 1px;
}
.redemptions :deep(.el-table__cell) {
  padding: 12px 0;
}
.redemptions :deep(.el-table .cell) {
  padding-inline: 8px;
}
small {
  display: block;
  color: #65768e;
  font-size: 12px;
  margin-top: 4px;
  line-height: 1.45;
}
.count {
  color: inherit;
  margin: 0 0 0 7px;
}
.filters,
.product,
.summary,
footer {
  display: flex;
  align-items: center;
  gap: 10px;
}
.filters,
footer {
  flex-wrap: wrap;
  padding: 17px 0;
}
.filters > .el-input {
  width: 282px;
}
.filters > .el-select {
  width: 131px;
}
.filters :deep(.el-date-editor) {
  width: 246px;
  max-width: 100%;
  flex: none;
}
.product img {
  width: 42px;
  height: 48px;
  object-fit: cover;
  flex: none;
  border-radius: 6px;
}
.product div {
  min-width: 0;
  overflow-wrap: anywhere;
}
.product b {
  font-weight: 600;
}
.product.detail img {
  width: 60px;
  height: 68px;
}
.summary,
footer {
  justify-content: space-between;
  overflow: auto;
}
.summary {
  background: var(--soft);
  color: var(--shade);
  border-radius: 10px;
  padding: 16px;
  overflow-wrap: anywhere;
}
.summary b {
  font-size: 16px;
}
footer {
  color: #65768e;
  font-size: 13px;
}
footer b {
  color: var(--shade);
}
h3 {
  font-size: 15px;
  margin: 24px 0 14px;
}
dl {
  display: grid;
  grid-template-columns: 72px 1fr;
  gap: 10px;
  font-size: 14px;
  line-height: 1.6;
}
dt {
  color: #65768e;
}
dd {
  overflow-wrap: anywhere;
  margin: 0;
}
@media (max-width: 660px) {
  .redemptions {
    padding: 0 10px;
  }
  .filters > .el-input {
    width: 100%;
  }
}
</style>
