<script setup lang="ts">
import { deleteProduct } from './catalog/productSource'
import { editorProduct } from './catalog/productForm'
import { visibleCategories } from '@weact/api'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox, type TableInstance } from 'element-plus'
import { ChevronDown, Download, Plus, Search, Upload, X } from '@lucide/vue'
import type { MerchantApi, Product, Profile } from '@weact/api'
import CatalogBatch, { tags, isLow, lowSkus, type CatalogTask } from './CatalogBatch.vue'
import BranchAccess from './catalog/BranchAccess.vue'
import ProductLinks from './catalog/ProductLinks.vue'
import ProductEditor from './ProductEditor.vue'
import ProductDescription from './ProductDescription.vue'

const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const route = useRoute()
const router = useRouter()
const canWrite = computed(() => props.profile.permissions.includes('product:write'))
const canCreate = computed(
  () =>
    props.profile.permissions.includes('create') ||
    (props.profile.permissions.includes('product:write') &&
      !props.profile.permissions.includes('products')),
)
const managed = computed(() => props.profile.permissions.includes('products'))
const canRecycle = computed(() => props.profile.permissions.includes('product:recycle'))
const canImport = computed(() => props.profile.permissions.includes('product:import'))
const canAuthorize = computed(() => props.profile.permissions.includes('product:authorize'))
const canAllocate = computed(
  () =>
    props.profile.permissions.includes('movement:create') ||
    props.profile.permissions.includes('inventory:dispatch'),
)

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
const tagFilter = ref('')
const task = ref<CatalogTask>()
const labels = (p: Product) => p.tags.map((key) => ({ key, name: tags[key] }))
function batch(
  action: CatalogTask['action'],
  items: Product[] = selection.value,
  removeTag?: CatalogTask['removeTag'],
) {
  if (action === 'recycle' ? !canRecycle.value : !canWrite.value) return
  if (!items.length || items.length > 10) {
    ElMessage.warning('每次可操作 1 至 10 款商品')
    return
  }
  task.value = { action, items: [...items], removeTag }
}
function batchSaved(changes: Product[]) {
  const updates = new Map(changes.map((p) => [p.id, p]))
  if (task.value?.action === 'recycle') {
    const ids = new Set(task.value.items.map((item) => item.id))
    products.value = products.value.filter((p) => !ids.has(p.id))
    if (detail.value && ids.has(detail.value.id)) closeDetail()
  } else {
    products.value = products.value.map((p) => updates.get(p.id) ?? p)
    if (detail.value) detail.value = updates.get(detail.value.id) ?? detail.value
  }
  task.value = undefined
  table.value?.clearSelection()
}
const categories = computed(() => visibleCategories(products.value))
watch(categories, (options) => {
  if (category.value && !options.includes(category.value)) category.value = ''
})
const totalStock = (p: Product) => p.skus.reduce((sum, sku) => sum + sku.stock, 0)
const price = (value: number) => '¥ ' + value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
const message = (e: unknown) => (e instanceof Error ? e.message : '请求失败，请稍后再试')

