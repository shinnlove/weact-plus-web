<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Check, Clock3, RefreshCw, Search, Undo2 } from '@lucide/vue'
import type { MerchantApi, Movement, Profile } from '@weact/api'

const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const route = useRoute()
const router = useRouter()
const labels = { pending: '待收货', received: '已收货', cancelled: '已撤销' } as const
const tag = { pending: 'warning', received: 'success', cancelled: 'info' } as const
const states = {
  pending: {
    icon: Clock3,
    step: '等待分店收货',
    description: '云库已扣减可用库存，分店收货前计入在途。',
  },
  received: {
    icon: Check,
    step: '分店已收货',
    description: '分店已确认收货，库存已从在途转为分店可用。',
  },
  cancelled: { icon: Undo2, step: '已退回云总库', description: '在途数量已扣回，云库可用库存已恢复。' },
}
const records = ref<Movement[]>([])
const loading = ref(false)
const error = ref('')
const cancelling = ref('')
const keyword = ref('')
const status = ref('')
const page = ref(1)
const pageSize = 10
const detailId = computed(() => (typeof route.query.id === 'string' ? route.query.id : ''))
const detail = computed(() => records.value.find((row) => row.id === detailId.value))
const canCreate = computed(() => props.profile.permissions.includes('movement:create'))
function canCancel(row: Movement) {
  return (
    row.status === 'pending' && row.canCancel && props.profile.permissions.includes('movement:cancel')
  )
}
const shanghaiTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
function dateLabel(value: string) {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? shanghaiTime.format(date) : value
}
function total(row: Movement) {
  return row.lines.reduce((sum, line) => sum + line.quantity, 0)
}

const filtered = computed(() => {
  const search = keyword.value.trim().toLowerCase()
  return records.value.filter(
    (row) =>
      (!status.value || row.status === status.value) &&
      [row.id, row.productName, row.productCode, row.targetName].some((field) =>
        field.toLowerCase().includes(search),
      ),
  )
})
const currentPage = computed(() =>
  filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize),
)
watch(
  () => route.query.status,
  (value) => {
    status.value = typeof value === 'string' && Object.hasOwn(labels, value) ? value : ''
  },
  { immediate: true },
)
watch([keyword, status], () => {
  page.value = 1
})
watch(
  () => filtered.value.length,
  (count) => {
    page.value = Math.min(page.value, Math.max(1, Math.ceil(count / pageSize)))
  },
)
function changeStatus(value: string | number | boolean | undefined) {
  void router.replace({ query: { ...route.query, status: value ? String(value) : undefined } })
}
function show(id?: string) {
  void router.push({ query: { ...route.query, id } })
}

async function load() {
  if (loading.value) return
  loading.value = true
  error.value = ''
  try {
    // 云总店接口按当前身份返回云库来源单据，门店间调拨属于分店后台。
    records.value = await props.api.movements()
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '分拨单加载失败'
  } finally {
    loading.value = false
  }
}
onMounted(load)

async function cancel(row: Movement) {
  if (!canCancel(row) || cancelling.value || loading.value) return
  cancelling.value = row.id
  try {
    await ElMessageBox.confirm(
      '撤销 ' + row.id + ' 后，' + row.targetName + ' 的 ' + total(row) + ' 件在途商品将退回云总库。',
      '撤销分拨单',
      { type: 'warning', confirmButtonText: '确认撤销', cancelButtonText: '暂不撤销' },
    )
    const updated = await props.api.cancel(row.id)
    records.value = records.value.map((item) => (item.id === updated.id ? updated : item))
    ElMessage.success('分拨单已撤销，库存已退回云总库')
  } catch (reason) {
    if (reason === 'cancel' || reason === 'close') return
    ElMessage.error(reason instanceof Error ? reason.message : '撤销失败，请核对单据状态')
    await load()
  } finally {
    cancelling.value = ''
  }
}
</script>

