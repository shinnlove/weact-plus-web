<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Boxes, Download, PackageCheck, RefreshCw, Search, Truck, Upload, Warehouse } from '@lucide/vue'
import type { MerchantApi, Product, ProductTag, Profile, Sku, Store } from '@weact/api'
import BranchAccess from './catalog/BranchAccess.vue'
import ProductLinks from './catalog/ProductLinks.vue'
import CatalogBatch, { type CatalogTask } from './CatalogBatch.vue'
import StockReceipt from './StockReceipt.vue'
import { downloadCsv } from './importCsv'
import { loadCategories, workbooks, type Leaf } from './catalog/importSource'

const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const allowed = computed(
  () => props.profile.scope === 'admin' && props.profile.permissions.includes('product:erp'),
)
const canImport = computed(() => props.profile.permissions.includes('product:import'))
const canAuthorize = computed(() => props.profile.permissions.includes('product:authorize'))
const canMove = computed(() =>
  props.profile.permissions.some((p) => p === 'movement:create' || p === 'inventory:dispatch'),
)
const canReadTransit = computed(() =>
  props.profile.permissions.some((p) => p === 'allocate' || p === 'movement:read'),
)
const stores = ref<Store[]>([])
const locations = computed(() => [
  { id: 'cloud', name: '云总库' },
  { id: 'online', name: '线上商城' },
  ...stores.value,
])
const storeId = ref('cloud')
const storeName = computed(() => locations.value.find((item) => item.id === storeId.value)?.name ?? '')
const isBranch = computed(() => !['cloud', 'online'].includes(storeId.value))
const canReceive = computed(() => !isBranch.value && props.profile.permissions.includes('product:write'))
const exportsXls = computed(() => workbooks(props.profile, storeId.value))
const selected = ref<Product[]>([])
const publishing = ref<Product[]>([])
const category = ref('')
const leaves = ref<Leaf[]>([])
const assigning = ref(false)
const assignError = ref('')
const canAssign = computed(() => canReceive.value && storeId.value === 'cloud')

async function startAssignment() {
  if (!canAssign.value || assigning.value || !selected.value.length) return
  const kind = selected.value[0].kind ?? 'apparel'
  if (selected.value.some((p) => (p.kind ?? 'apparel') !== kind)) {
    ElMessage.warning('请按服装和普通商品分别选择分类')
    return
  }
  publishing.value = [...selected.value]
  category.value = ''
  leaves.value = []
  assigning.value = true
  assignError.value = ''
  try {
    leaves.value = (await loadCategories(props.api)).filter((c) => c.kind === kind)
    if (!leaves.value.length) assignError.value = '暂无对应的末级分类，请先在商品分类里添加。'
  } catch (e) {
    assignError.value = message(e)
  } finally {
    assigning.value = false
  }
}
async function assign() {
  if (
    !canAssign.value ||
    assigning.value ||
    assignError.value ||
    !publishing.value.length ||
    !leaves.value.some((c) => c.id === category.value)
  )
    return
  const ids = publishing.value.map((p) => p.id)
  assigning.value = true
  try {
    const saved = await props.api.batchProducts({ type: 'assign', ids, categoryId: category.value })
    if (ids.some((id) => !saved.some((p) => p.id === id && p.active && p.categoryId === category.value)))
      throw Error('未能确认全部商品的上架状态，请刷新台账核对。')
    publishing.value = []
    ElMessage.success('已归类并上架 ' + ids.length + ' 款商品')
    await load()
  } catch (e) {
    assignError.value = message(e)
  } finally {
    assigning.value = false
  }
}
const receipt = ref<{ product: Product; skuId?: string }>()
function receiptSaved() {
  receipt.value = undefined
  load()
}
const scopeHint = computed(() => {
  if (isBranch.value) return '仅显示该分店已获授权的商品及本店库存'
  if (storeId.value === 'online') return '线上商城独立记账，可用数量不含云总库及各分店库存'
  return '显示全品牌商品，可用数量不含各分店库存'
})
const loading = ref(false)
const exporting = ref(false)
const error = ref('')
const catalog = ref<Product[]>([])
const keyword = ref('')
const stockFilter = ref('')
const minSold = ref<number>()
const maxStock = ref<number>()
const receiptRows = (sku: Sku) => sku.receipts ?? (sku.lastReceipt ? [sku.lastReceipt] : [])
const receiptTotal = (sku: Sku) => receiptRows(sku).reduce((n, r) => n + r.quantity, 0)
const totalWarning = (p: Product) => p.warningThreshold > 0 && stock(p) <= p.warningThreshold
const sold = (p: Product) => p.skus.reduce((v, s) => v + (s.sold ?? 0), 0)
const cloud = ref(new Map<string, Sku>())
const online = ref(new Map<string, Sku>())
const key = (p: Product, s: Sku) => p.id + '|' + s.id
const skuMap = (items: Product[]) =>
  new Map(items.flatMap((p) => p.skus.map((s) => [key(p, s), s] as const)))
