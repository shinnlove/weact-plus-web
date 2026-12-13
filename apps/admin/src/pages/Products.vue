<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox, type TableInstance } from 'element-plus'
import { ChevronDown, Download, Plus, Search } from '@lucide/vue'
import type { MerchantApi, Product, Profile, Store } from '@weact/api'
import ProductEditor from './ProductEditor.vue'

const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const route = useRoute()
const router = useRouter()
const canWrite = computed(() => props.profile.permissions.includes('product:write'))
const canAuthorize = computed(() => props.profile.permissions.includes('product:authorize'))
const canAllocate = computed(() => props.profile.permissions.includes('movement:create'))

const products = ref<Product[]>([])
const loading = ref(false)
const error = ref('')
const table = ref<TableInstance>()
const selection = ref<Product[]>([])
const page = ref(1)
const pageSize = ref(6)
const searchText = ref('')
const keyword = ref('')
const category = ref('')
const stockFilter = ref('')
const status = ref('all')
const lowLimit = 10
const categories = computed(() => [...new Set(products.value.map((p) => p.category))])
const totalStock = (p: Product) => p.skus.reduce((sum, sku) => sum + sku.stock, 0)
const price = (value: number) => '¥ ' + value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
const message = (e: unknown) => (e instanceof Error ? e.message : '请求失败，请稍后再试')

const matching = computed(() => {
  const query = keyword.value.trim().toLowerCase()
  return products.value.filter((p) => {
    if (query && ![p.name, p.code].some((s) => s.toLowerCase().includes(query))) return false
    if (category.value && category.value !== p.category) return false
    const stock = totalStock(p)
    if (stockFilter.value === 'low') return stock <= lowLimit
    if (stockFilter.value === 'normal') return stock > lowLimit
    if (stockFilter.value === 'empty') return stock === 0
    return true
  })
})
const tabs = computed(() => {
  const all = matching.value.length
  const active = matching.value.filter((p) => p.active).length
  return [
    { key: 'all', label: '全部商品', count: all },
    { key: 'active', label: '在售', count: active },
    { key: 'inactive', label: '已下架', count: all - active },
  ]
})
const filtered = computed(() =>
  matching.value.filter((p) => status.value === 'all' || p.active === (status.value === 'active')),
)
const visibleRows = computed(() =>
  filtered.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value),
)

function firstPage() {
  page.value = 1
  table.value?.clearSelection()
}
watch([category, stockFilter, keyword, status, pageSize], firstPage)
watch(
  () => filtered.value.length,
  (count) => {
    page.value = Math.min(page.value, Math.max(1, Math.ceil(count / pageSize.value)))
  },
)
function search() {
  keyword.value = searchText.value
  firstPage()
}
function reset() {
  searchText.value = keyword.value = category.value = stockFilter.value = ''
  status.value = 'all'
  firstPage()
}
function clearQuery(field: string) {
  if (field in route.query) {
    const query = { ...route.query }
    delete query[field]
    void router.replace({ query })
  }
}
watch(
  () => route.query.low,
  (value) => {
    if (value === '1') stockFilter.value = 'low'
    else if (stockFilter.value === 'low') stockFilter.value = ''
  },
  { immediate: true },
)
watch(
  () => route.query.status,
  (value) => {
    status.value = value === 'active' || value === 'inactive' ? value : 'all'
  },
  { immediate: true },
)
watch([status, stockFilter], ([state, stock]) => {
  // Clear dashboard filters in one navigation when resetting the page.
  const query = { ...route.query }
  if (stock !== 'low') delete query.low
  if ('status' in query && state !== 'all') query.status = state
  else delete query.status
  if (query.low !== route.query.low || query.status !== route.query.status) {
    void router.replace({ query })
  }
})

const detail = ref<Product>()
const editor = ref<{ product?: Product }>()
const changingId = ref('')
function showLinkedProduct() {
  const id = route.query.productId
  if (typeof id !== 'string' || !id || loading.value || error.value) return
  detail.value = products.value.find((p) => p.id === id)
  if (!detail.value) {
    ElMessage.warning('未找到该商品，请刷新列表后重试')
    clearQuery('productId')
  }
}
watch(() => route.query.productId, showLinkedProduct)
function closeDetail() {
  detail.value = undefined
  clearQuery('productId')
}
async function load() {
  loading.value = true
  error.value = ''
  try {
    products.value = await props.api.products()
  } catch (e) {
    error.value = message(e)
  } finally {
    loading.value = false
  }
  showLinkedProduct()
}
onMounted(load)

