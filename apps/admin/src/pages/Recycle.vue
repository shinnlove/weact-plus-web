<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowLeft, RotateCcw, Search } from '@lucide/vue'
import type { MerchantApi, Product, Profile } from '@weact/api'
import type { TableInstance } from 'element-plus'
import CatalogBatch, { tags, type CatalogTask } from './CatalogBatch.vue'

const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const permitted = computed(
  () => props.profile.scope === 'admin' && props.profile.permissions.includes('product:recycle'),
)
const loading = ref(false)
const error = ref('')
const records = ref<Product[]>([])
const search = ref('')
const current = ref(1)
const pageSize = 10
const selected = ref<Product[]>([])
const table = ref<TableInstance>()
const task = ref<CatalogTask>()
const hits = computed(() => {
  const term = search.value.trim().toLowerCase()
  return records.value.filter((p) =>
    [p.name, p.code].some((value) => value.toLowerCase().includes(term)),
  )
})
const pageItems = computed(() =>
  hits.value.slice((current.value - 1) * pageSize, current.value * pageSize),
)
const clock = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  dateStyle: 'medium',
  timeStyle: 'short',
})
const tagText = (p: Product) => p.tags.map((key) => tags[key]).join(' · ')
const total = (p: Product) => p.skus.reduce((sum, sku) => sum + sku.stock, 0)
function recycledTime(value?: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return '—'
  return clock.format(new Date(value))
}
async function load() {
  records.value = []
  if (!permitted.value) return
  loading.value = true
  error.value = ''
  try {
    records.value = (await props.api.recycledProducts()).sort((a, b) =>
      (b.recycledAt || '').localeCompare(a.recycledAt || ''),
    )
  } catch (e) {
    error.value = e instanceof Error ? e.message : '回收站加载失败，请稍后重试'
  } finally {
    loading.value = false
  }
}
watch(permitted, load, { immediate: true })
watch(search, () => {
  current.value = 1
  table.value?.clearSelection()
})
function restore(items: Product[]) {
  if (!permitted.value || items.length < 1 || items.length > 10) return
  task.value = { action: 'restore', items: [...items] }
}
function restored() {
  const ids = new Set(task.value?.items.map((p) => p.id))
  records.value = records.value.filter((p) => !ids.has(p.id))
  table.value?.clearSelection()
  current.value = Math.min(current.value, Math.max(1, Math.ceil(hits.value.length / pageSize)))
  task.value = undefined
}
</script>

<template>
  <section>
    <header class="page-head">
      <div>
        <h1>商品回收站</h1>
        <p>恢复后，商品在云总店和分店均为已下架状态。</p>
      </div>
      <el-button @click="$router.push('/products')"><ArrowLeft :size="16" />返回商品列表</el-button>
    </header>
    <el-result v-if="!permitted" icon="warning" title="当前账号无权查看商品回收站" />
    <div v-else v-loading="loading" class="panel recycle">
      <el-alert v-if="error" type="error" :title="error" :closable="false">
        <el-button type="primary" link @click="load">重新加载</el-button>
      </el-alert>
      <template v-else>
        <div class="toolbar">
          <el-input
            v-model="search"
            clearable
            :prefix-icon="Search"
            placeholder="输入商品名称或货号"
            aria-label="搜索回收站"
          />
          <template v-if="selected.length">
            <span
              >已选 {{ selected.length }} 款{{
                selected.length > 10 ? '，每次最多恢复 10 款' : ''
              }}</span
            >
            <el-button type="primary" link @click="table?.clearSelection()">清空选择</el-button>
          </template>
          <el-button
            type="primary"
            :disabled="!selected.length || selected.length > 10"
            @click="restore(selected)"
          >
            <RotateCcw :size="15" />批量恢复
          </el-button>
        </div>
        <el-table ref="table" :data="pageItems" row-key="id" @selection-change="selected = $event">
          <el-table-column type="selection" :reserve-selection="true" width="44" />
          <el-table-column label="商品 / 货号" min-width="210">
            <template #default="{ row }">
              <div class="item">
                <img :src="row.image" alt="" />
                <div>
                  <strong>{{ row.name }}</strong><small>{{ row.code }}</small>
                </div>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="分类 / 标签" min-width="140">
            <template #default="{ row }"
              >{{ row.category }}<small>{{ tagText(row) }}</small></template
            >
          </el-table-column>
          <el-table-column label="规格数" min-width="84">
            <template #default="{ row }">{{ row.skus.length }}</template>
          </el-table-column>
          <el-table-column label="云库可用" min-width="106">
            <template #default="{ row }">{{ total(row) }} {{ row.unit || '件' }}</template>
          </el-table-column>
          <el-table-column label="回收时间" min-width="160">
            <template #default="{ row }">{{ recycledTime(row.recycledAt) }}</template>
          </el-table-column>
          <el-table-column label="操作" fixed="right" width="82">
            <template #default="{ row }">
              <el-button link type="primary" @click="restore([row])">恢复</el-button>
            </template>
          </el-table-column>
          <template #empty>
            <el-empty
              v-if="!loading"
              :description="records.length ? '没有符合条件的商品' : '回收站暂无商品'"
              :image-size="90"
            >
              <el-button v-if="records.length" @click="search = ''">清空搜索</el-button>
            </el-empty>
          </template>
        </el-table>
        <footer>
          <span>共 {{ hits.length }} 款商品</span>
          <el-pagination
            v-model:current-page="current"
            background
            :page-size="pageSize"
            :total="hits.length"
            :pager-count="5"
            layout="prev, pager, next"
          />
        </footer>
        <CatalogBatch v-if="task" :api="api" :task="task" @close="task = undefined" @saved="restored" />
      </template>
    </div>
  </section>
</template>

<style scoped>
.page-head p {
  margin-top: 5px;
}
.recycle {
  padding: 20px;
  min-height: 180px;
}
.toolbar,
.item,
footer {
  display: flex;
  gap: 12px;
  align-items: center;
}
.toolbar,
footer {
  flex-wrap: wrap;
  color: var(--el-text-color-secondary);
}
.toolbar {
  margin-bottom: 16px;
}
.toolbar .el-input {
  max-width: 320px;
  margin-right: auto;
}
.toolbar .el-button {
  margin: 0;
}
.item img {
  width: 48px;
  height: 48px;
  object-fit: cover;
  border-radius: 8px;
}
.item strong {
  overflow-wrap: anywhere;
}
small {
  display: block;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
footer {
  justify-content: space-between;
  margin-top: 16px;
}
@media (max-width: 600px) {
  .recycle {
    padding: 12px;
  }
  .toolbar .el-input {
    max-width: none;
  }
  footer {
    overflow: auto;
  }
}
</style>
