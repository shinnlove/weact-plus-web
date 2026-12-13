<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { MerchantApi, Profile, Product, MemberTier, ExchangeSettings } from '@weact/api'
import { Download, RefreshCw, Search } from '@lucide/vue'
import { ElMessage } from 'element-plus'
import { failureText } from '@weact/ui/OrderList'
import { downloadCsv } from '@weact/ui/csv'

const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const allowed = computed(
  () =>
    profile.scope === 'admin' &&
    ['member:points', 'product:write'].every((p) => profile.permissions.includes(p)),
)
const catalog = ref<Product[]>([])
const tiers = ref<MemberTier[]>([])
const keyword = ref('')
const status = ref('active')
const level = ref(0)
const page = ref(1)
const size = 8
const loading = ref(false)
const error = ref('')
const target = ref<Product>()
const editing = ref(false)
const saving = ref(false)
const formError = ref('')
const draft = ref<{ tier: MemberTier; enabled: boolean; points: string }[]>([])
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
      (!level.value || rule(p, level.value)) &&
      [p.name, p.code, p.category].some((text) => text.toLowerCase().includes(q)),
  )
})
const shown = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
watch([keyword, level, status], () => {
  page.value = 1
})
watch(filtered, (rows) => {
  page.value = Math.min(page.value, Math.max(1, Math.ceil(rows.length / size)))
})
async function load() {
  if (!allowed.value) return
  loading.value = true
  error.value = ''
  try {
    const [products, program] = await Promise.all([api.products(), api.memberProgram()])
    tiers.value = program.tiers
    catalog.value = products
  } catch (e) {
    error.value = failureText(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)

function exportList() {
  downloadCsv('积分商品.csv', [
    ['货号', '商品名称', '分类', '云库可用', '换购状态', ...tiers.value.map((t) => t.name + '所需积分')],
    ...filtered.value.map((p) => [
      p.code,
      p.name,
      p.category,
      stock(p),
      p.exchangeEnabled ? '已开启' : '未开启',
      ...tiers.value.map((t) => rule(p, t.level) || '—'),
    ]),
  ])
}
function open(product: Product) {
  target.value = product
  draft.value = tiers.value.map((tier) => {
    const points = rule(product, tier.level)
    return { tier, enabled: !!points, points: points ? String(points) : '' }
  })
  formError.value = ''
  editing.value = true
}
const enabled = computed(() => draft.value.some((row) => row.enabled))
async function save() {
  const p = target.value
  if (!p || saving.value) return
  formError.value = ''
  if (draft.value.some((r) => r.enabled && !/^[1-9]\d{0,5}$/.test(r.points.trim()))) {
    formError.value = '请为每个已开启的等级填写 1 至 999999 的整数积分'
    return
  }
  const previous: ExchangeSettings = {
    exchangeEnabled: !!p.exchangeEnabled,
    exchangeRules: tiers.value.map((t) => ({
      level: t.level,
      enabled: !!rule(p, t.level),
      points: rule(p, t.level),
    })),
  }
  const exchangeRules = draft.value.map((r) => ({
    level: r.tier.level,
    enabled: r.enabled,
    points: r.enabled ? Number(r.points) : 0,
  }))
  saving.value = true
  try {
    const saved = await api.setExchangeRules(p.id, {
      exchangeEnabled: enabled.value,
      exchangeRules,
      previous,
    })
    catalog.value = catalog.value.map((row) => (row.id === p.id ? saved : row))
    editing.value = false
    ElMessage.success(saved.exchangeEnabled ? '已保存换购规则' : '已关闭积分换购')
  } catch (e) {
    formError.value = failureText(e)
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <el-result v-if="!allowed" icon="warning" title="暂无积分商品管理权限" />
  <section v-else>
    <header class="page-head">
      <div>
        <h1>积分商品</h1>
        <p>按会员等级设置换购门槛，顾客在已上架的门店查看。</p>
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
    <div v-else class="panel exchange" v-loading="loading">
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
          <el-option v-for="t in tiers" :key="t.level" :label="t.name + '可换购'" :value="t.level" />
        </el-select>
      </div>
      <el-table :data="shown" row-key="id" empty-text="没有符合条件的商品，请调整筛选">
        <el-table-column type="expand">
          <template #default="{ row }">
            <div class="stock">
              <strong>云库可用库存</strong
              ><span v-for="sku in row.skus" :key="sku.id"
                >{{ sku.color }} / {{ sku.size }}　<b>{{ sku.stock }}</b></span
              >
            </div>
          </template>
        </el-table-column>
        <el-table-column label="商品信息" min-width="235">
          <template #default="{ row }"
            ><div class="product">
              <img :src="row.image" alt="" />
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
          v-for="tier in tiers"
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
        <el-table-column label="操作" fixed="right" width="115" align="center"
          ><template #default="{ row }"
            ><el-button type="primary" link @click="open(row)">{{
              row.exchangeEnabled ? '编辑规则' : '设置换购'
            }}</el-button></template
          ></el-table-column
        >
      </el-table>
      <footer>
        <span>展开商品行可查看各规格库存</span
        ><el-pagination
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
      v-model="editing"
      width="480px"
      title="积分换购规则"
      :close-on-click-modal="false"
      :show-close="!saving"
      :close-on-press-escape="!saving"
    >
      <div v-if="target" class="product">
        <img :src="target.image" alt="" />
        <div>
          <strong>{{ target.name }}</strong><small>{{ target.code }} · {{ target.category }}</small>
        </div>
      </div>
      <div v-for="row in draft" :key="row.tier.level" class="tier">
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
      <p class="hint">关闭所有等级并保存即可移出积分专区。普通销售、库存和签收返分保持不变。</p>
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