function applyProduct(product: Product) {
  const index = products.value.findIndex((p) => p.id === product.id)
  if (index < 0) {
    reset()
    products.value.unshift(product)
  } else {
    products.value[index] = product
  }
  if (detail.value?.id === product.id) detail.value = product
  table.value?.clearSelection()
}
function allocate(product: Product) {
  if (canAllocate.value) void router.push({ path: '/allocate', query: { productId: product.id } })
}
async function toggleActive(product: Product) {
  if (!canWrite.value || changingId.value) return
  const action = product.active ? '下架' : '上架'
  try {
    await ElMessageBox.confirm('确认' + action + '「' + product.name + '」吗？', action + '商品', {
      confirmButtonText: '确认' + action,
      cancelButtonText: '取消',
      type: 'warning',
    })
  } catch {
    return
  }
  changingId.value = product.id
  try {
    applyProduct(await props.api.setActive(product.id, !product.active))
    ElMessage.success('商品已' + action)
  } catch (e) {
    ElMessage.error(message(e))
  } finally {
    changingId.value = ''
  }
}

const authorizing = ref<Product>()
const stores = ref<Store[]>([])
const storeIds = ref<string[]>([])
const storesLoading = ref(false)
const storesError = ref('')
const saving = ref(false)

async function openAuthorization(product: Product) {
  if (!canAuthorize.value || storesLoading.value) return
  authorizing.value = product
  storeIds.value = [...(product.authorizedStoreIds ?? [])]
  storesLoading.value = true
  storesError.value = ''
  try {
    stores.value = await props.api.stores()
  } catch (e) {
    storesError.value = message(e)
  } finally {
    storesLoading.value = false
  }
}
async function saveAuthorization() {
  if (
    !canAuthorize.value ||
    !authorizing.value ||
    saving.value ||
    storesError.value ||
    storesLoading.value
  )
    return
  saving.value = true
  try {
    applyProduct(await props.api.authorize(authorizing.value.id, [...storeIds.value]))
    ElMessage.success('已更新分店销售授权')
    authorizing.value = undefined
  } catch (e) {
    ElMessage.error(message(e))
  } finally {
    saving.value = false
  }
}