const tag = ref<ProductTag | ''>('')
const tags: Record<ProductTag, string> = { feature: '精选', new: '新品', preferential: '折扣' }
const page = ref(1)
const pageSize = 8
const format = (n: number) => n.toLocaleString('zh-CN')
const message = (e: unknown) => (e instanceof Error ? e.message : '暂时无法加载商品，请重试')
const stock = (p: Product) => p.skus.reduce((sum, s) => sum + s.stock, 0)
const transit = (p: Product) => p.skus.reduce((sum, s) => sum + s.transit, 0)
const warned = (p: Product, s: Sku) => p.warningThreshold > 0 && s.stock <= p.warningThreshold
const warningCount = (p: Product) => p.skus.filter((s) => warned(p, s)).length
const matching = computed(() => {
  const query = keyword.value.trim().toUpperCase()
  return catalog.value.filter((p) => {
    if (tag.value && !p.tags.includes(tag.value)) return false
    if (stockFilter.value === 'warning' && !warningCount(p)) return false
    if (stockFilter.value === 'total' && !totalWarning(p)) return false
    if (minSold.value != null && sold(p) < minSold.value) return false
    if (maxStock.value != null && stock(p) > maxStock.value) return false
    if (stockFilter.value === 'empty' && stock(p)) return false
    if (stockFilter.value === 'transit' && !transit(p)) return false
    if (!query) return true
    return [p.name, p.code, ...p.skus.flatMap((s) => [s.id, s.barcode ?? ''])].some((s) =>
      s.toUpperCase().includes(query),
    )
  })
})
const visible = computed(() => matching.value.slice((page.value - 1) * pageSize, page.value * pageSize))
function summarize(products: Product[]) {
  return products.reduce(
    (total, p) => {
      total.skus += p.skus.length
      total.available += stock(p)
      total.transit += transit(p)
      total.warnings += warningCount(p)
      return total
    },
    { skus: 0, available: 0, transit: 0, warnings: 0 },
  )
}
const totals = computed(() => summarize(matching.value))
const metrics = computed(() => [
  { label: '商品款数', value: matching.value.length, icon: Boxes },
  { label: 'SKU 数量', value: totals.value.skus, icon: Warehouse },
  { label: '可用数量', value: totals.value.available, icon: PackageCheck },
  { label: '在途数量', value: canReadTransit.value ? totals.value.transit : undefined, icon: Truck },
])
function reset() {
  keyword.value = ''
  stockFilter.value = ''
  minSold.value = undefined
  maxStock.value = undefined
  tag.value = ''
  page.value = 1
}
watch([keyword, tag, stockFilter, minSold, maxStock], () => (page.value = 1))
watch(storeId, () => {
  reset()
  load()
})
let requestId = 0
async function load() {
  if (!allowed.value) return
  const id = ++requestId
  loading.value = true
  error.value = ''
  selected.value = []
  catalog.value = []
  try {
    const [central, web, branches, local] = await Promise.all([
      props.api.erpProducts('cloud'),
      props.api.erpProducts('online'),
      canAuthorize.value ? props.api.stores() : [],
      isBranch.value ? props.api.erpProducts(storeId.value) : undefined,
    ])
    const products = local ?? (storeId.value === 'cloud' ? central : web)
    if (id !== requestId) return
    cloud.value = skuMap(central)
    online.value = skuMap(web)
    catalog.value = products
    stores.value = branches
    page.value = Math.max(1, Math.min(page.value, Math.ceil(matching.value.length / pageSize)))
  } catch (e) {
    if (id === requestId) error.value = message(e)
  } finally {
    if (id === requestId) loading.value = false
  }
}
onMounted(load)

