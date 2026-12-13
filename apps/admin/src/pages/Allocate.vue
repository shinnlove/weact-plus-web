<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { ArrowRight, Minus, Package, Plus, Store as Shop, Warehouse } from '@lucide/vue'
import type { MerchantApi, Product, Profile, Store } from '@weact/api'

const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const route = useRoute()
const router = useRouter()
const canCreate = computed(() => props.profile.permissions.includes('movement:create'))
const products = ref<Product[]>([])
const stores = ref<Store[]>([])
const productId = ref('')
const targetId = ref('')
const quantities = ref<Record<string, string>>({})
const note = ref('')
const loading = ref(false)
const submitting = ref(false)
const loadError = ref('')
const submitError = ref('')
const submittedId = ref('')

const product = computed(() => products.value.find((p) => p.id === productId.value))
const targets = computed(() =>
  stores.value.filter((store) => product.value?.authorizedStoreIds?.includes(store.id)),
)
const target = computed(() => targets.value.find((store) => store.id === targetId.value))

function selectProduct(id: string) {
  if (id === productId.value) return
  productId.value = id
  targetId.value = ''
  quantities.value = {}
  note.value = ''
  submitError.value = ''
}

function followQuery() {
  const id = route.query.productId
  selectProduct(typeof id === 'string' && id ? id : (products.value[0]?.id ?? ''))
}
watch(() => route.query.productId, followQuery)
function changeProduct(id: string) {
  selectProduct(id)
  void router.replace({ query: { ...route.query, productId: id } })
}

async function load() {
  if (!canCreate.value || loading.value) return
  loading.value = true
  loadError.value = ''
  try {
    const [catalog, branches] = await Promise.all([props.api.products(), props.api.stores()])
    products.value = catalog
    stores.value = branches
    followQuery()
    if (!target.value) targetId.value = ''
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '商品和门店加载失败，请重试'
  } finally {
    loading.value = false
  }
}
onMounted(load)

// 保留输入原文，不将小数或超库存的输入静默修正成另一笔分拨数量。
const rows = computed(() =>
  (product.value?.skus ?? []).map((sku) => {
    const raw = quantities.value[sku.id]?.trim() || '0'
    const quantity = Number(raw)
    const valid = /^\d+$/.test(raw) && Number.isSafeInteger(quantity) && quantity <= sku.stock
    return { sku, quantity, valid }
  }),
)
const invalid = computed(() => rows.value.some((row) => !row.valid))
const lines = computed(() =>
  rows.value
    .filter((row) => row.valid && row.quantity > 0)
    .map((row) => ({ skuId: row.sku.id, quantity: row.quantity })),
)
const total = computed(() => lines.value.reduce((sum, line) => sum + line.quantity, 0))
const ready = computed(
  () =>
    canCreate.value &&
    !!target.value &&
    !invalid.value &&
    total.value > 0 &&
    !loading.value &&
    !submitting.value &&
    !submittedId.value,
)
function selectNumber(event: FocusEvent) {
  if (event.target instanceof HTMLInputElement) event.target.select()
}

