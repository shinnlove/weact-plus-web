<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowRight, Check, Minus, Plus, Store as StoreIcon } from '@lucide/vue'
import type { MerchantApi, Movement, Product, Profile, Sku, Store } from '@weact/api'
import { available, errorText, quantity } from './inventory'

const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const route = useRoute()
const router = useRouter()
const products = ref<Product[]>([])
const stores = ref<Store[]>([])
const productId = ref('')
const targetId = ref('')
const note = ref('')
const amounts = ref<Record<string, string>>({})
const loading = ref(false)
const saving = ref(false)
const failure = ref('')
const rejection = ref('')
const result = ref<Movement>()
const permitted = computed(() => props.profile.permissions.includes('movement:create'))
const product = computed(() => products.value.find((p) => p.id === productId.value))
const targets = computed(() => {
  // 接口只提供本区域可调拨的门店，进一步剔除尚未获准经营此商品的门店。
  const allowed = product.value?.authorizedStoreIds
  return stores.value.filter(
    (s) => s.id !== props.profile.storeId && (!allowed || allowed.includes(s.id)),
  )
})
const target = computed(() => targets.value.find((s) => s.id === targetId.value))
const lines = computed(() =>
  (product.value?.skus || [])
    .map((sku) => ({
      skuId: sku.id,
      quantity: Number(amounts.value[sku.id] || 0),
    }))
    .filter((line) => line.quantity > 0),
)
const total = computed(() => lines.value.reduce((sum, line) => sum + line.quantity, 0))
const validAmount = (sku: Sku) => {
  const value = Number(amounts.value[sku.id] || 0)
  return (
    /^\d+$/.test(amounts.value[sku.id] || '0') &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= sku.stock
  )
}
const amountError = computed(() => product.value?.skus.some((sku) => !validAmount(sku)))
const ready = computed(
  () =>
    permitted.value &&
    !!target.value &&
    !amountError.value &&
    total.value > 0 &&
    !saving.value &&
    !result.value,
)
const remaining = (skuId: string) => product.value?.skus.find((s) => s.id === skuId)?.stock ?? 0

function selectNumber(event: FocusEvent) {
  if (event.target instanceof HTMLInputElement) event.target.select()
}
function selectProduct(id: string) {
  productId.value = id
  targetId.value = ''
  amounts.value = {}
  rejection.value = ''
  note.value = ''
}
function selectFromRoute() {
  const requested = route.query.productId
  if (typeof requested === 'string') {
    const found = products.value.find((p) => p.id === requested)
    selectProduct(found?.id || '')
    if (!found) rejection.value = '找不到此商品，请选择本店其他商品。'
  } else {
    selectProduct(products.value.find((p) => available(p) > 0)?.id || '')
  }
}

