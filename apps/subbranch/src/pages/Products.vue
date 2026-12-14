<script setup lang="ts">
import { visibleCategories } from '@weact/api'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ArrowLeftRight, Download, Search } from '@lucide/vue'
import type { MerchantApi, Product, Profile } from '@weact/api'
import {
  available,
  downloadInventory,
  errorText,
  lowStock,
  matchesInventory,
  price,
  saleState,
  transit,
} from './inventory'

const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const route = useRoute()
const router = useRouter()
const products = ref<Product[]>([])
const loading = ref(false)
const failure = ref('')
const selected = ref<Product[]>([])
const changing = ref('')
const tab = ref('全部商品')
const keyword = ref('')
const category = ref('')
const stock = ref('')
const page = ref(1)
const pageSize = ref(6)
const detailId = ref('')
const focused = computed(() => products.value.find((p) => p.id === detailId.value))
const writable = computed(() => props.profile.permissions.includes('product:write'))
const transferable = computed(() => props.profile.permissions.includes('movement:create'))
const categories = computed(() => visibleCategories(products.value))
const tabs = computed(() =>
  ['全部商品', '在售', '缺货', '已下架'].map((label, index) => ({
    label,
    count: index ? products.value.filter((p) => saleState(p) === label).length : products.value.length,
  })),
)

const filtered = computed(() => {
  const term = keyword.value.trim().toLowerCase()
  return products.value.filter((p) => {
    if (tab.value !== '全部商品' && tab.value !== saleState(p)) return false
    if (!matchesInventory(p, term)) return false
    if (category.value && p.category !== category.value) return false
    if (stock.value === 'normal') return p.warningThreshold > 0 && !lowStock(p)
    if (stock.value === 'off') return !p.warningThreshold
    if (stock.value === 'empty') return !available(p)
    if (stock.value === 'low') return lowStock(p)
    if (stock.value === 'transit') return transit(p) > 0
    return true
  })
})
const visible = computed(() =>
  filtered.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value),
)

watch([tab, keyword, category, stock, pageSize], () => {
  page.value = 1
})
watch(filtered, (list) => {
  page.value = Math.min(page.value, Math.max(1, Math.ceil(list.length / pageSize.value)))
})

function useRouteFilters() {
  stock.value = route.query.low === '1' ? 'low' : ''
  tab.value = route.query.status === 'inactive' ? '已下架' : '全部商品'
  keyword.value = ''
  category.value = ''
  if (typeof route.query.productId === 'string') {
    const match = products.value.find((p) => p.id === route.query.productId)
    if (match) detailId.value = match.id
    else if (!loading.value && !failure.value) ElMessage.warning('本店未找到该商品')
  }
}
function reset() {
  page.value = 1
  keyword.value = ''
  category.value = ''
  stock.value = ''
  tab.value = '全部商品'
  if (route.query.low || route.query.productId || route.query.status)
    router.replace({ path: route.path })
}
function closeDetail() {
  detailId.value = ''
  if (route.query.productId) {
    const query = { ...route.query }
    delete query.productId
    router.replace({ path: route.path, query })
  }
}
watch([() => route.query.low, () => route.query.status], useRouteFilters)
watch(
  () => route.query.productId,
  (id) => {
    if (id) useRouteFilters()
    else detailId.value = ''
  },
)
async function load() {
  loading.value = true
  failure.value = ''
  try {
    products.value = await props.api.products()
    loading.value = false
    useRouteFilters()
  } catch (err) {
    failure.value = errorText(err)
  } finally {
    loading.value = false
  }
}
onMounted(load)

function transfer(p?: Product) {
  router.push({ path: '/transfer', query: p ? { productId: p.id } : {} })
}