const authorizing = ref<Product>()
const salesAvailable = computed(() => catalog.value.every((p) => p.skus.every((s) => s.sold != null)))
const linkProduct = ref<Product>()
const task = ref<CatalogTask>()
function authorizationSaved() {
  authorizing.value = undefined
  load()
}
function batchSaved() {
  task.value = undefined
  load()
}
function exportDetails() {
  if (!allowed.value || !matching.value.length) return
  const rows: (string | number)[][] = [
    [
      '库存范围',
      '商品编号',
      '商品名称',
      '商品分类',
      '状态',
      '标签',
      '性别',
      '质地',
      '重量（kg）',
      '吊牌价',
      '现售价',
      '单位',
      'SKU 编号',
      'SKU颜色',
      'SKU尺码',
      '条形码',
      '可用库存',
      '在途数量',
      'SKU 预警值',
      '预警状态',
      '授权分店',
      '已记录手动入库',
      '当前仓已售',
      '线上可用',
      '线上已售',
      '云总库可用',
      '云总库已售',
    ],
  ]
  for (const p of matching.value) {
    const names = stores.value.filter((s) => p.authorizedStoreIds?.includes(s.id)).map((s) => s.name)
    for (const s of p.skus) {
      rows.push([
        storeName.value,
        p.code,
        p.name,
        p.category,
        p.active ? '在售' : '已下架',
        p.tags.map((t) => tags[t]).join('、'),
        p.sex ?? '',
        p.material ?? '',
        p.weight ?? '',
        p.originalPrice ?? '',
        p.price,
        p.unit ?? '',
        s.id,
        s.color,
        s.size,
        s.barcode ?? '',
        s.stock,
        canReadTransit.value ? s.transit : '',
        p.warningThreshold,
        !p.warningThreshold ? '未开启' : warned(p, s) ? '预警' : '正常',
        names.join('、'),
        receiptRows(s).length ? receiptTotal(s) : '',
        s.sold ?? '',
        online.value.get(key(p, s))?.stock ?? '',
        online.value.get(key(p, s))?.sold ?? '',
        cloud.value.get(key(p, s))?.stock ?? '',
        cloud.value.get(key(p, s))?.sold ?? '',
      ])
    }
  }
  downloadCsv(storeName.value + '-SKU明细.csv', rows)
}
async function exportStores() {
  if (!allowed.value || exporting.value) return
  exporting.value = true
  try {
    const rows = await Promise.all(
      locations.value.map(async (item) => {
        const products = await props.api.erpProducts(item.id)
        const stats = summarize(products)
        return [
          item.name,
          products.length,
          stats.skus,
          stats.available,
          canReadTransit.value ? stats.transit : '',
          stats.warnings,
        ]
      }),
    )
    downloadCsv('全部库存点-库存汇总.csv', [
      ['库存范围', '商品款数', 'SKU 数量', '可用数量', '在途数量', '预警 SKU 数量'],
      ...rows,
    ])
  } catch (e) {
    ElMessage.error(message(e))
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <section class="erp">
    <header class="page-head">
      <div>
        <h1>ERP 商品台账</h1>
        <p>按库存范围核对商品、规格与在途数量</p>
      </div>
      <div v-if="allowed" class="actions">
        <a
          v-for="entry in exportsXls"
          :key="entry.href"
          class="el-button"
          :href="entry.href"
          :title="entry.description"
          ><Download :size="15" />{{ entry.title }}</a
        >
        <el-button
          :loading="exporting"
          :disabled="loading || !!error"
          title="按云总库、线上商城和各分店汇总全部商品"
          @click="exportStores"
        >
          <Download :size="15" />导出门店汇总
        </el-button>
        <el-button
          :disabled="!matching.length || loading"
          title="按当前筛选范围导出全部 SKU"
          @click="exportDetails"
        >
          <Download :size="15" />导出 SKU 明细
        </el-button>
        <el-button v-if="canImport" type="primary" @click="$router.push('/import')"
          ><Upload :size="15" />批量导入</el-button
        >
      </div>
    </header>
    <el-alert
      v-if="!allowed"
      type="warning"
      title="当前账号没有 ERP 商品台账权限"
      :closable="false"
      show-icon
    />
    <template v-else>
      <article class="panel summary">
        <div class="location">
          <strong>库存范围</strong>
          <el-select v-model="storeId" aria-label="库存范围" :disabled="loading" class="scope-select">
            <el-option v-for="item in locations" :key="item.id" :value="item.id" :label="item.name" />
          </el-select>
          <span>{{ scopeHint }}</span>
          <el-button link type="primary" :disabled="loading" @click="load"
            ><RefreshCw :size="15" />刷新</el-button
          >
        </div>
        <div class="metrics">
          <div v-for="item in metrics" :key="item.label" class="metric">
            <span class="icon"><component :is="item.icon" :size="20" /></span>
            <div>
              <span>{{ item.label }}</span><strong>{{
                loading || error || item.value == null ? '—' : format(item.value)
              }}</strong>
            </div>
          </div>
        </div>
      </article>
      <article v-loading="loading" class="panel ledger">
        <el-alert v-if="error" :title="error" type="error" show-icon :closable="false">
          <el-button type="primary" link @click="load">重新加载</el-button>
        </el-alert>
        <template v-else>
          <div class="filters">
            <el-input
              v-model="keyword"
              :prefix-icon="Search"
              clearable
              placeholder="商品名称、货号、SKU 或条形码"
              aria-label="检索商品"
            />
            <el-select v-model="tag" placeholder="全部标签" aria-label="商品标签" clearable>
              <el-option v-for="(label, key) in tags" :key="key" :label="label" :value="key" />
            </el-select>
            <el-select v-model="stockFilter" placeholder="全部库存状态" aria-label="库存状态" clearable>
              <el-option value="warning" label="库存预警" />
              <el-option value="total" label="整款库存预警" />
              <el-option value="empty" label="零库存" />
              <el-option v-if="canReadTransit" value="transit" label="有在途库存" />
            </el-select>
            <el-button @click="reset">重置</el-button>
          </div>
          <div class="limits">
            <label v-if="salesAvailable"
              >销售量至少
              <el-input-number
                aria-label="销售量至少"
                placeholder="不限"
                v-model="minSold"
                :controls="false"
                :min="0"
                :max="999999999"
                :precision="0"
            /></label>
            <label
              >可用量至多
              <el-input-number
                aria-label="可用量至多"
                placeholder="不限"
                v-model="maxStock"
                :controls="false"
                :min="0"
                :max="999999999"
                :precision="0"
            /></label>
            <small>库存预警按单个规格判断，整款预警按本仓合计判断。</small>
          </div>
          <div class="caption">
            <el-button
              v-if="canAssign"
              type="primary"
              plain
              :disabled="!selected.length || loading || assigning"
              @click="startAssignment"
              >归类并上架</el-button
            >
            <span
              >展开商品查看各 SKU 明细
              <template v-if="salesAvailable"
                >· 当前范围已售 {{ matching.reduce((n, p) => n + sold(p), 0) }} 件</template
              ></span
            >
            <span v-if="totals.warnings" class="warning">{{ totals.warnings }} 个 SKU 达到预警值</span>
          </div>
          <el-table
            :data="visible"
            row-key="id"
            empty-text="当前范围没有符合条件的商品"
            @selection-change="selected = $event"
          >
            <el-table-column v-if="canAssign" type="selection" width="42" />
            <el-table-column type="expand" width="40">
              <template #default="{ row }">
                <div class="detail">
                  <h3>
                    {{ storeName }} · {{ row.name }} <span>共 {{ row.skus.length }} 个 SKU</span>
                  </h3>
                  <table>
                    <thead>
                      <tr>
                        <th>SKU 编号</th>
                        <th>颜色</th>
                        <th>尺码</th>
                        <th>条形码</th>
                        <th>可用</th>
                        <th>当前已售</th>
                        <th>线上可用 / 售出</th>
                        <th>云总库可用 / 售出</th>
                        <th>在途</th>
                        <th>手动入库</th>
                        <th>预警值</th>
                        <th v-if="canReceive">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="sku in row.skus" :key="sku.id">
                        <td>{{ sku.id }}</td>
                        <td>{{ sku.color }}</td>
                        <td>{{ sku.size }}</td>
                        <td>{{ sku.barcode || '—' }}</td>
                        <td :class="{ warning: warned(row, sku) }">{{ sku.stock }} {{ row.unit }}</td>
                        <td>{{ sku.sold ?? '—' }}</td>
                        <td>
                          {{ online.get(key(row, sku))?.stock ?? '—' }} /
                          {{ online.get(key(row, sku))?.sold ?? '—' }}
                        </td>
                        <td>
                          {{ cloud.get(key(row, sku))?.stock ?? '—' }} /
                          {{ cloud.get(key(row, sku))?.sold ?? '—' }}
                        </td>
                        <td>{{ canReadTransit ? sku.transit : '—' }}</td>
                        <td>
                          <details v-if="receiptRows(sku).length">
                            <summary>共 {{ receiptTotal(sku) }} 件</summary>
                            <small v-for="r in receiptRows(sku)" :key="r.at"
                              >{{ new Date(r.at).toLocaleString('zh-CN') }} · {{ r.operator }} · +{{
                                r.quantity
                              }}
                              · {{ r.reason }}</small
                            >
                          </details>
                          <span v-else>—</span>
                        </td>
                        <td>{{ row.warningThreshold || '未开启' }}</td>
                        <td v-if="canReceive">
                          <el-button
                            link
                            type="primary"
                            @click="receipt = { product: row, skuId: sku.id }"
                            >本规格入库</el-button
                          >
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  <small v-if="row.receiptNotes !== false"
                    >手动入库只汇总当前库存点已留存的记录，不含期初库存与调拨。历史订单退款成功后扣减销量。</small
                  >
                  <div class="tools">
                    <el-button link type="primary" @click="linkProduct = row"
                      >商品链接与二维码</el-button
                    >
                    <el-button
                      v-if="profile.permissions.includes('product:write')"
                      link
                      type="primary"
                      @click="task = { action: 'warning', items: [row] }"
                      >设置预警</el-button
                    >
                    <el-button
                      v-if="profile.permissions.includes('product:write')"
                      link
                      type="primary"
                      @click="$router.push({ path: '/products', query: { productId: row.id } })"
                      >查看与编辑商品</el-button
                    >
                  </div>
                </div>
              </template>
            </el-table-column>
            <el-table-column label="商品 / 货号" min-width="216">
              <template #default="{ row }">
                <RouterLink
                  class="product"
                  :to="{ path: '/products', query: { productId: row.id } }"
                  title="查看云总库商品详情"
                >
                  <img v-if="row.image" :src="row.image" alt="" /><Boxes v-else :size="32" />
                  <span
                    ><strong>{{ row.name }}</strong
                    ><small>{{ row.code }}</small
                    ><small>{{ row.category }}</small></span
                  >
                </RouterLink>
              </template>
            </el-table-column>
            <el-table-column label="现售价" align="right" width="113">
              <template #default="{ row }">¥ {{ row.price.toFixed(2) }}</template>
            </el-table-column>
            <el-table-column label="状态" width="86" align="center">
              <template #default="{ row }">
                <el-tag :type="row.active ? 'success' : 'info'" size="small" effect="light">{{
                  row.active ? '在售' : '已下架'
                }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="SKU" align="right" width="72">
              <template #default="{ row }">{{ row.skus.length }}</template>
            </el-table-column>
            <el-table-column label="可用" align="right" width="106">
              <template #default="{ row }">
                <strong>{{ format(stock(row)) }}</strong>
                <small>已售 {{ salesAvailable ? sold(row) : '—' }}</small>
                <small v-if="warningCount(row)" class="warning">{{ warningCount(row) }} 项预警</small>
              </template>
            </el-table-column>
            <el-table-column label="在途" align="right" width="85">
              <template #default="{ row }">{{ canReadTransit ? format(transit(row)) : '—' }}</template>
            </el-table-column>
            <el-table-column label="授权分店" width="100" align="center">
              <template #default="{ row }">{{
                row.authorizedStoreIds ? row.authorizedStoreIds.length + ' 家' : '—'
              }}</template>
            </el-table-column>
            <el-table-column
              v-if="canAuthorize || canMove || canReceive"
              label="操作"
              :width="canReceive ? 201 : 155"
            >
              <template #default="{ row }">
                <el-button v-if="canReceive" type="primary" link @click="receipt = { product: row }"
                  >入库</el-button
                >
                <el-button v-if="canAuthorize" type="primary" link @click="authorizing = row"
                  >授权分店</el-button
                >
                <el-button
                  v-if="canMove"
                  type="primary"
                  link
                  :disabled="row.authorizedStoreIds?.length === 0"
                  :title="row.authorizedStoreIds?.length !== 0 ? '从云总库分拨' : '请先授权分店'"
                  @click="$router.push({ path: '/allocate', query: { productId: row.id } })"
                  >分拨</el-button
                >
              </template>
            </el-table-column>
          </el-table>
          <div class="pagination">
            <span>共 {{ matching.length }} 款商品</span>
            <el-pagination
              v-model:current-page="page"
              layout="prev, pager, next"
              :pager-count="5"
              :total="matching.length"
              :page-size="pageSize"
            />
          </div>
        </template>
      </article>
      <el-dialog
        v-if="publishing.length"
        :model-value="true"
        title="归类并上架"
        width="min(500px,94vw)"
        :close-on-click-modal="false"
        :show-close="!assigning"
        :close-on-press-escape="!assigning"
        @close="publishing = []"
      >
        <p>
          以下 {{ publishing.length }} 款商品将移入所选分类并立即在总店上架。分店销售资格和库存保持不变。
        </p>
        <ul>
          <li v-for="p in publishing" :key="p.id">{{ p.code }} · {{ p.name }}（{{ p.category }}）</li>
        </ul>
        <el-select
          v-model="category"
          aria-label="末级分类"
          placeholder="请选择末级分类"
          filterable
          :loading="assigning"
          :disabled="assigning || !!assignError"
        >
          <el-option v-for="item in leaves" :key="item.id" :value="item.id" :label="item.name" />
        </el-select>
        <el-alert v-if="assignError" :closable="false" type="error" :title="assignError" />
        <template #footer>
          <el-button :disabled="assigning" @click="publishing = []">取消</el-button>
          <el-button
            type="primary"
            :loading="assigning"
            :disabled="!category || !!assignError"
            @click="assign"
            >确认上架</el-button
          >
        </template>
      </el-dialog>
      <StockReceipt
        v-if="receipt && canReceive"
        :api="api"
        :product="receipt.product"
        :initial-sku-id="receipt.skuId"
        :store-id="storeId"
        @close="receipt = undefined"
        @saved="receiptSaved"
      />
      <BranchAccess
        v-if="authorizing && canAuthorize"
        :api="api"
        :items="[authorizing]"
        @close="authorizing = undefined"
        @saved="authorizationSaved"
      />
      <ProductLinks v-if="linkProduct" :product="linkProduct" @close="linkProduct = undefined" />
      <CatalogBatch v-if="task" :api="api" :task="task" @saved="batchSaved" @close="task = undefined" />
    </template>
  </section>
</template>

<style scoped>
.erp {
  container: ledger / inline-size;
}
.summary,
.ledger {
  padding: 20px 22px;
}
.summary {
  margin-bottom: 18px;
}
.actions,
.location,
.metric,
.caption,
.pagination,
.product {
  display: flex;
  align-items: center;
  gap: 12px;
}
.actions,
.location,
.pagination,
.caption {
  flex-wrap: wrap;
}
.actions .el-button {
  margin: 0;
}
.location {
  padding-bottom: 16px;
  border-bottom: 1px solid #edf0f5;
}
.location .scope-select {
  width: 185px;
}
.location .el-button {
  margin-left: auto;
}
.location span,
.metric span,
.caption,
.pagination span,
.hint,
h3 span {
  color: #63738c;
  font-size: 13px;
  font-weight: 400;
}
.metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  row-gap: 16px;
  margin-top: 20px;
}
.metric {
  padding-left: 12%;
  min-width: 0;
}
.metric + .metric {
  border-left: 1px solid #e5eaf2;
}
.metric:first-child {
  padding-left: 4px;
}
.metric .icon {
  width: 42px;
  height: 42px;
  color: var(--accent);
  background: var(--soft);
  display: grid;
  place-items: center;
  border-radius: 12px;
  flex: none;
}
.metric strong {
  display: block;
  font-size: 24px;
  margin-top: 3px;
  overflow-wrap: anywhere;
}
.filters {
  display: grid;
  grid-template-columns: minmax(240px, 340px) minmax(120px, 160px) minmax(150px, 175px) max-content;
  gap: 12px;
}
.caption,
.pagination {
  justify-content: space-between;
  margin-top: 16px;
}
.caption {
  margin-bottom: 12px;
}
.product {
  text-decoration: none;
  color: inherit;
  padding: 5px 0;
  line-height: 1.45;
  overflow-wrap: anywhere;
  word-break: normal;
}
.product:hover {
  color: var(--accent);
}
.product img {
  width: 46px;
  height: 48px;
  flex: none;
  object-fit: cover;
  border-radius: 7px;
  background: #f0f3f9;
}
small {
  display: block;
  margin-top: 3px;
  font-size: 12px;
  color: #63738c;
}
.warning {
  color: #bd540b;
}
.detail {
  background: #f7f9fc;
  padding: 16px 24px;
  font-size: 13px;
}
.limits {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 18px;
  margin-top: 12px;
  font-size: 13px;
}
.limits .el-input-number {
  width: 106px;
  margin-left: 6px;
}
summary {
  cursor: pointer;
  color: var(--el-color-primary);
}
.tools {
  margin-top: 15px;
}
.detail {
  overflow: auto;
}
.detail table {
  min-width: 790px;
  background: #fff;
  border-collapse: collapse;
  text-align: left;
  width: 100%;
}
.detail th,
.detail td {
  padding: 8px 12px;
  border-bottom: 1px solid #edf0f5;
  overflow-wrap: anywhere;
  max-width: 180px;
}
.detail th {
  color: #586985;
  font-weight: 500;
}
.ledger :deep(.el-table__expanded-cell) {
  padding: 0;
}
h3 {
  font-size: 15px;
  margin-bottom: 12px;
  color: #203049;
}
h3 span {
  margin-left: 8px;
}
.hint {
  line-height: 1.7;
  margin-bottom: 12px;
}
.el-checkbox-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 14px;
}
@container ledger (max-width:810px) {
  .metric {
    padding-left: 8%;
    gap: 8px;
  }
  .metric strong {
    font-size: 20px;
  }
  .metric .icon {
    width: 32px;
    height: 32px;
  }
  .filters {
    grid-template-columns: minmax(120px, 1fr) minmax(135px, 1fr) max-content;
  }
  .filters .el-input {
    grid-column: 1/-1;
  }
  .location span {
    order: 4;
    width: 100%;
  }
}
@container ledger (max-width:600px) {
  .panel {
    padding: 15px 12px;
  }
  .metrics,
  .filters {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .actions {
    gap: 8px;
  }
  .actions .el-button {
    padding: 0 10px;
    font-size: 13px;
  }
  .metric:nth-child(odd) {
    padding-left: 0;
    border: none;
  }
  .filters .el-button {
    grid-column: 1/-1;
  }
  .location .scope-select {
    width: 145px;
  }
  .metric strong {
    font-size: 18px;
  }
}
</style>