const matching = computed(() => {
  const query = keyword.value.trim().toLowerCase()
  return products.value.filter((p) => {
    if (query && ![p.name, p.code].some((s) => s.toLowerCase().includes(query))) return false
    if (category.value && category.value !== p.category) return false
    if (tagFilter.value && !p.tags.some((key) => key === tagFilter.value)) return false
    if (stockFilter.value === 'low') return lowSkus(p).length > 0
    if (stockFilter.value === 'normal') return p.warningThreshold > 0 && !lowSkus(p).length
    if (stockFilter.value === 'off') return !p.warningThreshold
    if (stockFilter.value === 'empty') return totalStock(p) === 0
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
watch([category, tagFilter, stockFilter, keyword, status, pageSize], firstPage)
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
  tagFilter.value = ''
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
const detailImages = computed(() => {
  const p = detail.value
  if (!p) return []
  return p.images?.length ? p.images : [p.image]
})
const sold = computed(() => detail.value?.skus.reduce((n, sku) => n + (sku.sold ?? 0), 0) ?? 0)
const editor = ref<{ product?: Product }>()
const changingId = ref('')
async function showDetail(item: Product) {
  detail.value = item
  if (!managed.value) return
  const snapshot = detail.value
  try {
    const row = await editorProduct(item)
    if (detail.value === snapshot) detail.value = row
  } catch (e) {
    if (detail.value === snapshot) ElMessage.warning('图文详情未加载。' + message(e))
  }
}
function showLinkedProduct() {
  const id = route.query.productId
  if (typeof id !== 'string' || !id || loading.value || error.value) return
  const linked = products.value.find((p) => p.id === id)
  if (linked) void showDetail(linked)
  else detail.value = undefined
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
onMounted(async () => {
  if (route.path === '/create' && canCreate.value) editor.value = {}
  if (route.path !== '/create' || managed.value) await load()
})
watch(
  () => route.path,
  (path) => {
    if (path === '/create' && canCreate.value) editor.value = {}
  },
)
function closeEditor() {
  editor.value = undefined
  if (route.path === '/create') void router.replace(managed.value ? '/products' : '/dashboard')
}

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
async function removeItem(item: Product) {
  if (!managed.value || !canWrite.value || changingId.value) return
  if (
    !(await ElMessageBox.confirm(
      '将删除「' + item.name + '」及其规格和图片。删除后无法从此页面恢复。',
      '确认删除商品',
      { type: 'warning', confirmButtonText: '确认删除', cancelButtonText: '取消' },
    )
      .then(() => true)
      .catch(() => false))
  )
    return
  changingId.value = item.id
  try {
    await deleteProduct(item.id)
    await load()
    ElMessage.success('商品已删除')
  } catch (e) {
    ElMessage.error(message(e))
  } finally {
    changingId.value = ''
  }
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

async function editItem(item: Product) {
  try {
    editor.value = { product: managed.value ? await editorProduct(item) : item }
  } catch (e) {
    ElMessage.error(message(e))
  }
}
const linkProduct = ref<Product>()
const authorizing = ref<Product[]>([])
function openAuthorization(product: Product) {
  if (canAuthorize.value) authorizing.value = [product]
}
function authorizationSaved(products: Product[]) {
  products.forEach(applyProduct)
  authorizing.value = []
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
      '条形码',
      '标签',
      '规格预警值',
      '预警状态',
      '适用性别',
      '材质',
      '吊牌价',
      '重量（kg）',
      '单位',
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
        sku.barcode ?? '',
        p.tags.map((t) => tags[t]).join('、'),
        p.warningThreshold,
        p.warningThreshold ? (isLow(sku.stock, p.warningThreshold) ? '预警' : '正常') : '未开启',
        p.sex ?? '',
        p.material ?? '',
        p.originalPrice ?? '',
        p.weight ?? '',
        p.unit || '件',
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
        <p>{{ managed ? '全品牌商品与线上库存' : '全品牌商品与云总库库存' }}</p>
      </div>
      <div class="actions">
        <el-button
          v-if="profile.permissions.includes('category:write')"
          @click="router.push('/categories')"
          >商品分类</el-button
        >
        <el-button v-if="canImport" @click="router.push('/import')"
          ><Upload :size="16" />批量导入</el-button
        >
        <el-button :disabled="!filtered.length" @click="exportCsv">
          <Download :size="16" />{{
            selection.length ? '导出选中 (' + selection.length + ')' : '导出 CSV'
          }}
        </el-button>
        <el-button v-if="canCreate" type="primary" :disabled="loading || !!error" @click="editor = {}">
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
          <el-select v-model="tagFilter" clearable placeholder="全部标签" aria-label="商品标签">
            <el-option v-for="(name, key) in tags" :key="key" :label="name" :value="key" />
          </el-select>
          <el-select v-model="stockFilter" clearable placeholder="全部库存状态" aria-label="库存状态">
            <el-option value="low" label="规格库存预警" />
            <el-option value="normal" label="已开启 · 未触发" />
            <el-option value="off" label="预警未开启" />
            <el-option value="empty" label="已售罄" />
          </el-select>
          <div class="actions">
            <el-button type="primary" native-type="submit">查询</el-button>
            <el-button @click="reset">重置</el-button>
          </div>
        </form>

        <div v-if="selection.length" class="selection-bar" role="group" aria-label="处理选中商品">
          <b>已选 {{ selection.length }} 款</b>
          <el-button type="primary" link @click="table?.clearSelection()">清空选择</el-button>
          <el-button
            v-if="canAuthorize && selection.length > 1 && selection.length <= 10"
            size="small"
            @click="authorizing = [...selection]"
            >批量授权分店</el-button
          >
          <template v-if="selection.length > 10 && (canWrite || canRecycle)">
            <span>每批最多处理 10 款，导出不限数量</span>
          </template>
          <template v-else>
            <template v-if="canWrite">
              <el-button size="small" @click="batch('activate')">批量上架</el-button>
              <el-button size="small" @click="batch('deactivate')">批量下架</el-button>
              <el-button size="small" @click="batch('tag')">设置标签</el-button>
              <el-button size="small" @click="batch('warning')">库存预警</el-button>
            </template>
            <el-button v-if="canRecycle" size="small" type="danger" plain @click="batch('recycle')"
              >移入回收站</el-button
            >
          </template>
        </div>
        <el-table ref="table" row-key="id" :data="visibleRows" @selection-change="selection = $event">
          <el-table-column type="selection" :reserve-selection="true" width="42" />
          <el-table-column label="商品 / 货号" min-width="202">
            <template #default="{ row }">
              <div class="product-identity">
                <img v-if="row.image" :src="row.image" alt="" />
                <div class="labelled-product">
                  <button class="product-link" @click="showDetail(row)">
                    <strong>{{ row.name }}</strong><small>{{ row.code }}</small>
                  </button>
                  <div v-if="row.tags.length" class="marks">
                    <template v-for="label in labels(row)" :key="label.key">
                      <button
                        v-if="canWrite"
                        :class="label.key"
                        :aria-label="'移除' + label.name + '标签'"
                        :title="'移除' + label.name + '标签'"
                        @click="batch('tag', [row], label.key)"
                      >
                        {{ label.name }}<X :size="10" />
                      </button>
                      <span v-else :class="label.key">{{ label.name }}</span>
                    </template>
                  </div>
                </div>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="分类" prop="category" min-width="88" show-overflow-tooltip />
          <el-table-column label="零售价" min-width="108">
            <template #default="{ row }"
              ><b>{{ price(row.price) }}</b></template
            >
          </el-table-column>
          <el-table-column label="云库可用" min-width="108">
            <template #default="{ row }">
              <b :class="{ low: lowSkus(row).length }">{{ totalStock(row).toLocaleString() }}</b>
              <button v-if="lowSkus(row).length" class="low-link" @click="showDetail(row)">
                {{ lowSkus(row).length }} 个规格预警
              </button>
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
          <el-table-column
            label="操作"
            fixed="right"
            :width="canAllocate ? 164 : canWrite || canAuthorize || canRecycle ? 120 : 76"
          >
            <template #default="{ row }">
              <div class="row-actions">
                <el-button
                  v-if="canWrite"
                  type="primary"
                  link
                  :disabled="changingId === row.id"
                  @click="editItem(row)"
                  >编辑</el-button
                >
                <el-button v-else type="primary" link @click="showDetail(row)">详情</el-button>
                <el-button v-if="canAllocate" type="primary" link @click="allocate(row)">分拨</el-button>
                <el-dropdown
                  v-if="canWrite || canAuthorize || canRecycle"
                  trigger="click"
                  placement="bottom-end"
                >
                  <el-button type="primary" link :loading="changingId === row.id"
                    >更多<ChevronDown :size="14"
                  /></el-button>
                  <template #dropdown>
                    <el-dropdown-menu>
                      <el-dropdown-item @click="linkProduct = row">商品链接与二维码</el-dropdown-item>
                      <el-dropdown-item v-if="canWrite" @click="showDetail(row)"
                        >商品详情</el-dropdown-item
                      >
                      <el-dropdown-item v-if="canWrite" @click="batch('tag', [row])"
                        >商品标签</el-dropdown-item
                      >
                      <el-dropdown-item v-if="canWrite" @click="batch('warning', [row])"
                        >库存预警</el-dropdown-item
                      >
                      <el-dropdown-item v-if="canAuthorize" @click="openAuthorization(row)">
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
                      <el-dropdown-item v-if="managed && canWrite" @click="removeItem(row)"
                        ><span class="danger">删除商品</span></el-dropdown-item
                      >
                      <el-dropdown-item v-if="canRecycle" @click="batch('recycle', [row])">
                        <span class="danger">移入回收站</span>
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

    <CatalogBatch v-if="task" :api="api" :task="task" @saved="batchSaved" @close="task = undefined" />
    <el-drawer :model-value="!!detail" title="商品详情" size="min(810px, 100vw)" @close="closeDetail">
      <template v-if="detail">
        <div class="summary">
          <el-image
            class="cover"
            :src="detailImages[0]"
            alt="商品封面"
            fit="cover"
            :preview-src-list="detailImages"
            preview-teleported
          />
          <div>
            <h3>{{ detail.name }}</h3>
            <p>
              {{ detail.code }} · {{ detail.kind === 'general' ? '普通商品' : '服装' }} /
              {{ detail.category }} · {{ detail.active ? '在售' : '已下架' }}
            </p>
            <b>{{ price(detail.price) }}</b>
            <span v-if="detail.originalPrice != null" class="ticket"
              >吊牌价 {{ price(detail.originalPrice) }}</span
            >
            <div v-if="detail.tags.length" class="marks">
              <span v-for="label in labels(detail)" :key="label.key" :class="label.key">{{
                label.name
              }}</span>
            </div>
          </div>
        </div>
        <div v-if="detailImages.length > 1" class="gallery-strip">
          <el-image
            v-for="(src, i) in detailImages.slice(1)"
            :key="i"
            :src="src"
            fit="cover"
            :alt="'商品图片 ' + (i + 2)"
            :preview-src-list="detailImages"
            :initial-index="i + 1"
            preview-teleported
          />
        </div>
        <div class="attributes">
          <span>单位 · {{ detail.unit || '件' }}</span>
          <span v-if="detail.sex">适用性别 · {{ detail.sex }}</span>
          <span v-if="detail.material">材质 · {{ detail.material }}</span>
          <span v-if="detail.weight != null">重量 · {{ detail.weight }} kg</span>
        </div>
        <p v-if="detail.description" class="description">{{ detail.description }}</p>
        <div class="metrics">
          <span
            >已售 <b>{{ sold }}</b> {{ detail.unit || '件' }}</span
          >
          <span
            >云库可用 <b>{{ totalStock(detail) }}</b> {{ detail.unit || '件' }}</span
          >
          <span
            >已授权 <b>{{ detail.authorizedStoreIds?.length ?? 0 }}</b> 家分店</span
          >
        </div>
        <div class="warning-line">
          <strong>规格明细</strong>
          <span>{{
            detail.warningThreshold
              ? '预警值 ≤ ' + detail.warningThreshold + '，已触发 ' + lowSkus(detail).length + ' 个规格'
              : '库存预警未开启'
          }}</span>
          <el-button v-if="canWrite" link type="primary" @click="batch('warning', [detail])"
            >设置预警</el-button
          >
        </div>
        <el-table :data="detail.skus">
          <el-table-column label="规格编码" prop="id" min-width="142" show-overflow-tooltip />
          <el-table-column label="排序" prop="sortOrder" width="65" />
          <el-table-column label="颜色" prop="color" min-width="90" />
          <el-table-column
            :label="detail.kind === 'general' ? '规格' : '尺码'"
            prop="size"
            min-width="68"
          />
          <el-table-column label="已售" width="64" align="right">
            <template #default="{ row }">{{ row.sold ?? 0 }}</template>
          </el-table-column>
          <el-table-column label="云库可用" min-width="106" align="right">
            <template #default="{ row }">
              <span v-if="isLow(row.stock, detail.warningThreshold)" class="low"
                >预警 · {{ row.stock }}</span
              >
              <span v-else>{{ row.stock }}</span>
            </template>
          </el-table-column>
          <el-table-column label="在途" prop="transit" width="70" align="right" />
          <el-table-column
            v-if="detail.skus.some((s) => s.barcode)"
            label="条形码"
            prop="barcode"
            min-width="132"
          />
        </el-table>
        <ProductDescription :product="detail" />
      </template>
      <template #footer>
        <div v-if="detail" class="actions">
          <el-button @click="linkProduct = detail">商品链接与二维码</el-button>
          <el-button v-if="canWrite" @click="editItem(detail)">编辑商品</el-button>
          <el-button v-if="canAuthorize" @click="openAuthorization(detail)">授权分店</el-button>
          <el-button v-if="canAllocate" type="primary" @click="allocate(detail)">分拨库存</el-button>
        </div>
      </template>
    </el-drawer>

    <BranchAccess
      v-if="authorizing.length && canAuthorize"
      :api="api"
      :items="authorizing"
      @close="authorizing = []"
      @saved="authorizationSaved"
    />
    <ProductLinks v-if="linkProduct" :product="linkProduct" @close="linkProduct = undefined" />

    <ProductEditor
      v-if="(canWrite || canCreate) && editor"
      :api="api"
      :can-exchange="profile.permissions.includes('member:points')"
      :product="editor.product"
      :products="products"
      @saved="applyProduct"
      @close="closeEditor"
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
.product-link {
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
.product-link:hover strong {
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
  grid-template-columns:
    minmax(185px, 306px) minmax(110px, 152px) minmax(110px, 145px) minmax(146px, 178px)
    max-content;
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
.labelled-product {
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
.low {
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
  gap: 9px;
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
.product-link {
  width: 100%;
  display: block;
  text-align: left;
}
.marks,
.attributes,
.selection-bar,
.warning-line {
  display: flex;
  align-items: center;
  gap: 8px 12px;
  flex-wrap: wrap;
}
.selection-bar {
  background: var(--el-color-primary-light-9);
  padding: 10px 12px;
  border-radius: 6px;
  margin-bottom: 14px;
}
.selection-bar .el-button {
  margin: 0;
}
.marks {
  gap: 4px;
  margin-top: 3px;
}
.marks > * {
  display: inline-flex;
  align-items: center;
  font-size: 11px;
  line-height: 17px;
  padding: 0 4px;
  border-radius: 4px;
  border: 0;
  gap: 2px;
}
.marks .feature {
  color: #82521c;
  background: #fff1d8;
}
.marks .new {
  color: #106a60;
  background: #daf5ed;
}
.marks .preferential {
  color: #ac3e41;
  background: #fee8e6;
}
.marks button:hover {
  outline: 1px solid currentColor;
}
.danger {
  color: var(--el-color-danger);
}
.low-link {
  display: block;
  background: none;
  border: 0;
  padding: 0;
  font-size: 12px;
  color: #b05700;
}
.low-link:hover {
  text-decoration: underline;
}
.attributes {
  margin: 16px 0;
  overflow-wrap: anywhere;
}
.ticket,
.warning-line span {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.ticket {
  margin-left: 14px;
}
.warning-line {
  margin: 16px 0;
}
.warning-line .el-button {
  margin-left: auto;
}
.description {
  margin-top: 14px;
}
.actions,
.metrics {
  flex-wrap: wrap;
  row-gap: 8px;
}
.summary .cover,
.gallery-strip .el-image {
  flex: none;
  width: 90px;
  height: 90px;
  border-radius: 8px;
}
.gallery-strip .el-image {
  width: 64px;
  height: 64px;
}
.gallery-strip {
  display: flex;
  gap: 10px;
  margin-top: 12px;
  flex-wrap: wrap;
}
@media (max-width: 1120px) {
  .filters {
    grid-template-columns: 1fr 1fr;
  }
  .filters .actions {
    grid-column: 1 / -1;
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
  .filters > .el-input {
    grid-column: 1 / -1;
  }
  .filters .actions {
    grid-column: auto;
  }
  .page-head .actions {
    justify-content: flex-start;
    gap: 6px;
  }
  .page-head .actions .el-button {
    margin: 0;
    padding-inline: 9px;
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