async function toggle(p: Product) {
  if (!writable.value || changing.value) return
  const verb = p.active ? '下架' : '上架'
  try {
    await ElMessageBox.confirm(
      '确定在' + props.profile.storeName + verb + '「' + p.name + '」？',
      verb + '商品',
      { confirmButtonText: '确认' + verb, cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  changing.value = p.id
  try {
    const saved = await props.api.setActive(p.id, !p.active)
    products.value = products.value.map((item) => (item.id === p.id ? saved : item))
    ElMessage.success(p.name + '已' + verb)
  } catch (err) {
    ElMessage.error(errorText(err))
  } finally {
    changing.value = ''
  }
}
</script>

<template>
  <header class="page-head">
    <div class="title">
      <h1>本店商品</h1>
      <p>{{ profile.storeName }}可经营的商品</p>
    </div>
    <div class="actions">
      <el-button
        :disabled="!filtered.length"
        @click="downloadInventory(profile.storeName, selected.length ? selected : filtered)"
      >
        <Download :size="15" />{{ selected.length ? '导出选中（' + selected.length + '）' : '导出库存' }}
      </el-button>
      <el-button
        v-if="transferable"
        type="primary"
        :disabled="loading || !products.length"
        @click="transfer()"
      >
        <ArrowLeftRight :size="15" />发起调拨
      </el-button>
    </div>
  </header>
  <section v-loading="loading" class="panel products">
    <div v-if="failure" class="retry">
      <el-alert type="error" :title="failure" show-icon :closable="false" />
      <el-button @click="load">重新加载</el-button>
    </div>
    <template v-else>
      <el-tabs v-model="tab">
        <el-tab-pane v-for="t in tabs" :key="t.label" :name="t.label">
          <template #label
            >{{ t.label }}<span class="counter">{{ t.count }}</span></template
          >
        </el-tab-pane>
      </el-tabs>
      <div class="filters">
        <el-input
          v-model="keyword"
          :prefix-icon="Search"
          clearable
          placeholder="输入商品名称或货号、规格编码、条形码"
          aria-label="商品名称或货号"
        />
        <el-select v-model="category" placeholder="全部分类" clearable aria-label="商品分类">
          <el-option v-for="name in categories" :key="name" :label="name" :value="name" />
        </el-select>
        <el-select v-model="stock" placeholder="全部库存状态" clearable aria-label="库存状态">
          <el-option label="高于预警值" value="normal" />
          <el-option label="低库存（按本款预警值）" value="low" /><el-option
            label="预警未开启"
            value="off"
          />
          <el-option label="无可用库存" value="empty" />
          <el-option label="有在途库存" value="transit" />
        </el-select>
        <el-button @click="reset">重置</el-button>
      </div>
      <el-table
        :data="visible"
        row-key="id"
        empty-text="没有符合条件的商品"
        @selection-change="selected = $event"
      >
        <el-table-column type="selection" width="40" />
        <el-table-column label="商品 / 货号" min-width="208">
          <template #default="{ row }">
            <button class="item" type="button" @click="detailId = row.id">
              <img :src="row.image" alt="" /><span
                >{{ row.name }}<small>{{ row.code }}</small></span
              >
            </button>
          </template>
        </el-table-column>
        <el-table-column label="分类" prop="category" min-width="96" />
        <el-table-column label="本店售价" min-width="106">
          <template #default="{ row }"
            ><b>{{ price(row.price) }}</b></template
          >
        </el-table-column>
        <el-table-column label="本店可用" min-width="96">
          <template #default="{ row }"
            ><b :class="{ zero: !available(row), low: available(row) && lowStock(row) }">{{
              available(row)
            }}</b></template
          >
        </el-table-column>
        <el-table-column label="在途" min-width="68">
          <template #default="{ row }">{{ transit(row) }}</template>
        </el-table-column>
        <el-table-column label="状态" min-width="86">
          <template #default="{ row }">
            <el-tag
              size="small"
              effect="light"
              :type="!row.active ? 'info' : available(row) ? 'success' : 'danger'"
              >{{ saleState(row) }}</el-tag
            >
          </template>
        </el-table-column>
        <el-table-column
          label="操作"
          fixed="right"
          :width="76 + (transferable ? 48 : 0) + (writable ? 50 : 0)"
        >
          <template #default="{ row }">
            <el-button link type="primary" @click="detailId = row.id">库存</el-button>
            <el-button
              v-if="transferable"
              link
              type="primary"
              :disabled="!available(row)"
              @click="transfer(row)"
              >调拨</el-button
            >
            <el-button
              v-if="writable"
              link
              type="primary"
              :loading="changing === row.id"
              :disabled="!!changing"
              @click="toggle(row)"
            >
              {{ row.active ? '下架' : '上架' }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>
      <footer class="pager">
        <span>共 {{ filtered.length }} 款商品</span>
        <el-pagination
          v-model:current-page="page"
          v-model:page-size="pageSize"
          :total="filtered.length"
          :page-sizes="[6, 12, 24, 48]"
          :pager-count="5"
          layout="sizes, prev, pager, next"
        />
      </footer>
    </template>
  </section>
  <el-drawer :model-value="!!focused" title="本店库存" size="min(680px, 100vw)" @close="closeDetail">
    <template v-if="focused">
      <div class="item featured">
        <img :src="focused.image" alt="" />
        <span
          >{{ focused.name
          }}<small>{{ focused.code }} · {{ focused.category }} · {{ saleState(focused) }}</small></span
        >
        <b>{{ price(focused.price) }}</b>
      </div>
      <p class="desc">{{ focused.description }}</p>
      <div class="totals">
        本店可用 <b>{{ available(focused) }} {{ focused.unit || '件' }}</b> 在途
        <b>{{ transit(focused) }} {{ focused.unit || '件' }}</b> 本店已售
        <b
          >{{ focused.skus.reduce((count, s) => count + (s.sold ?? 0), 0) }}
          {{ focused.unit || '件' }}</b
        >
      </div>
      <p class="desc" v-if="focused.warningThreshold">
        本店整款预警值 {{ focused.warningThreshold }} {{ focused.unit || '件' }} ·
        {{ lowStock(focused) ? '已达到预警值' : '库存高于预警值' }}
      </p>
      <p class="desc" v-else>本店未开启此款库存预警</p>
      <el-table :data="focused.skus" empty-text="暂无规格">
        <el-table-column label="规格编码" prop="id" min-width="148" />
        <el-table-column label="颜色" prop="color" min-width="86" />
        <el-table-column
          :label="focused.kind === 'general' ? '规格' : '尺码'"
          prop="size"
          min-width="72"
        />
        <el-table-column label="可用" prop="stock" width="62" align="right" />
        <el-table-column label="在途" prop="transit" width="62" align="right" />
        <el-table-column label="已售" width="62" align="right"
          ><template #default="{ row }">{{ row.sold ?? 0 }}</template></el-table-column
        >
        <el-table-column
          v-if="focused.skus.some((s) => s.barcode)"
          label="条形码"
          prop="barcode"
          min-width="136"
        />
      </el-table>
      <h3>门店销售规则</h3>
      <p class="desc">
        {{
          focused.delivery === 'pickup'
            ? '仅限到店自提'
            : focused.postage === 'template'
              ? '快递按运费模板计费，也可到店自提'
              : '快递免邮，也可到店自提'
        }}　·　{{
          focused.rewardPoints
            ? '每' + (focused.unit || '件') + '返 ' + focused.rewardPoints + ' 分'
            : '不返积分'
        }}
      </p>
      <div v-if="focused.images && focused.images.length > 1" class="gallery">
        <el-image
          v-for="(url, index) in focused.images"
          :key="index"
          :src="url"
          :preview-src-list="focused.images"
          :initial-index="index"
          preview-teleported
          fit="contain"
          :alt="focused.name + ' 图片 ' + (index + 1)"
        />
      </div>
      <div v-if="focused.content?.length" class="article">
        <template v-for="(block, i) in focused.content" :key="i">
          <h4 v-if="block.type === 'heading'">{{ block.value }}</h4>
          <img v-else-if="block.type === 'image'" :src="block.value" alt="商品图文详情" />
          <p v-else>{{ block.value }}</p>
        </template>
      </div>
    </template>
    <template #footer>
      <div v-if="focused">
        <el-button @click="closeDetail">关闭</el-button>
        <el-button
          v-if="transferable"
          type="primary"
          :disabled="!available(focused)"
          @click="transfer(focused)"
          >发起调拨</el-button
        >
      </div>
    </template>
  </el-drawer>
</template>

<style scoped>
.products {
  padding: 0 22px;
  min-height: 170px;
}
.title,
.actions,
.item,
.filters,
.pager,
.retry,
.totals {
  display: flex;
  align-items: center;
}
.title,
.filters,
.retry {
  gap: 12px;
  flex-wrap: wrap;
}
.title p {
  margin: 0;
}
.actions svg {
  margin-right: 6px;
}
.products :deep(.el-tabs__header) {
  margin-bottom: 0;
}
.products :deep(.el-tabs__item) {
  height: 52px;
}
.products :deep(.el-tabs__nav-wrap:after) {
  height: 1px;
}
.counter {
  margin-left: 7px;
  font-variant-numeric: tabular-nums;
}
.filters {
  padding: 18px 0;
}
.filters .el-input {
  width: min(310px, 100%);
}
.filters .el-select {
  width: 178px;
}
.item {
  text-align: left;
  gap: 13px;
  font: inherit;
  font-weight: 600;
  color: var(--el-text-color-primary);
  padding: 0;
  border: none;
  background: transparent;
}
button.item {
  cursor: pointer;
}
button.item:hover {
  color: var(--el-color-primary);
}
.item img {
  flex: none;
  width: 46px;
  height: 46px;
  object-fit: cover;
  border-radius: 7px;
  background: #f4f6f8;
}
.item small {
  display: block;
  margin-top: 3px;
  color: #7787a2;
  font-size: 12px;
  font-weight: 400;
  line-height: 1.4;
}
.featured img {
  width: 64px;
  height: 64px;
}
.featured b {
  margin-left: auto;
}
.zero {
  color: var(--el-color-danger);
}
.low {
  color: #a76a0c;
}
.pager {
  justify-content: space-between;
  color: #697b94;
  font-size: 13px;
  flex-wrap: wrap;
  gap: 12px;
  padding: 18px 0;
  overflow: auto;
}
.desc {
  line-height: 1.7;
  color: #5e7087;
  font-size: 14px;
  margin: 18px 0;
}
.gallery {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}
.gallery .el-image {
  height: 98px;
  width: 82px;
  background: #f4f6f8;
  border-radius: 8px;
  cursor: zoom-in;
}
.article {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 14px;
  line-height: 1.75;
}
.article h4 {
  margin: 18px 0 5px;
}
.article img {
  max-width: 100%;
  height: auto;
}
.article p {
  margin: 0;
  color: #5e7087;
}
.totals {
  flex-wrap: wrap;
  gap: 10px;
  margin: 20px 0;
  font-size: 14px;
}
.totals b {
  color: var(--el-color-primary);
  margin-right: 22px;
}
.retry {
  padding: 22px 0;
}
@media (max-width: 700px) {
  .products {
    padding: 0 12px;
  }
  .title {
    gap: 4px;
  }
  .filters .el-select {
    flex: 1;
    min-width: 135px;
  }
}
</style>