function exportCsv() {
  const items = selection.value.length ? selection.value : filtered.value
  if (!items.length) return
  const rows: (string | number)[][] = [
    [
      '货号',
      '商品名称',
      '分类',
      '零售价',
      '状态',
      '已授权分店数',
      '规格编码',
      '颜色',
      '尺码',
      '云库可用',
      '在途数量',
    ],
  ]
  for (const p of items) {
    for (const sku of p.skus) {
      rows.push([
        p.code,
        p.name,
        p.category,
        p.price,
        p.active ? '在售' : '已下架',
        p.authorizedStoreIds?.length ?? 0,
        sku.id,
        sku.color,
        sku.size,
        sku.stock,
        sku.transit,
      ])
    }
  }
  const cell = (value: string | number) => {
    const text = String(value).replace(/"/g, '""')
    // Keep spreadsheet software from interpreting user-entered names as formulas.
    return '"' + (/^\s*[=+@-]/.test(text) ? "'" : '') + text + '"'
  }
  const csv = rows.map((row) => row.map(cell).join(',')).join('\r\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }))
  link.download = '云总店商品-' + new Date().toISOString().slice(0, 10) + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
</script>

<template>
  <section class="products">
    <header class="page-head">
      <div class="title">
        <h1>商品列表</h1>
        <p>全品牌商品与云总库库存</p>
      </div>
      <div class="actions">
        <el-button :disabled="!filtered.length" @click="exportCsv">
          <Download :size="16" />{{
            selection.length ? '导出选中 (' + selection.length + ')' : '导出 CSV'
          }}
        </el-button>
        <el-button v-if="canWrite" type="primary" :disabled="loading || !!error" @click="editor = {}">
          <Plus :size="16" />新增商品
        </el-button>
      </div>
    </header>
    <div v-loading="loading" class="panel list-panel">
      <el-alert v-if="error" type="error" title="商品加载失败" :closable="false" show-icon>
        {{ error }} <el-button link type="primary" @click="load">重新加载</el-button>
      </el-alert>
      <template v-else>
        <nav class="tabs" aria-label="商品状态">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            :aria-pressed="status === tab.key"
            @click="status = tab.key"
          >
            {{ tab.label }} <span>{{ tab.count }}</span>
          </button>
        </nav>
        <form class="filters" @submit.prevent="search">
          <el-input
            v-model="searchText"
            clearable
            placeholder="输入商品名称或货号"
            aria-label="商品名称或货号"
            :prefix-icon="Search"
            @clear="keyword = ''"
          />
          <el-select v-model="category" clearable placeholder="全部分类" aria-label="商品分类">
            <el-option v-for="name in categories" :key="name" :value="name" :label="name" />
          </el-select>
          <el-select v-model="stockFilter" clearable placeholder="全部库存状态" aria-label="库存状态">
            <el-option value="normal" label="库存充足" />
            <el-option value="low" :label="'低库存（≤ ' + lowLimit + ' 件）'" />
            <el-option value="empty" label="已售罄" />
          </el-select>
          <div class="actions">
            <el-button type="primary" native-type="submit">查询</el-button>
            <el-button @click="reset">重置</el-button>
          </div>
        </form>

        <el-table ref="table" row-key="id" :data="visibleRows" @selection-change="selection = $event">
          <el-table-column type="selection" :reserve-selection="true" width="42" />
          <el-table-column label="商品 / 货号" min-width="202">
            <template #default="{ row }">
              <button class="product-identity" @click="detail = row">
                <img :src="row.image" alt="" />
                <span
                  ><strong>{{ row.name }}</strong
                  ><small>{{ row.code }}</small></span
                >
              </button>
            </template>
          </el-table-column>
          <el-table-column label="分类" prop="category" min-width="88" show-overflow-tooltip />
          <el-table-column label="零售价" min-width="108">
            <template #default="{ row }"
              ><b>{{ price(row.price) }}</b></template
            >
          </el-table-column>
          <el-table-column label="云库可用" min-width="92">
            <template #default="{ row }">
              <b :class="{ low: totalStock(row) <= lowLimit }">{{ totalStock(row).toLocaleString() }}</b>
            </template>
          </el-table-column>
          <el-table-column label="已授权分店" min-width="100">
            <template #default="{ row }">{{ row.authorizedStoreIds?.length ?? 0 }}</template>
          </el-table-column>
          <el-table-column label="状态" width="84">
            <template #default="{ row }">
              <el-tag
                :type="row.active ? 'success' : 'info'"
                effect="light"
                size="small"
                disable-transitions
              >
                {{ row.active ? '在售' : '已下架' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" fixed="right" :width="canAllocate ? 178 : 130">
            <template #default="{ row }">
              <div class="row-actions">
                <el-button
                  v-if="canWrite"
                  type="primary"
                  link
                  :disabled="changingId === row.id"
                  @click="editor = { product: row }"
                  >编辑</el-button
                >
                <el-button v-else type="primary" link @click="detail = row">详情</el-button>
                <el-button v-if="canAllocate" type="primary" link @click="allocate(row)">分拨</el-button>
                <el-dropdown v-if="canWrite || canAuthorize" trigger="click" placement="bottom-end">
                  <el-button type="primary" link :loading="changingId === row.id"
                    >更多<ChevronDown :size="14"
                  /></el-button>
                  <template #dropdown>
                    <el-dropdown-menu>
                      <el-dropdown-item v-if="canWrite" @click="detail = row">商品详情</el-dropdown-item>
                      <el-dropdown-item
                        v-if="canAuthorize"
                        :disabled="storesLoading"
                        @click="openAuthorization(row)"
                      >
                        授权分店
                      </el-dropdown-item>
                      <el-dropdown-item
                        v-if="canWrite"
                        divided
                        :disabled="!!changingId"
                        @click="toggleActive(row)"
                      >
                        {{ row.active ? '下架' : '上架' }}
                      </el-dropdown-item>
                    </el-dropdown-menu>
                  </template>
                </el-dropdown>
              </div>
            </template>
          </el-table-column>
          <template #empty>
            <el-empty
              v-if="!loading"
              :image-size="76"
              :description="products.length ? '没有符合条件的商品' : '暂无商品'"
            >
              <el-button v-if="products.length" @click="reset">清空筛选</el-button>
            </el-empty>
          </template>
        </el-table>
        <footer class="pagination">
          <span>共 {{ filtered.length }} 款商品</span>
          <el-pagination
            v-model:current-page="page"
            v-model:page-size="pageSize"
            :page-sizes="[6, 12, 24, 48]"
            :total="filtered.length"
            layout="sizes, prev, pager, next"
            :pager-count="5"
            background
          />
        </footer>
      </template>
    </div>

    <el-drawer :model-value="!!detail" title="商品详情" size="min(580px, 100vw)" @close="closeDetail">
      <template v-if="detail">
        <div class="summary">
          <img :src="detail.image" alt="" />
          <div>
            <h3>{{ detail.name }}</h3>
            <p>{{ detail.code }} · {{ detail.category }} · {{ detail.active ? '在售' : '已下架' }}</p>
            <b>{{ price(detail.price) }}</b>
          </div>
        </div>
        <p v-if="detail.description" class="description">{{ detail.description }}</p>
        <div class="metrics">
          <span
            >云库可用 <b>{{ totalStock(detail) }}</b> 件</span
          >
          <span
            >已授权 <b>{{ detail.authorizedStoreIds?.length ?? 0 }}</b> 家分店</span
          >
        </div>
        <el-table :data="detail.skus">
          <el-table-column label="规格编码" prop="id" min-width="145" />
          <el-table-column label="颜色" prop="color" min-width="90" />
          <el-table-column label="尺码" prop="size" min-width="68" />
          <el-table-column label="云库可用" prop="stock" min-width="95" align="right" />
          <el-table-column label="在途" prop="transit" width="70" align="right" />
        </el-table>
      </template>
      <template #footer>
        <div v-if="detail" class="actions">
          <el-button v-if="canWrite" @click="editor = { product: detail }">编辑商品</el-button>
          <el-button v-if="canAuthorize" @click="openAuthorization(detail)">授权分店</el-button>
          <el-button v-if="canAllocate" type="primary" @click="allocate(detail)">分拨库存</el-button>
        </div>
      </template>
    </el-drawer>

    <el-dialog
      :model-value="!!authorizing"
      title="授权分店"
      width="min(480px, 94vw)"
      :show-close="!saving"
      :close-on-press-escape="!saving"
      :close-on-click-modal="false"
      @close="authorizing = undefined"
    >
      <div v-if="authorizing" v-loading="storesLoading" class="authorization">
        <div class="summary">
          <img :src="authorizing.image" alt="" />
          <div>
            <h3>{{ authorizing.name }}</h3>
            <p>{{ authorizing.code }}</p>
          </div>
        </div>
        <p>勾选可销售该商品的分店。授权变更不会调整库存，分拨需单独提交。</p>
        <el-alert v-if="storesError" type="error" :closable="false" :title="storesError">
          <el-button type="primary" link @click="openAuthorization(authorizing)">重新加载</el-button>
        </el-alert>
        <template v-else-if="!storesLoading">
          <el-checkbox-group v-if="stores.length" v-model="storeIds" :disabled="saving">
            <el-checkbox v-for="store in stores" :key="store.id" :value="store.id">
              {{ store.name }} <small>{{ store.region }}</small>
            </el-checkbox>
          </el-checkbox-group>
          <el-empty v-else description="暂无可授权分店" :image-size="72" />
        </template>
      </div>
      <template #footer>
        <el-button :disabled="saving" @click="authorizing = undefined">取消</el-button>
        <el-button
          type="primary"
          :disabled="storesLoading || !!storesError || !stores.length"
          :loading="saving"
          @click="saveAuthorization"
          >保存授权</el-button
        >
      </template>
    </el-dialog>

    <ProductEditor
      v-if="canWrite && editor"
      :api="api"
      :product="editor.product"
      :categories="categories"
      :products="products"
      @saved="applyProduct"
      @close="editor = undefined"
    />
  </section>
</template>

<style scoped>
.products {
  min-width: 0;
  --muted: #64748b;
}
.page-head,
.title,
.actions,
.row-actions,
.pagination,
.metrics,
.summary,
.product-identity,
.tabs {
  display: flex;
  align-items: center;
}
.page-head {
  flex-wrap: wrap;
  gap: 14px;
}
.title {
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px 17px;
}
.title h1,
.title p,
.summary h3 {
  margin: 0;
}
.title p {
  color: var(--muted);
}
.actions {
  justify-content: flex-end;
}
.actions .el-button {
  padding-inline: 20px;
}
.actions svg {
  margin-right: 7px;
}
.list-panel {
  padding: 0 20px;
  min-height: 160px;
}
.list-panel > .el-alert {
  margin: 20px 0;
}
.tabs {
  gap: 32px;
  margin: 0 -20px;
  padding: 0 20px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.tabs button,
.product-identity {
  padding: 0;
  background: transparent;
  color: inherit;
  border: none;
  font: inherit;
  cursor: pointer;
}
.tabs button {
  position: relative;
  height: 52px;
  color: var(--muted);
  font-size: 14px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.tabs button[aria-pressed='true'],
.tabs button:hover,
.product-identity:hover strong {
  color: var(--el-color-primary);
}
.tabs button[aria-pressed='true'] {
  font-weight: 600;
}
.tabs button[aria-pressed='true']::after {
  position: absolute;
  bottom: -1px;
  left: 0;
  width: 100%;
  height: 3px;
  background: var(--el-color-primary);
  border-radius: 3px;
  content: '';
}
.tabs span {
  margin-left: 4px;
}
.filters {
  display: grid;
  grid-template-columns: minmax(230px, 320px) minmax(145px, 180px) minmax(166px, 190px) max-content;
  gap: 12px;
  padding: 18px 0;
}
.product-identity {
  gap: 12px;
  text-align: left;
  width: 100%;
}
.product-identity img,
.summary img {
  object-fit: cover;
  flex-shrink: 0;
  border-radius: 8px;
  background: var(--el-fill-color-light);
}
.product-identity img {
  width: 48px;
  height: 48px;
}
.product-identity span {
  min-width: 0;
}
.product-identity strong,
.product-identity small {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.product-identity small,
.authorization small {
  font-size: 12px;
  color: #78879d;
}
.product-identity b,
.product-identity strong,
.list-panel b {
  color: var(--el-text-color-primary);
  font-weight: 600;
}
.list-panel .low {
  color: #be6405;
}
.list-panel :deep(.el-table .el-table__cell) {
  padding-block: 10px;
}
.list-panel :deep(.el-table th.el-table__cell) {
  font-size: 13px;
  padding-block: 7px;
  background-color: #f5f7fb;
  color: var(--muted);
}
.list-panel :deep(.el-tag) {
  border-color: transparent;
}
.row-actions {
  gap: 13px;
  white-space: nowrap;
}
.row-actions .el-button {
  margin: 0;
}
.pagination {
  flex-wrap: wrap;
  gap: 10px;
  justify-content: space-between;
  padding: 16px 0;
  color: var(--muted);
}
.summary {
  gap: 18px;
  overflow-wrap: anywhere;
}
.summary img {
  width: 84px;
  height: 84px;
}
.summary p,
.authorization p,
.description {
  color: var(--el-text-color-secondary);
  line-height: 1.65;
}
.summary p {
  margin: 5px 0;
}
.summary h3 {
  font-size: 17px;
}
.description {
  white-space: pre-line;
  overflow-wrap: anywhere;
}
.metrics {
  margin: 20px 0;
  padding: 16px;
  gap: 24px;
  border-radius: 8px;
  background: var(--el-fill-color-light);
}
.metrics b {
  color: var(--el-color-primary);
}
.authorization {
  min-height: 175px;
}
.authorization .summary img {
  width: 54px;
  height: 54px;
}
.authorization .el-checkbox-group {
  max-height: 36vh;
  overflow: auto;
}
.authorization .el-checkbox {
  display: flex;
  margin: 0;
  height: 42px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.authorization small {
  margin-left: 8px;
}
@media (max-width: 1120px) {
  .filters {
    grid-template-columns: 1fr 1fr;
  }
  .filters .actions {
    justify-content: flex-start;
  }
}
@media (max-width: 720px) {
  .list-panel {
    padding-inline: 12px;
  }
  .tabs {
    padding-inline: 12px;
    margin-inline: -12px;
    gap: 18px;
    overflow-x: auto;
  }
  .tabs button {
    font-size: 13px;
  }
  .filters {
    gap: 10px;
  }
  .filters > .el-input,
  .filters .actions {
    grid-column: 1 / -1;
  }
  /* A pinned action column would cover the product name on narrow screens. */
  .list-panel :deep(.el-table .el-table-fixed-column--right) {
    position: static;
  }
  .list-panel :deep(.el-table .el-table-fixed-column--right::before) {
    content: none;
  }
  .pagination {
    overflow-x: auto;
  }
  .pagination :deep(.el-pagination) {
    flex-wrap: wrap;
    row-gap: 12px;
  }
  .actions .el-button {
    padding-inline: 12px;
  }
}
</style>
