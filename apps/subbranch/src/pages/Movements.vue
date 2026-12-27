<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeftRight, ArrowRight, RefreshCw, Search } from '@lucide/vue'
import { ElMessage } from 'element-plus'
import type { MerchantApi, Movement, Profile } from '@weact/api'
import { useMovementRows, labels, tags, dateLabel } from '@weact/ui/useMovementRows'
import { quantity } from './inventory'

const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const route = useRoute()
const router = useRouter()
const { rows, loading, failure, pending, more, onlyPending, load, settle, canCreate } =
  useMovementRows(props)
const keyword = ref('')
const filter = ref('all')
const page = ref(1)
const pageSize = ref(8)
const focus = ref('')
const current = computed(() => rows.value.find((m) => m.id === focus.value))
const incoming = (m: Movement) => m.targetId === props.profile.storeId
const action = (m: Movement) => (m.canReceive ? '确认收货' : m.canCancel ? '撤销调拨' : '')
const perform = (m: Movement) => settle(m, m.canReceive ? 'received' : 'cancelled')
const state = (m: Movement) => labels[m.status]
const tag = (m: Movement) => tags[m.status]
const tabs = computed(() => [
  { key: 'all', title: '全部单据', accepts: () => true },
  {
    key: 'incoming',
    title: '待我收货',
    accepts: (m: Movement) => m.status === 'pending' && incoming(m),
  },
  {
    key: 'outgoing',
    title: '调出在途',
    accepts: (m: Movement) => m.status === 'pending' && !incoming(m),
  },
  { key: 'received', title: '已收货', accepts: (m: Movement) => m.status === 'received' },
  { key: 'cancelled', title: '已撤销', accepts: (m: Movement) => m.status === 'cancelled' },
  { key: 'rejected', title: '已拒收', accepts: (m: Movement) => m.status === 'rejected' },
])
const filtered = computed(() => {
  const term = keyword.value.trim().toLowerCase()
  const tab = tabs.value.find((t) => t.key === filter.value) || tabs.value[0]
  return rows.value.filter(
    (m) =>
      tab.accepts(m) &&
      [m.id, m.productName, m.productCode, m.sourceName, m.targetName].some((value) =>
        value.toLowerCase().includes(term),
      ),
  )
})
const visible = computed(() =>
  filtered.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value),
)
watch([filter, keyword, pageSize], () => {
  page.value = 1
})
watch(filtered, (list) => {
  page.value = Math.min(page.value, Math.max(1, Math.ceil(list.length / pageSize.value)))
})
function syncFilter() {
  const q = route.query
  const type = q.status || q.filter || q.tab
  filter.value =
    type === 'pending' || type === 'receive' || q.pending === '1'
      ? 'incoming'
      : tabs.value.find((t) => t.key === type)?.key || 'all'
}
watch(() => [route.query.status, route.query.filter, route.query.tab, route.query.pending], syncFilter, {
  immediate: true,
})
watch(
  () => route.query.id,
  (id) => {
    focus.value = typeof id === 'string' ? id : ''
  },
  { immediate: true },
)

function closeDetail() {
  focus.value = ''
  if (route.query.id) {
    const query = { ...route.query }
    delete query.id
    router.replace({ path: route.path, query })
  }
}

watch(loading, (busy) => {
  if (!busy && focus.value && !current.value && !failure.value) {
    ElMessage.warning('本店未找到此单据')
    closeDetail()
  }
})
</script>