async function load() {
  if (!permitted.value) return
  loading.value = true
  failure.value = ''
  result.value = undefined
  try {
    const data = await Promise.all([props.api.products(), props.api.stores()])
    products.value = data[0]
    stores.value = data[1]
    selectFromRoute()
  } catch (err) {
    failure.value = errorText(err)
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(
  () => route.query.productId,
  () => {
    if (!saving.value && !loading.value) load()
  },
)

async function submit() {
  if (!ready.value || !product.value || !target.value) return
  saving.value = true
  rejection.value = ''
  try {
    result.value = await props.api.move({
      productId: product.value.id,
      targetId: target.value.id,
      lines: lines.value,
      note: note.value.trim(),
    })
  } catch (err) {
    rejection.value = errorText(err)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <header class="page-head">
    <div class="title">
      <h1>{{ result ? '区域调拨单详情' : '发起区域调拨' }}</h1>
      <p v-if="result">单号　{{ result.id }}</p>
      <p v-else-if="product">{{ product.name }}　/　{{ product.code }}</p>
    </div>
    <div>
      <el-button v-if="!result" :disabled="saving" @click="router.push('/movements')"
        >调拨记录</el-button
      >
      <el-button :disabled="saving" @click="router.push('/products')">返回列表</el-button>
    </div>
  </header>

  <div v-if="!permitted" class="panel"><el-empty description="当前账号没有发起调拨的权限" /></div>
  <div v-else-if="loading" class="panel"><el-skeleton animated :rows="7" /></div>
  <section v-else-if="failure" class="panel">
    <el-alert :title="failure" :closable="false" type="error" show-icon />
    <el-button class="retry" @click="load">重新加载</el-button>
  </section>
  <template v-else-if="result">
    <section class="panel">
      <div class="summary">
        <span class="tick"><Check :size="25" /></span>
        <div>
          <h2>{{ result.status === 'received' ? '调拨已完成' : '调拨单已提交，等待对方收货' }}</h2>
          <p class="muted">
            {{ result.sourceName }}　→　{{ result.targetName }}　/　共 {{ quantity(result) }} 件
          </p>
        </div>
      </div>
      <el-steps :active="result.status === 'received' ? 3 : 2" finish-status="success" align-center>
        <el-step title="提交调拨单" />
        <el-step title="本店已调出" />
        <el-step :title="result.status === 'received' ? '对方已收货' : '待对方收货'" />
      </el-steps>
    </section>
    <section class="panel">
      <div class="row">
        <h3>本店库存变动</h3>
        <span class="muted">{{ result.productName }}　/　{{ result.productCode }}</span>
      </div>
      <el-table :data="result.lines">
        <el-table-column label="规格编码" prop="skuId" min-width="165" />
        <el-table-column label="颜色 / 尺码" min-width="130">
          <template #default="{ row }">{{ row.color }} / {{ row.size }}</template>
        </el-table-column>
        <el-table-column label="调出前可用" min-width="110">
          <template #default="{ row }">{{ remaining(row.skuId) }} 件</template>
        </el-table-column>
        <el-table-column label="本单调出" min-width="105">
          <template #default="{ row }">− {{ row.quantity }} 件</template>
        </el-table-column>
        <el-table-column label="预计调出后可用" min-width="135">
          <template #default="{ row }"
            ><strong class="accent">{{ remaining(row.skuId) - row.quantity }} 件</strong></template
          >
        </el-table-column>
      </el-table>
      <p v-if="result.note" class="muted">调拨备注　{{ result.note }}</p>
    </section>
    <div class="buttons">
      <el-button @click="load">继续调拨</el-button>
      <el-button type="primary" @click="router.push({ path: '/movements', query: { id: result.id } })"
        >查看单据</el-button
      >
    </div>
  </template>

  <template v-else>
    <section class="panel">
      <h3>调拨范围</h3>
      <div class="stores">
        <div>
          <label>调出门店</label>
          <div class="source"><StoreIcon :size="16" />{{ profile.storeName }}</div>
        </div>
        <ArrowRight class="arrow" :size="19" />
        <div>
          <label for="transfer-target">调入门店</label>
          <el-select
            id="transfer-target"
            v-model="targetId"
            :disabled="saving || !targets.length || !product"
            filterable
            placeholder="请选择调入门店"
          >
            <el-option v-for="store in targets" :key="store.id" :value="store.id" :label="store.name" />
          </el-select>
        </div>
        <el-tag v-if="target" type="success">同品牌 · {{ target.region }}</el-tag>
        <span v-else class="muted">仅限同区域已获授权的门店</span>
      </div>
    </section>
    <section class="panel">
      <div class="row">
        <div class="selection">
          <img v-if="product" :src="product.image" alt="" />
          <el-select
            :model-value="productId"
            filterable
            aria-label="调拨商品"
            placeholder="输入商品名称或货号"
            :disabled="saving"
            @change="selectProduct"
          >
            <el-option
              v-for="p in products"
              :key="p.id"
              :value="p.id"
              :label="p.name + '　/　' + p.code"
              :disabled="available(p) === 0"
            />
          </el-select>
        </div>
        <span class="muted">仅显示本店可调出的数量</span>
      </div>
      <el-empty v-if="!product" description="请选择有可用库存的本店商品" />
      <template v-else>
        <el-alert
          v-if="!targets.length"
          title="本区域暂无其他可接收该商品的门店"
          type="warning"
          :closable="false"
          show-icon
        />
        <el-table
          :data="product.skus"
          :row-class-name="
            ({ row }: { row: Sku }) => (Number(amounts[row.id]) > 0 && validAmount(row) ? 'picked' : '')
          "
        >
          <el-table-column prop="id" label="规格编码" min-width="160" />
          <el-table-column prop="color" label="颜色" min-width="86" />
          <el-table-column prop="size" label="尺码" min-width="65" />
          <el-table-column prop="stock" label="本店可用" min-width="96" />
          <el-table-column label="调拨数量" min-width="158">
            <template #default="{ row }">
              <div class="counter" :class="{ invalidBox: !validAmount(row) }">
                <button
                  type="button"
                  :aria-label="'减少 ' + row.id"
                  :disabled="
                    saving || !targets.length || !validAmount(row) || !(Number(amounts[row.id]) > 0)
                  "
                  @click="amounts[row.id] = String(Number(amounts[row.id]) - 1)"
                >
                  <Minus :size="14" />
                </button>
                <input
                  v-model="amounts[row.id]"
                  placeholder="0"
                  inputmode="numeric"
                  :aria-label="row.id + ' 调拨数量'"
                  :disabled="saving || !targets.length || !row.stock"
                  :aria-invalid="!validAmount(row)"
                  @focus="selectNumber"
                />
                <button
                  type="button"
                  :aria-label="'增加 ' + row.id"
                  :disabled="
                    saving ||
                    !targets.length ||
                    !validAmount(row) ||
                    Number(amounts[row.id] || 0) >= row.stock
                  "
                  @click="amounts[row.id] = String(Number(amounts[row.id] || 0) + 1)"
                >
                  <Plus :size="14" />
                </button>
              </div>
              <small v-if="!validAmount(row)" class="invalid">请输入 0 至 {{ row.stock }} 的整数</small>
            </template>
          </el-table-column>
          <el-table-column label="调出后本店可用" min-width="135">
            <template #default="{ row }"
              ><b>{{ validAmount(row) ? row.stock - Number(amounts[row.id] || 0) : '—' }}</b></template
            >
          </el-table-column>
        </el-table>
      </template>
    </section>
    <section class="panel finish">
      <div class="memo">
        <label for="transfer-note">调拨备注</label>
        <el-input
          id="transfer-note"
          v-model="note"
          type="textarea"
          :rows="2"
          :maxlength="200"
          show-word-limit
          :disabled="saving"
          placeholder="选填，例如周末补货"
        />
      </div>
      <div class="confirm">
        <strong v-if="amountError" class="invalid">调拨数量须为不超过可用库存的整数</strong>
        <strong v-else aria-live="polite">共 {{ lines.length }} 个规格，合计 {{ total }} 件</strong>
        <div class="buttons">
          <el-button :disabled="saving" @click="router.push('/products')">取消</el-button>
          <el-button type="primary" :disabled="!ready" :loading="saving" @click="submit"
            >提交调拨</el-button
          >
        </div>
        <small class="muted">提交后扣减本店可用库存，待调入门店确认收货。</small>
      </div>
      <div class="recovery" v-if="rejection">
        <el-alert type="error" show-icon :title="rejection" @close="rejection = ''" />
        <el-button :disabled="saving" @click="load">刷新库存</el-button>
      </div>
    </section>
  </template>
</template>

<style scoped>
.title,
.summary,
.source,
.stores,
.selection,
.row,
.finish,
.buttons {
  display: flex;
  align-items: center;
}
.title,
.summary,
.row,
.finish {
  gap: 16px;
  flex-wrap: wrap;
}
.title p {
  margin: 0;
}
.panel {
  padding: 22px 24px;
  margin-bottom: 17px;
}
h3,
h2 {
  font-size: 16px;
  font-weight: 650;
  margin: 0;
}
h2 {
  font-size: 19px;
}
label,
.muted {
  color: #687b93;
  font-size: 13px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
label {
  display: block;
  margin-bottom: 8px;
}
.stores {
  gap: 24px;
  margin-top: 20px;
  flex-wrap: wrap;
}
.stores > div {
  flex: 1;
  min-width: 195px;
  max-width: 370px;
}
.stores :deep(.el-select__wrapper),
.source {
  min-height: 38px;
}
.source {
  border: 1px solid #e4e9f0;
  padding: 0 12px;
  border-radius: 6px;
  background: #f6f8fb;
  gap: 9px;
  font-weight: 600;
}
.arrow,
.stores > .muted,
.stores > .el-tag {
  margin-top: 27px;
}
.arrow,
.accent {
  color: var(--el-color-primary);
}
.selection {
  gap: 14px;
  min-width: 0;
  flex: 0 1 395px;
}
.selection img {
  width: 50px;
  height: 50px;
  border-radius: 8px;
  object-fit: cover;
}
.row {
  justify-content: space-between;
  margin-bottom: 17px;
}
.finish {
  justify-content: space-between;
}
.memo {
  flex: 1;
  max-width: 540px;
  min-width: 220px;
}
.confirm {
  text-align: right;
}
.confirm .buttons {
  margin: 14px 0 8px;
}
.buttons {
  justify-content: flex-end;
}
.buttons .el-button {
  min-width: 95px;
}
.invalid {
  color: var(--el-color-danger);
}
.summary {
  margin-bottom: 24px;
}
.summary p {
  margin: 6px 0 0;
}
.tick {
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  border-radius: 50%;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.retry {
  margin-top: 18px;
}
.panel :deep(.el-step__title) {
  font-size: 14px;
}
.panel :deep(.picked) {
  --el-table-tr-bg-color: var(--el-color-primary-light-9);
}
.recovery {
  display: flex;
  width: 100%;
  gap: 10px;
  align-items: center;
}
.counter {
  display: inline-flex;
  width: 132px;
  height: 34px;
  align-items: stretch;
  overflow: hidden;
  background: white;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
}
.counter button {
  display: grid;
  place-items: center;
  color: #445676;
  border: none;
  background: transparent;
  width: 33px;
  padding: 0;
  cursor: pointer;
}
.counter button:disabled {
  cursor: not-allowed;
  color: #bdc6d2;
}
.counter button:enabled:hover {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.counter input {
  text-align: center;
  width: 0;
  flex: 1;
  border: none;
  border-inline: 1px solid var(--el-border-color);
  outline: none;
  padding: 0;
  font: inherit;
  color: inherit;
}
.counter:focus-within {
  border-color: var(--el-color-primary);
}
.counter.invalidBox {
  border-color: var(--el-color-danger);
}
small.invalid {
  display: block;
}

.panel :deep(.el-table__cell) {
  padding: 16px 0;
}
@media (max-width: 730px) {
  .panel {
    padding: 16px;
  }
  .arrow {
    display: none;
  }
  .stores {
    gap: 12px;
  }
  .stores > div {
    max-width: none;
  }
  .stores > .muted,
  .stores > .el-tag {
    margin-top: 0;
  }
  .confirm {
    width: 100%;
  }
}
</style>
