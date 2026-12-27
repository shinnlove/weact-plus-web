<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type {
  ScoreShelfAction,
  Redemption,
  MerchantApi,
  Profile,
  Product,
  MemberTier,
  ScoreStorage,
  ScoreRule,
} from '@weact/api'
import { Download, RefreshCw, Search } from '@lucide/vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { failureText, orderTime } from '@weact/ui/OrderList'
import { downloadCsv } from '@weact/ui/csv'

const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const demo = __WEACT_BACKEND__ !== 'api'
const ruleAccess = ['member:points', 'product:write'].every((p) => profile.permissions.includes(p))
const readable =
  profile.scope === 'admin' && (demo ? ruleAccess : profile.permissions.includes('points-products'))
const writable = readable && ruleAccess
const readOrders = profile.permissions.includes('redemption:read')
const orders = ref<Redemption[]>([])
const soldByProduct = computed(() => {
  const counts = new Map<string, number>()
  for (const order of orders.value) {
    if (order.status === 'cancelled' || order.storeId !== 'cloud') continue
    const key = order.productId
    counts.set(key, (counts.get(key) ?? 0) + (order.amount ?? 1))
  }
  return counts
})
function sold(product: Product) {
  return soldByProduct.value.get(product.id) ?? 0
}
const catalog = ref<Product[]>([])
const tiers = ref<MemberTier[]>([])
const keyword = ref('')
const status = ref(demo ? 'active' : 'all')
const level = ref(0)
const page = ref(1)
const size = 8
const loading = ref(false)
const error = ref('')
const target = ref<Product>()
const editing = ref(false)
const saving = ref(false)
const formError = ref('')
const draft = ref<{ tier: MemberTier; enabled: boolean; points: string; original?: ScoreRule }[]>([])
const stockDetails = ref<Record<string, ScoreStorage>>({})
async function expanded(row: Product, rows: Product[]) {
  if (!rows.some((p) => p.id === row.id)) return
  try {
    stockDetails.value[row.id] = await api.score.storage(row.id)
  } catch (e) {
    ElMessage.error(failureText(e))
  }
}
const selected = ref<Product[]>([])
const shelf = ref('all')
const activeShelf = (row: Product) =>
  row.score_onshelf === undefined ? !!row.exchangeEnabled : row.score_onshelf === 1
const shelfTime = (row: Product) =>
  row.score_onshelf_time && row.score_onshelf_time > 0
    ? orderTime(new Date(row.score_onshelf_time * 1000).toISOString())
    : ''