<template>
  <header class="page-head">
    <div class="title">
      <h1>调拨记录</h1>
      <p>{{ profile.storeName }}的调入与调出单据</p>
    </div>
    <div>
      <el-button :disabled="loading || !!pending" @click="load()"
        ><RefreshCw :size="15" />刷新</el-button
      >
      <el-button v-if="canCreate" type="primary" @click="router.push('/transfer')">
        <ArrowLeftRight :size="15" />发起调拨
      </el-button>
    </div>
  </header>
  <section v-loading="loading" class="panel records">
    <el-alert v-if="failure" :title="failure" type="error" show-icon :closable="false" />
    <template v-else>
      <el-tabs v-model="filter">
        <el-tab-pane v-for="t in tabs" :key="t.key" :name="t.key">
          <template #label
            >{{ t.title }}<span class="counter">{{ rows.filter(t.accepts).length }}</span></template
          >
        </el-tab-pane>
      </el-tabs>
      <el-input
        v-model="keyword"
        class="query"
        :prefix-icon="Search"
        clearable
        aria-label="查询单据"
        placeholder="输入单号、商品名称、货号或门店"
      />
      <el-checkbox v-model="onlyPending" :disabled="loading || !!pending" @change="filter = 'all'"
        >仅看在途</el-checkbox
      >
      <el-table :data="visible" row-key="id" empty-text="没有符合条件的单据">
        <el-table-column label="单号 / 提交时间" min-width="168">
          <template #default="{ row }">
            <el-button type="primary" link @click="focus = row.id">{{ row.id }}</el-button><small>{{
              dateLabel(row.createdAt)
            }}</small>
          </template>
        </el-table-column>
        <el-table-column label="商品 / 货号" min-width="156">
          <template #default="{ row }"
            ><b>{{ row.productName }}</b
            ><small>{{ row.productCode }}</small></template
          >
        </el-table-column>
        <el-table-column label="方向 / 对方" min-width="135">
          <template #default="{ row }">
            <span :class="{ accent: incoming(row) }">{{ incoming(row) ? '调入' : '调出' }}</span>
            <small>{{ incoming(row) ? row.sourceName : row.targetName }}</small>
          </template>
        </el-table-column>
        <el-table-column label="件数" min-width="68">
          <template #default="{ row }">{{ quantity(row) }}</template>
        </el-table-column>
        <el-table-column label="状态" min-width="88">
          <template #default="{ row }"
            ><el-tag :type="tag(row)" size="small">{{ state(row) }}</el-tag></template
          >
        </el-table-column>
        <el-table-column label="操作" fixed="right" width="184">
          <template #default="{ row }">
            <el-button type="primary" link @click="focus = row.id">详情</el-button>
            <el-button
              v-if="action(row)"
              type="primary"
              link
              :disabled="!!pending"
              @click="perform(row)"
              >{{ action(row) }}</el-button
            >
            <el-button
              v-if="row.canReceive"
              type="danger"
              link
              :disabled="!!pending"
              @click="settle(row, 'rejected')"
              >拒收</el-button
            >
          </template>
        </el-table-column>
      </el-table>
      <footer class="pager">
        共 {{ filtered.length }} 笔
        <el-button v-if="more" :disabled="loading || !!pending" @click="load(true)"
          >加载更多单据（仅筛选已加载记录）</el-button
        >
        <el-pagination
          v-model:current-page="page"
          v-model:page-size="pageSize"
          :total="filtered.length"
          :page-sizes="[8, 16, 32]"
          :pager-count="5"
          layout="sizes,prev,pager,next"
        />
      </footer>
    </template>
  </section>
  <el-drawer :model-value="!!current" size="min(580px,100vw)" title="调拨单详情" @close="closeDetail">
    <template v-if="current">
      <div class="line">
        <b>{{ current.id }}</b><el-tag :type="tag(current)">{{ state(current) }}</el-tag>
      </div>
      <small>提交时间　{{ dateLabel(current.createdAt) }}</small>
      <small v-if="current.resolvedAt">结案时间　{{ dateLabel(current.resolvedAt) }}</small>
      <div class="line direction">
        <div><small>调出方</small>{{ current.sourceName }}</div>
        <ArrowRight :size="18" class="accent" />
        <div><small>调入方</small>{{ current.targetName }}</div>
      </div>
      <div class="line product">
        <b>{{ current.productName }}</b>{{ current.productCode }}
      </div>
      <el-table :data="current.lines">
        <el-table-column label="规格编码" prop="skuId" min-width="145" />
        <el-table-column label="颜色" prop="color" min-width="95" />
        <el-table-column label="尺码" prop="size" width="80" />
        <el-table-column label="数量" prop="quantity" width="80" align="right" />
      </el-table>
      <p class="total">共 {{ current.lines.length }} 个规格，合计 {{ quantity(current) }} 件</p>
      <div class="memo"><small>调拨备注</small>{{ current.note || '无' }}</div>
    </template>
    <template #footer>
      <el-button @click="closeDetail">关闭</el-button>
      <el-button
        v-if="current?.canReceive"
        type="danger"
        :disabled="!!pending"
        @click="settle(current, 'rejected')"
        >拒收</el-button
      >
      <el-button
        v-if="current && action(current)"
        type="primary"
        :loading="!!pending"
        @click="perform(current)"
        >{{ action(current) }}</el-button
      >
    </template>
  </el-drawer>
</template>

<style scoped>
.title,
.line,
.pager {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}
.title p {
  margin: 0;
}
.page-head svg {
  margin-right: 6px;
}
.records {
  padding: 0 22px;
  min-height: 150px;
}
.records :deep(.el-tabs__header) {
  margin-bottom: 0;
}
.records :deep(.el-tabs__item) {
  height: 52px;
}
.records :deep(.el-tabs__nav-wrap:after) {
  height: 1px;
}
.records :deep(.el-table__cell) {
  padding: 13px 0;
}
.counter {
  margin-left: 6px;
}
.query {
  width: min(350px, 100%);
  margin: 18px 0;
}
small {
  display: block;
  font-size: 12px;
  font-weight: 400;
  color: #75849a;
  line-height: 1.6;
  margin-top: 4px;
}
.pager {
  justify-content: space-between;
  padding: 18px 0;
  color: #75849a;
  font-size: 13px;
  overflow: auto;
}
.line {
  justify-content: space-between;
}
.direction {
  margin: 24px 0;
  background: var(--el-color-primary-light-9);
  padding: 15px 20px;
  border-radius: 8px;
  font-weight: 600;
}
.direction small {
  margin: 0 0 5px;
  color: #536c78;
}
.accent {
  color: var(--el-color-primary);
}
.product {
  margin-bottom: 14px;
}
.memo,
.total {
  margin-top: 22px;
  font-size: 14px;
  line-height: 1.8;
  overflow-wrap: anywhere;
}
.total {
  text-align: right;
  font-weight: 600;
}
@media (max-width: 700px) {
  .records {
    padding: 0 12px;
  }
  .title {
    gap: 4px;
  }
}
</style>
