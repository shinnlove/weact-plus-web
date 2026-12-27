<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Check, Clock3, RefreshCw, Search, Undo2 } from '@lucide/vue'
import type { MerchantApi, Movement, Profile } from '@weact/api'
import { hasProducts } from '@weact/ui/useStock'
import { useMovementRows, labels, tags as tag, dateLabel } from '@weact/ui/useMovementRows'

const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const route = useRoute()
const router = useRouter()
const {
  rows: records,
  loading,
  failure: error,
  pending: cancelling,
  detailId,
  more,
  onlyPending,
  load,
  settle,
  canCreate,
} = useMovementRows(props)
const states = {
  pending: { icon: Clock3, step: '等待收货', description: '发货仓已扣减可用库存，确认收货前计入在途。' },
  received: { icon: Check, step: '已收货', description: '收货仓已确认，库存已从在途转为可用。' },
  cancelled: { icon: Undo2, step: '已撤销', description: '在途数量已扣回，发货仓可用库存已恢复。' },
  rejected: { icon: Undo2, step: '已拒收', description: '收货仓已拒收，库存已退回发货仓。' },
}
const keyword = ref('')
const status = ref('')
const page = ref(1)
const pageSize = 10
const detail = computed(() => records.value.find((row) => row.id === detailId.value))
function total(row: Movement) {
  return row.lines.reduce((sum, line) => sum + line.quantity, 0)
}

const filtered = computed(() => {
  const search = keyword.value.trim().toLowerCase()
  return records.value.filter(
    (row) =>
      (!status.value || row.status === status.value) &&
      [row.id, row.productName, row.productCode, row.sourceName, row.targetName].some((field) =>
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
    onlyPending.value = status.value === 'pending'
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
</script>

<template>
  <div class="movements">
    <header class="page-head">
      <div>
        <h1>{{ detailId ? '云库分拨单详情' : '云库分拨单' }}</h1>
        <p>{{ detailId ? '单号 ' + detailId : '查看分拨、退回及在途单据' }}</p>
      </div>
      <div class="actions">
        <el-button :loading="loading" :disabled="!!cancelling" @click="load()">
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
            v-if="detail.canCancel"
            :loading="!!cancelling"
            :disabled="loading"
            @click="settle(detail, 'cancelled')"
          >
            撤销分拨
          </el-button>
          <template v-if="detail.canReceive">
            <el-button
              type="primary"
              :disabled="!!cancelling || loading"
              @click="settle(detail, 'received')"
              >确认收货</el-button
            >
            <el-button
              type="danger"
              :disabled="!!cancelling || loading"
              @click="settle(detail, 'rejected')"
              >拒收</el-button
            >
          </template>
        </div>
        <el-steps align-center :active="detail.status === 'pending' ? 2 : 3" finish-status="success">
          <el-step title="提交分拨单" />
          <el-step :title="detail.sourceName + '已出库'" />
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
        <div class="note" v-if="detail.resolvedAt">
          <span>结案时间</span>{{ dateLabel(detail.resolvedAt) }}
        </div>
      </section>
      <el-alert :title="states[detail.status].description" type="info" show-icon :closable="false" />
      <footer v-if="hasProducts(profile)">
        <el-button @click="router.push('/products')">返回商品列表</el-button>
      </footer>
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
          placeholder="搜索单号、商品、货号或收发仓"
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
        <el-table-column label="收发仓" min-width="162"
          ><template #default="{ row }"
            >{{ row.sourceName }} → {{ row.targetName }}</template
          ></el-table-column
        >
        <el-table-column label="数量" width="78">
          <template #default="{ row }">{{ total(row) }} 件</template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }: { row: Movement }">
            <el-tag :type="tag[row.status]" effect="light">{{ labels[row.status] }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="184" fixed="right">
          <template #default="{ row }">
            <el-button type="primary" link @click="show(row.id)">详情</el-button>
            <template v-if="row.canReceive">
              <el-button
                link
                type="primary"
                :disabled="loading || !!cancelling"
                @click="settle(row, 'received')"
                >确认收货</el-button
              >
              <el-button
                link
                type="danger"
                :disabled="loading || !!cancelling"
                @click="settle(row, 'rejected')"
                >拒收</el-button
              >
            </template>
            <el-button
              v-if="row.canCancel"
              type="danger"
              link
              :disabled="loading || !!cancelling"
              :loading="cancelling === row.id"
              @click="settle(row, 'cancelled')"
              >撤销</el-button
            >
          </template>
        </el-table-column>
      </el-table>
      <footer>
        <el-button v-if="more" :disabled="loading || !!cancelling" @click="load(true)"
          >加载更多单据（仅筛选已加载记录）</el-button
        >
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