const shelfSaving = ref(false)
function select(rows: Product[]) {
  selected.value = rows
}
async function manage(action: ScoreShelfAction, rows: Product[]) {
  if (!writable || !rows.length || shelfSaving.value || saving.value) return
  const label = { publish: '上架积分商城', remove: '移出积分商城', deleteRules: '删除换购规则' }[action]
  if (action === 'publish' && rows.some((p) => !p.exchangeEnabled))
    return ElMessage.warning('请先为每件商品启用至少一个会员等级的换购规则')
  const consequence =
    action === 'deleteRules'
      ? '全部等级的换购规则将被删除，商城将不再允许换购。已有兑换单不变。'
      : action === 'remove'
        ? '保留各等级的换购规则，普通商品仍按原状态销售。'
        : '符合已启用等级规则的会员将能在商城查看可换购商品。'
  try {
    await ElMessageBox.confirm(
      rows.map((p) => p.name).join('、') + '，共 ' + rows.length + ' 件。' + consequence,
      label,
      {
        type: action === 'publish' ? 'info' : 'warning',
        confirmButtonText: '确认' + label,
        cancelButtonText: '取消',
      },
    )
  } catch {
    return
  }
  shelfSaving.value = true
  try {
    await api.scoreShelf(
      action,
      rows.map((p) => p.id),
    )
    ElMessage.success('已' + label + '，共 ' + rows.length + ' 件')
    selected.value = []
    await load()
  } catch (e) {
    ElMessage.error(failureText(e))
  } finally {
    shelfSaving.value = false
  }
}
const activeCount = computed(() => catalog.value.filter((p) => p.exchangeEnabled).length)
const stock = (p: Product) => p.skus.reduce((sum, s) => sum + s.stock, 0)
function rule(p: Product, n: number) {
  return p.exchangeRules?.find((r) => r.level === n && r.enabled)?.points ?? 0
}
const filtered = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  return catalog.value.filter(
    (p) =>
      (status.value === 'all' || !!p.exchangeEnabled === (status.value === 'active')) &&
      (shelf.value === 'all' || activeShelf(p) === (shelf.value === 'on')) &&
      (!level.value || rule(p, level.value)) &&
      [p.name, p.code, p.category].some((text) => text.toLowerCase().includes(q)),
  )
})
const shown = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
watch([keyword, level, status, shelf], () => {
  page.value = 1
})
watch(filtered, (rows) => {
  page.value = Math.min(page.value, Math.max(1, Math.ceil(rows.length / size)))
})
async function load() {
  if (!readable) return
  loading.value = true
  error.value = ''
  try {
    const [products, program, records] = await Promise.all([
      demo ? api.products() : api.score.catalog(profile.permissions.includes('products')),
      demo
        ? api.memberProgram()
        : {
            tiers: ([1, 2, 3] as const).map((level) => ({
              level,
              name: level + ' 级会员',
              minPoints: 0,
              benefit: '',
            })),
          },
      readOrders ? api.redemptions() : Promise.resolve([]),
    ])
    orders.value = records
    tiers.value = program.tiers
    catalog.value = products
    await Promise.all(
      Object.keys(stockDetails.value)
        .filter((id) => products.some((p) => p.id === id))
        .map(async (id) => {
          stockDetails.value[id] = await api.score.storage(id)
        }),
    )
  } catch (e) {
    error.value = failureText(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)

function exportList() {
  downloadCsv('积分商品.csv', [
    [
      '货号',
      '商品名称',
      '分类',
      '云库可用',
      ...(readOrders ? ['已兑换件数'] : []),
      '积分商城',
      '上架时间',
      '换购规则',
      ...tiers.value.map((t) => t.name + '所需积分'),
    ],
    ...filtered.value.map((p) => [
      p.code,
      p.name,
      p.category,
      stock(p),
      ...(readOrders ? [sold(p)] : []),
      activeShelf(p) ? '已上架' : '未上架',
      shelfTime(p),
      p.exchangeEnabled ? '已开启' : '未开启',
      ...tiers.value.map((t) => rule(p, t.level) || '—'),
    ]),
  ])
}
async function open(product: Product) {
  if (!writable || saving.value) return
  target.value = product
  formError.value = ''
  try {
    const detail = await api.score.storage(product.id)
    if (target.value.id !== product.id) return
    stockDetails.value[product.id] = detail
    draft.value = tiers.value.map((tier) => {
      const original = detail.scorearealist.find((r) => r.member_level === tier.level)
      return {
        tier,
        original,
        enabled: !!original?.is_use,
        points: original?.score_amount ? String(original.score_amount) : '',
      }
    })
    editing.value = true
  } catch (e) {
    ElMessage.error(failureText(e))
  }
}
const enabled = computed(() => draft.value.some((row) => row.enabled))
async function save() {
  const p = target.value
  if (!writable || !p || saving.value) return
  formError.value = ''
  if (draft.value.some((r) => r.enabled && !/^[1-9]\d{0,8}$/.test(r.points.trim()))) {
    formError.value = '请为每个已开启的等级填写 1 至 999999999 的整数积分'
    return
  }
  saving.value = true
  let count = 0
  try {
    const latest = await api.score.storage(p.id)
    for (const row of draft.value) {
      const current = latest.scorearealist.find((r) => r.member_level === row.tier.level)
      const old = row.original
      if (
        current?.rule_id !== old?.rule_id ||
        current?.is_use !== old?.is_use ||
        current?.score_amount !== old?.score_amount
      )
        throw new Error('规则已变更，请关闭后重新编辑')
    }
    for (const row of draft.value) {
      if (row.tier.removed) continue
      const old = row.original
      const is_use = row.enabled ? 1 : 0
      const score_amount = row.enabled ? Number(row.points) : 0
      if ((!old && !row.enabled) || (old && old.is_use === is_use && old.score_amount === score_amount))
        continue
      if (old) await api.score.change({ rule_id: old.rule_id, score_amount, is_use })
      else await api.score.save({ product_id: p.id, member_level: row.tier.level, score_amount, is_use })
      count++
    }
    editing.value = false
    ElMessage.success(enabled.value ? '已保存换购规则' : '已关闭积分换购')
    await load()
  } catch (e) {
    formError.value =
      (count ? '已保存 ' + count + ' 个等级。请关闭并重新编辑其余等级。' : '') + failureText(e)
    if (count) await load()
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <el-result v-if="!readable" icon="warning" title="暂无积分商品查看权限" />
  <section v-else>
    <header class="page-head">
      <div>
        <h1>积分商品</h1>
        <p v-if="writable">按会员等级设置换购门槛。积分商城独立上架，兑换扣减总部规格库存。</p>
        <p v-else>可查看换购门槛、积分商城上架状态及总部规格库存。</p>
      </div>
      <div>
        <el-button :icon="RefreshCw" :loading="loading" @click="load">刷新</el-button>
        <el-button
          :icon="Download"
          type="primary"
          :disabled="loading || !!error || !filtered.length"
          @click="exportList"
          >导出积分商品</el-button
        >
      </div>
    </header>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <div v-else class="panel exchange" v-loading="loading || shelfSaving">
      <div class="toolbar">
        <el-radio-group v-model="status" aria-label="换购状态">
          <el-radio-button value="active">已开启 {{ activeCount }}</el-radio-button>
          <el-radio-button value="inactive">未开启 {{ catalog.length - activeCount }}</el-radio-button>
          <el-radio-button value="all">全部商品</el-radio-button>
        </el-radio-group>
        <el-input
          v-model="keyword"
          :prefix-icon="Search"
          clearable
          aria-label="搜索积分商品"
          placeholder="名称、货号或分类"
        />
        <el-select v-model="level" aria-label="可换购等级">
          <el-option :value="0" label="全部等级" />
          <el-option
            v-for="t in tiers.filter((t) => !t.removed)"
            :key="t.level"
            :label="t.name + '可换购'"
            :value="t.level"
          />
        </el-select>
        <el-select v-model="shelf" aria-label="积分商城上架状态"
          ><el-option label="全部上架状态" value="all" /><el-option
            label="已上架积分商城"
            value="on" /><el-option label="未上架积分商城" value="off"
        /></el-select>
      </div>
      <div v-if="writable" class="toolbar">
        <span>本页已选 {{ selected.length }} 件</span>
        <el-button :disabled="!selected.length" @click="manage('publish', selected)">批量上架</el-button>
        <el-button :disabled="!selected.length" @click="manage('remove', selected)">批量下架</el-button>
        <el-button
          :disabled="!selected.length"
          type="danger"
          plain
          @click="manage('deleteRules', selected)"
          >删除换购规则</el-button
        >
      </div>
      <el-table
        :data="shown"
        row-key="id"
        empty-text="没有符合条件的商品，请调整筛选"
        @selection-change="select"
        @expand-change="expanded"
      >
        <el-table-column v-if="writable" type="selection" width="44" />
        <el-table-column type="expand">
          <template #default="{ row }">
            <div class="stock">
              <strong>云库可用库存</strong
              ><span v-for="sku in stockDetails[row.id]?.skulist" :key="sku.skuId"
                >{{ sku.product_color }} / {{ sku.product_size }}　<b>{{ sku.available }}</b
                ><small v-if="readOrders"> · 已兑换 {{ sku.score_sell_amount }} 件</small></span
              >
            </div>
          </template>
        </el-table-column>
        <el-table-column
          v-if="readOrders"
          label="已兑换"
          width="96"
          :sortable="true"
          :sort-method="(a: Product, b: Product) => sold(a) - sold(b)"
          ><template #default="{ row }">{{ sold(row) }} 件</template></el-table-column
        >
        <el-table-column label="商品信息" min-width="235">
          <template #default="{ row }"
            ><div class="product">
              <img v-if="row.image" :src="row.image" alt="" />
              <div>
                <strong>{{ row.name }}</strong><small>{{ row.code }} · {{ row.category }}</small>
              </div>
            </div></template
          >
        </el-table-column>
        <el-table-column label="云库可用" width="100" align="center"
          ><template #default="{ row }">{{ stock(row) }}</template></el-table-column
        >
        <el-table-column
          v-for="tier in tiers.filter((t) => !t.removed)"
          :key="tier.level"
          :label="tier.name"
          min-width="115"
          align="center"
        >
          <template #default="{ row }"
            ><b v-if="rule(row, tier.level)">{{ rule(row, tier.level) }} 分</b
            ><span v-else class="muted">未开启</span></template
          >
        </el-table-column>
        <el-table-column label="积分商城" width="154">
          <template #default="{ row }"
            ><el-tag :type="activeShelf(row) ? 'success' : 'info'">{{
              activeShelf(row) ? '已上架' : '未上架'
            }}</el-tag>
            <small v-if="shelfTime(row)" style="display: block">{{ shelfTime(row) }}</small></template
          >
        </el-table-column>
        <el-table-column v-if="writable" label="操作" fixed="right" width="160" align="center"
          ><template #default="{ row }"
            ><el-button type="primary" link @click="open(row)">{{
              row.exchangeEnabled ? '编辑规则' : '设置换购'
            }}</el-button
            ><el-button
              link
              type="primary"
              :disabled="!activeShelf(row) && !row.exchangeEnabled"
              @click="manage(activeShelf(row) ? 'remove' : 'publish', [row])"
              >{{ activeShelf(row) ? '下架' : '上架' }}</el-button
            ></template
          ></el-table-column
        >
      </el-table>
      <footer>
        <span>{{
          writable ? '下架保留换购规则。删除规则后需重新配置。' : '当前账号仅可查看积分商品。'
        }}</span><el-pagination
          v-model:current-page="page"
          :page-size="size"
          :total="filtered.length"
          layout="total, prev, pager, next"
          :pager-count="5"
          small
        />
      </footer>
    </div>
    <el-dialog
      v-if="writable"
      v-model="editing"
      width="480px"
      title="积分换购规则"
      :close-on-click-modal="false"
      :show-close="!saving"
      :close-on-press-escape="!saving"
    >
      <div v-if="target" class="product">
        <img v-if="target.image" :src="target.image" alt="" />
        <div>
          <strong>{{ target.name }}</strong><small>{{ target.code }} · {{ target.category }}</small>
        </div>
      </div>
      <div v-for="row in draft.filter((r) => !r.tier.removed)" :key="row.tier.level" class="tier">
        <el-switch
          v-model="row.enabled"
          :disabled="saving"
          :aria-label="'开启' + row.tier.name + '换购'"
        />
        <strong>{{ row.tier.name }}</strong>
        <el-input
          v-model="row.points"
          :disabled="!row.enabled || saving"
          inputmode="numeric"
          placeholder="所需积分"
          :aria-label="row.tier.name + '换购积分'"
          ><template #suffix>分</template></el-input
        >
      </div>
      <p class="hint">保存后各等级分别生效，未上架的商品需再上架积分商城。关闭所有等级即可暂停换购。</p>
      <el-alert v-if="formError" type="error" :title="formError" :closable="false" />
      <template #footer>
        <el-button :disabled="saving" @click="editing = false">取消</el-button>
        <el-button
          :type="enabled ? 'primary' : 'danger'"
          :loading="saving"
          :disabled="!enabled && !target?.exchangeEnabled"
          @click="save"
          >{{ enabled ? '保存规则' : '确认关闭换购' }}</el-button
        >
      </template>
    </el-dialog>
  </section>
</template>
<style scoped>
.exchange {
  padding: 20px;
}
.toolbar,
footer,
.product,
.stock,
.tier {
  display: flex;
  align-items: center;
  gap: 12px;
}
.toolbar,
footer,
.stock {
  flex-wrap: wrap;
}
.toolbar {
  margin-bottom: 18px;
}
.toolbar .el-input {
  width: 230px;
}
.toolbar .el-select {
  width: 155px;
}
.product img {
  width: 46px;
  height: 58px;
  object-fit: cover;
  border-radius: 6px;
}
.product small {
  display: block;
  margin-top: 3px;
  font-size: 12px;
}
.product small,
.muted,
footer,
.hint {
  color: #68788e;
}
.product strong,
.tier strong {
  overflow-wrap: anywhere;
}
.product {
  padding: 5px 0;
}
.stock {
  padding: 10px 24px;
  gap: 18px;
  font-size: 13px;
}
.stock span {
  background: #f5f7fb;
  border-radius: 5px;
  padding: 6px 12px;
}
.stock b {
  color: var(--accent);
}
footer {
  justify-content: space-between;
  margin-top: 15px;
  font-size: 13px;
}
.tier {
  padding: 14px 0;
  border-bottom: 1px solid #eef1f6;
}
.tier .el-input {
  width: 154px;
  flex-shrink: 0;
  margin-left: auto;
}
.hint {
  margin: 16px 0 8px;
  line-height: 1.7;
  font-size: 13px;
}
@media (max-width: 600px) {
  .exchange {
    padding: 12px;
  }
  .toolbar .el-input,
  .toolbar .el-select {
    width: 100%;
  }
  .tier .el-input {
    width: 120px;
  }
}
</style>