async function submit() {
  if (!ready.value || !product.value || !target.value) return
  submitting.value = true
  submitError.value = ''
  try {
    const saved = await props.api.move({
      productId: product.value.id,
      targetId: target.value.id,
      lines: lines.value,
      note: note.value.trim(),
    })
    submittedId.value = saved.id
    ElMessage.success('分拨单已提交，等待分店收货')
    if (route.path === '/allocate') await router.replace({ path: '/movements', query: { id: saved.id } })
  } catch (error) {
    if (!submittedId.value)
      submitError.value = error instanceof Error ? error.message : '提交失败，请核对单据'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="allocation">
    <header class="page-head">
      <div>
        <h1>向分店分拨库存</h1>
        <p>云库分拨</p>
      </div>
      <el-button :disabled="submitting" @click="router.push('/products')">返回商品列表</el-button>
    </header>

    <el-alert v-if="!canCreate" type="warning" :closable="false" title="当前账号没有云库分拨权限" />
    <el-skeleton v-else-if="loading" class="panel" :rows="6" animated />
    <div v-else-if="loadError" class="panel notice">
      {{ loadError }} <el-button @click="load">重新加载</el-button>
    </div>
    <el-empty
      v-else-if="!products.length"
      class="panel"
      description="暂无商品，请先在商品列表添加商品"
    />
    <div v-else-if="submittedId" class="panel notice">
      分拨单已提交
      <router-link :to="{ path: '/movements', query: { id: submittedId } }">查看分拨单</router-link>
    </div>
    <template v-else>
      <section class="panel">
        <h2>分拨范围</h2>
        <div class="range">
          <div>
            <label for="allocate-product">分拨商品</label>
            <el-select
              id="allocate-product"
              :model-value="product?.id"
              filterable
              :disabled="submitting"
              placeholder="请选择商品"
              @change="changeProduct"
            >
              <el-option
                v-for="p in products"
                :key="p.id"
                :value="p.id"
                :label="p.name + ' · ' + p.code"
              />
            </el-select>
          </div>
          <div>
            <span class="field-label">来源仓库</span>
            <div class="warehouse"><Warehouse :size="17" />{{ profile.storeName }}</div>
          </div>
          <ArrowRight class="arrow" :size="18" />
          <div>
            <label for="allocate-store">接收分店</label>
            <el-select
              id="allocate-store"
              v-model="targetId"
              filterable
              placeholder="请选择已授权分店"
              :disabled="!targets.length || submitting"
            >
              <template #prefix><Shop :size="16" /></template>
              <el-option
                v-for="store in targets"
                :key="store.id"
                :value="store.id"
                :label="store.name"
              />
            </el-select>
          </div>
        </div>
        <div v-if="!product" class="notice">未找到指定商品，请重新选择。</div>
        <div v-else-if="!targets.length" class="notice">
          该商品尚未授权给任何可接收的分店。
          <router-link to="/products">前往商品列表管理销售授权</router-link>
        </div>
      </section>

      <template v-if="product">
        <section class="panel inventory">
          <div class="product">
            <el-image :src="product.image" fit="cover" :alt="product.name">
              <template #error><Package :size="22" /></template>
            </el-image>
            <div>
              <h2>{{ product.name }}</h2>
              <small>{{ product.code }}</small>
            </div>
            <span>仅从云总库出库</span>
          </div>
          <div class="scroll">
            <table>
              <thead>
                <tr>
                  <th>规格编码</th>
                  <th>颜色 / 尺码</th>
                  <th>云库可用</th>
                  <th>分拨数量</th>
                  <th>分拨后可用</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="{ sku, quantity, valid } in rows"
                  :key="sku.id"
                  :class="{ chosen: valid && quantity > 0 }"
                >
                  <td>{{ sku.id }}</td>
                  <td>{{ sku.color }} / {{ sku.size }}</td>
                  <td>{{ sku.stock }}</td>
                  <td>
                    <div class="counter" :class="{ invalid: !valid }">
                      <button
                        type="button"
                        :disabled="!valid || !quantity || submitting || !targets.length"
                        :aria-label="'减少 ' + sku.id"
                        @click="quantities[sku.id] = String(quantity - 1)"
                      >
                        <Minus :size="14" />
                      </button>
                      <input
                        v-model="quantities[sku.id]"
                        inputmode="numeric"
                        placeholder="0"
                        :aria-label="sku.id + ' 分拨数量'"
                        :aria-invalid="!valid"
                        :disabled="submitting || !targets.length || (!sku.stock && valid)"
                        @focus="selectNumber"
                      />
                      <button
                        type="button"
                        :disabled="!valid || quantity >= sku.stock || submitting || !targets.length"
                        :aria-label="'增加 ' + sku.id"
                        @click="quantities[sku.id] = String(quantity + 1)"
                      >
                        <Plus :size="14" />
                      </button>
                    </div>
                    <small v-if="!valid" class="error">请输入 0 至 {{ sku.stock }} 的整数</small>
                  </td>
                  <td>{{ valid ? sku.stock - quantity : '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-if="!rows.some((r) => r.sku.stock > 0)" class="notice">当前商品没有可分拨库存。</div>
        </section>
        <section class="panel summary">
          <div>
            <label for="allocate-note">分拨备注</label>
            <el-input
              id="allocate-note"
              v-model="note"
              type="textarea"
              maxlength="200"
              show-word-limit
              :disabled="submitting"
              :rows="3"
              resize="none"
              placeholder="选填，例如补货原因或签收注意事项"
            />
          </div>
          <div class="confirm">
            <strong aria-live="polite">{{
              invalid ? '请检查分拨数量' : '共 ' + lines.length + ' 个规格，合计 ' + total + ' 件'
            }}</strong>
            <div>
              <el-button :disabled="submitting" @click="router.push('/products')">取消</el-button>
              <el-button type="primary" :loading="submitting" :disabled="!ready" @click="submit"
                >提交分拨</el-button
              >
            </div>
            <small>提交后扣减云库可用库存，分店收货前计入在途。</small>
          </div>
        </section>
        <div v-if="submitError" class="panel notice" role="alert">
          <span class="error">{{ submitError }}</span>
          <router-link to="/movements">核对单据</router-link>
          <el-button :disabled="submitting" @click="load">刷新库存</el-button>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.panel {
  padding: 22px 24px;
  margin-bottom: 18px;
}
h2 {
  font-size: 16px;
  margin: 0;
}
.range {
  display: grid;
  grid-template-columns: 1.3fr 1fr auto 1fr;
  gap: 20px;
  align-items: end;
  margin-top: 18px;
}
.range > div {
  min-width: 0;
}
label,
.field-label,
small,
.product span {
  display: block;
  font-size: 13px;
  color: #61728c;
}
label,
.field-label {
  margin-bottom: 9px;
}
.arrow {
  color: var(--el-color-primary);
  align-self: end;
  margin-bottom: 8px;
}
.warehouse,
.product,
.notice {
  display: flex;
  align-items: center;
  gap: 12px;
}
.warehouse {
  min-height: 32px;
  padding: 5px 12px;
  background: #f5f7fa;
  border: 1px solid #e1e7f0;
  border-radius: 5px;
  font-size: 14px;
}
.notice {
  flex-wrap: wrap;
  margin-top: 16px;
  color: #735829;
  font-size: 14px;
}
.notice a {
  color: var(--el-color-primary);
}
.product {
  margin-bottom: 18px;
}
.product .el-image {
  display: grid;
  place-items: center;
  border-radius: 8px;
  width: 52px;
  height: 52px;
  background: #f3f5f9;
}
.product small {
  margin-top: 5px;
}
.product span {
  margin-left: auto;
}
.scroll {
  overflow-x: auto;
}
table {
  width: 100%;
  min-width: 660px;
  border-collapse: collapse;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
}
th,
td {
  padding: 13px 16px;
  text-align: left;
}
th {
  font-weight: 500;
  font-size: 13px;
  background: #f5f7fa;
  color: #536683;
}
tr + tr {
  border-top: 1px solid #e9edf4;
}
.chosen {
  background: var(--el-color-primary-light-9);
}
.counter {
  display: inline-flex;
  border: 1px solid #dce3ee;
  border-radius: 5px;
  background: white;
}
.counter:focus-within {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
}
.counter.invalid {
  border-color: var(--el-color-danger);
}
.counter input,
.counter button {
  border: 0;
  background: transparent;
  color: inherit;
  text-align: center;
  height: 32px;
}
.counter input {
  width: 66px;
  border-inline: 1px solid #e3e8f0;
  font-size: 14px;
  font-weight: 600;
  outline: none;
}
.counter button {
  display: grid;
  place-items: center;
  cursor: pointer;
  width: 32px;
}
.counter button:hover:enabled {
  color: var(--el-color-primary);
}
.counter :disabled {
  cursor: not-allowed;
  color: #a8b2c1;
}
.error {
  color: var(--el-color-danger);
}
td .error {
  margin-top: 4px;
}
.summary {
  display: flex;
  justify-content: space-between;
  gap: 24px;
}
.summary > div:first-child {
  flex: 1;
}
.confirm {
  text-align: right;
}
.confirm strong {
  display: block;
  margin-bottom: 15px;
}
.confirm .el-button {
  min-width: 100px;
}
.confirm small {
  margin-top: 10px;
}
@media (max-width: 980px) {
  .range {
    grid-template-columns: 1fr 1fr;
    gap: 14px;
  }
  .range > div:first-child {
    grid-column: 1 / -1;
  }
  .arrow {
    display: none;
  }
}
@media (max-width: 700px) {
  .panel {
    padding: 16px;
  }
  .range {
    grid-template-columns: 1fr;
  }
  .summary {
    flex-direction: column;
  }
  .product span {
    display: none;
  }
}
</style>