<template>
  <div class="movements">
    <header class="page-head">
      <div>
        <h1>{{ detailId ? '云库分拨单详情' : '云库分拨单' }}</h1>
        <p>{{ detailId ? '单号 ' + detailId : '云总库发往各分店的实物分拨记录' }}</p>
      </div>
      <div class="actions">
        <el-button :loading="loading" :disabled="!!cancelling" @click="load">
          <RefreshCw v-if="!loading" :size="15" />刷新
        </el-button>
        <el-button v-if="detailId" @click="show()">返回列表</el-button>
        <el-button v-else-if="canCreate" type="primary" @click="router.push('/allocate')"
          >新建分拨</el-button
        >
      </div>
    </header>

    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <el-skeleton v-else-if="loading && !records.length" class="panel" :rows="6" animated />
    <template v-else-if="detail">
      <section class="panel">
        <div class="overview">
          <div class="symbol" :class="detail.status">
            <component :is="states[detail.status].icon" :size="25" />
          </div>
          <div>
            <h2>{{ detail.targetName }} · {{ labels[detail.status] }}</h2>
            <p>
              {{ detail.sourceName }} → {{ detail.targetName }}　/　{{ total(detail) }} 件　/　{{
                dateLabel(detail.createdAt)
              }}
            </p>
          </div>
          <el-button
            v-if="canCancel(detail)"
            :loading="!!cancelling"
            :disabled="loading"
            @click="cancel(detail)"
          >
            撤销分拨
          </el-button>
        </div>
        <el-steps align-center :active="detail.status === 'pending' ? 2 : 3" finish-status="success">
          <el-step title="提交分拨单" />
          <el-step title="云总库已出库" />
          <el-step :title="states[detail.status].step" />
        </el-steps>
      </section>
      <section class="panel">
        <div class="item-head">
          <h2>{{ detail.productName }}</h2>
          <span>{{ detail.productCode }}</span>
          <b>{{ detail.lines.length }} 个规格，合计 {{ total(detail) }} 件</b>
        </div>
        <el-table :data="detail.lines" row-key="skuId">
          <el-table-column prop="skuId" label="规格编码" min-width="165" />
          <el-table-column prop="color" label="颜色" min-width="90" />
          <el-table-column prop="size" label="尺码" min-width="74" />
          <el-table-column label="本次分拨" min-width="105" align="right">
            <template #default="{ row }"
              ><strong>{{ row.quantity }} 件</strong></template
            >
          </el-table-column>
        </el-table>
        <div class="note"><span>分拨备注</span>{{ detail.note || '无' }}</div>
      </section>
      <el-alert :title="states[detail.status].description" type="info" show-icon :closable="false" />
      <footer><el-button @click="router.push('/products')">返回商品列表</el-button></footer>
    </template>
    <el-empty v-else-if="detailId" class="panel" description="未找到该分拨单，请返回列表核对单号。" />

    <section v-else class="panel">
      <div class="filters">
        <el-radio-group :model-value="status" aria-label="分拨单状态" @change="changeStatus">
          <el-radio-button value="">全部</el-radio-button>
          <el-radio-button v-for="(label, key) in labels" :key="key" :value="key">{{
            label
          }}</el-radio-button>
        </el-radio-group>
        <el-input
          v-model="keyword"
          placeholder="搜索单号、商品、货号或接收分店"
          clearable
          :prefix-icon="Search"
        />
      </div>
      <el-table
        :data="currentPage"
        row-key="id"
        :empty-text="records.length ? '未找到符合条件的分拨单' : '暂无云库分拨记录'"
      >
        <el-table-column label="分拨单号 / 提交时间" min-width="190">
          <template #default="{ row }">
            <el-button type="primary" link @click="show(row.id)">{{ row.id }}</el-button>
            <small>{{ dateLabel(row.createdAt) }}</small>
          </template>
        </el-table-column>
        <el-table-column label="商品 / 货号" min-width="150">
          <template #default="{ row }"
            >{{ row.productName }}<small>{{ row.productCode }}</small></template
          >
        </el-table-column>
        <el-table-column prop="targetName" label="接收分店" min-width="125" />
        <el-table-column label="数量" width="78">
          <template #default="{ row }">{{ total(row) }} 件</template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }: { row: Movement }">
            <el-tag :type="tag[row.status]" effect="light">{{ labels[row.status] }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="118" fixed="right">
          <template #default="{ row }">
            <el-button type="primary" link @click="show(row.id)">详情</el-button>
            <el-button
              v-if="canCancel(row)"
              type="danger"
              link
              :disabled="loading || !!cancelling"
              :loading="cancelling === row.id"
              @click="cancel(row)"
              >撤销</el-button
            >
          </template>
        </el-table-column>
      </el-table>
      <footer>
        <el-pagination
          v-model:current-page="page"
          :total="filtered.length"
          :page-size="pageSize"
          :pager-count="5"
          layout="total, prev, pager, next"
          background
        />
      </footer>
    </section>
  </div>
</template>

<style scoped>
.panel {
  padding: 22px 24px;
  margin-bottom: 18px;
}
.actions,
.overview,
.item-head,
.filters,
footer {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
}
.actions {
  row-gap: 8px;
}
.actions svg {
  margin-right: 6px;
}
.overview {
  gap: 16px;
  margin-bottom: 28px;
}
.overview .el-button,
.item-head b {
  margin-left: auto;
}
.symbol {
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  border-radius: 50%;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.symbol.cancelled {
  background: #f3f5f8;
  color: #61728c;
}
h2 {
  margin: 0;
  font-size: 18px;
}
.overview p,
.item-head span,
.note span,
small {
  color: #61728c;
  font-size: 13px;
}
.overview p,
small {
  display: block;
  margin: 6px 0 0;
}
.item-head,
.filters {
  gap: 14px;
  margin-bottom: 20px;
}
.item-head b {
  font-size: 14px;
}
.filters {
  justify-content: space-between;
}
.filters .el-input {
  width: min(100%, 320px);
}
.note {
  margin-top: 20px;
  font-size: 14px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.note span {
  margin-right: 24px;
}
footer {
  margin-top: 22px;
  justify-content: flex-end;
}
:deep(.el-step__title) {
  font-weight: 500;
  font-size: 14px;
}
:deep(.el-table) {
  --el-table-header-bg-color: #f5f7fa;
  --el-table-header-text-color: #536683;
}
:deep(.el-table__cell) {
  padding: 13px 0;
}
@media (max-width: 700px) {
  .panel {
    padding: 16px;
  }
  .filters :deep(.el-radio-button__inner) {
    padding-inline: 9px;
  }
  .item-head b {
    margin-left: 0;
  }
  :deep(.el-step__title) {
    font-size: 12px;
  }
}
</style>
