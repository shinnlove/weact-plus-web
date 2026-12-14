<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import type { MerchantApi, Product, Order, OrderLine, Profile, Sku } from '@weact/api'
import { orderCurrency as money, failureText } from '@weact/ui/OrderList'
import OrderDetail from '@weact/ui/OrderDetail.vue'
import { ScanLine, RefreshCw } from '@lucide/vue'
const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const demo = __WEACT_BACKEND__ !== 'api'
const permitted = computed(
  () =>
    demo &&
    props.profile.scope === 'admin' &&
    ['office:payments', 'order:write', 'product:read'].every((p) =>
      props.profile.permissions.includes(p),
    ),
)
const products = ref<Product[]>([]),
  items = ref<OrderLine[]>([]),
  term = ref(''),
  visitor = ref<'A' | 'B'>('A'),
  token = ref(''),
  busy = ref(false),
  error = ref('')
const receipt = ref<Order>(),
  detail = ref(false),
  selected = ref<Product>(),
  choice = ref(''),
  qty = ref(1)
const matches = computed(() =>
  products.value.filter(
    (p) =>
      p.active &&
      [p.name, p.code, ...p.skus.map((s) => s.barcode)].some((t) =>
        t?.toLowerCase().includes(term.value.trim().toLowerCase()),
      ),
  ),
)
const total = computed(
  () => items.value.reduce((sum, row) => sum + Math.round(row.unitPrice * 100) * row.quantity, 0) / 100,
)
const canPay = computed(
  () =>
    items.value.length > 0 &&
    items.value.every(
      (row) => Number.isSafeInteger(row.quantity) && row.quantity > 0 && row.quantity <= remaining(row),
    ),
)
watch(
  [items, visitor],
  () => {
    token.value = ''
    error.value = ''
  },
  { deep: true, flush: 'sync' },
)
const remaining = (row: OrderLine) =>
  products.value.find((p) => p.id === row.productId)?.skus.find((s) => s.id === row.skuId)?.stock ?? 0
function available(p: Product, s: Sku) {
  return (
    s.stock - (items.value.find((row) => row.skuId === s.id && row.productId === p.id)?.quantity ?? 0)
  )
}
function choose(p: Product) {
  selected.value = p
  choice.value =
    p.skus.find((s) => s.barcode === term.value.trim() && available(p, s) > 0)?.id ??
    p.skus.find((s) => available(p, s) > 0)?.id ??
    ''
  qty.value = 1
}
const availableQty = computed(() => {
  const p = selected.value,
    s = p?.skus.find((s) => s.id === choice.value)
  return p && s ? available(p, s) : 0
})
function add() {
  const p = selected.value,
    s = p?.skus.find((s) => s.id === choice.value)
  if (!p || !s || !Number.isSafeInteger(qty.value) || qty.value < 1 || qty.value > availableQty.value)
    return
  const row = items.value.find((row) => row.productId === p.id && row.skuId === s.id)
  if (row) row.quantity += qty.value
  else
    items.value.push({
      productId: p.id,
      code: p.code,
      name: p.name,
      image: p.image,
      skuId: s.id,
      color: s.color,
      size: s.size,
      unitPrice: p.price,
      quantity: qty.value,
    })
  selected.value = undefined
  receipt.value = undefined
}
async function load() {
  if (!permitted.value || busy.value) return
  busy.value = true
  error.value = ''
  token.value = ''
  try {
    products.value = await props.api.products()
  } catch (e) {
    error.value = failureText(e)
  } finally {
    busy.value = false
  }
}
function scan() {
  if (canPay.value) token.value = 'demo-' + crypto.randomUUID()
}
async function pay() {
  if (__WEACT_BACKEND__ === 'api' || !permitted.value || busy.value || !canPay.value || !token.value)
    return
  busy.value = true
  error.value = ''
  try {
    const { counterPayment } = await import('../../../../../packages/mocks/src/counter')
    receipt.value = await counterPayment(
      localStorage,
      sessionStorage.getItem('weact:admin:token') ?? '',
      {
        requestId: token.value,
        visitor: visitor.value,
        items: items.value.map(({ productId, skuId, quantity, unitPrice }) => ({
          productId,
          skuId,
          quantity,
          unitPrice,
        })),
      },
    )
    items.value = []
    term.value = ''
    token.value = ''
    products.value = await props.api.products()
  } catch (e) {
    error.value = failureText(e)
  } finally {
    busy.value = false
  }
}
onMounted(load)
</script>
<template>
  <el-result v-if="!permitted" icon="warning" title="当前仅限云总店授权账号模拟收银" />
  <template v-else>
    <div class="page-head">
      <div>
        <h1>微动收银</h1>
        <p>云总店 · 微信刷卡自提演练，仅使用示例顾客和模拟付款码。</p>
      </div>
      <el-button :icon="RefreshCw" :loading="busy" @click="load">刷新库存</el-button>
    </div>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <div v-if="receipt" class="success">
      已模拟收款 {{ money(receipt.paidAmount) }} · {{ receipt.number }}
      <el-button link type="primary" @click="detail = true">查看本单</el-button>
      <el-button
        link
        type="primary"
        @click="$router.push({ path: '/payments', query: { number: receipt.number } })"
        >支付通知</el-button
      >
    </div>
    <div class="desk" v-loading="busy">
      <section>
        <el-input
          v-model="term"
          clearable
          placeholder="货号、商品名称或规格条形码"
          @keyup.enter="matches.length === 1 && choose(matches[0])"
        />
        <div class="grid">
          <button
            v-for="p in matches"
            :key="p.id"
            :disabled="busy"
            type="button"
            class="item"
            @click="choose(p)"
          >
            <img :src="p.image" alt="" /><span
              ><small>{{ p.code }}</small
              ><strong>{{ p.name }}</strong
              ><b>{{ money(p.price) }}</b></span
            >
          </button>
        </div>
        <el-empty v-if="!matches.length && !busy" description="没有匹配的在售商品" />
      </section>
      <section>
        <h3>
          收银清单 <small>{{ items.length }} 个规格</small>
        </h3>
        <el-empty v-if="!items.length" description="从左侧选购商品及规格" :image-size="72" />
        <article v-for="(line, i) of items" :key="line.productId + '/' + line.skuId">
          <div>
            <strong>{{ line.name }}</strong><small
              >{{ line.color }} · {{ line.size }}　{{ money(line.unitPrice) }}</small
            ><em v-if="line.quantity > remaining(line)">库存不足，请移除重选</em>
          </div>
          <el-input-number
            v-model="line.quantity"
            :min="1"
            :max="Math.max(1, remaining(line))"
            :precision="0"
            size="small"
            aria-label="收银件数"
          />
          <el-button link type="danger" @click="items.splice(i, 1)">移除</el-button>
        </article>
        <div class="sum">
          应收 <b>{{ money(total) }}</b>
        </div>
        <el-select aria-label="示例顾客" v-model="visitor"
          ><el-option label="小川（样例） · 139****0001" value="A" /><el-option
            label="阿岚（样例） · 139****0002"
            value="B"
        /></el-select>
        <footer>
          <el-button :icon="ScanLine" :disabled="!canPay || busy" @click="scan">{{
            token ? '已模拟扫码' : '模拟扫码'
          }}</el-button>
          <el-button type="primary" :disabled="!token || !canPay || busy" @click="pay"
            >确认模拟收款</el-button
          >
        </footer>
        <small>成功后生成待接单的自提订单，并同步更新演示库存。不会发送通知或扣款。</small>
      </section>
    </div>
    <el-dialog
      v-if="selected"
      :model-value="true"
      :title="selected.name"
      width="min(480px,94vw)"
      @close="selected = undefined"
    >
      <el-radio-group v-model="choice" class="specs"
        ><el-radio
          v-for="s in selected.skus"
          :key="s.id"
          :value="s.id"
          border
          :disabled="available(selected, s) <= 0"
          >{{ s.color }} · {{ s.size }}　可选 {{ available(selected, s) }} 件</el-radio
        ></el-radio-group
      >
      <div class="sum">
        购买件数
        <el-input-number v-model="qty" :min="1" :max="Math.max(1, availableQty)" :precision="0" />
      </div>
      <template #footer
        ><el-button @click="selected = undefined">取消</el-button
        ><el-button type="primary" :disabled="!qty || qty > availableQty" @click="add"
          >加入清单</el-button
        ></template
      >
    </el-dialog>
    <OrderDetail
      v-if="detail && receipt"
      :order="receipt"
      :actions="[]"
      :editing="false"
      @close="detail = false"
    />
  </template>
</template>
<style scoped>
.desk {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(330px, 1fr);
  gap: 18px;
  align-items: start;
}
section,
.success {
  padding: 20px;
  background: white;
  border-radius: 14px;
  border: 1px solid var(--el-border-color-lighter);
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(205px, 100%), 1fr));
  gap: 12px;
  margin-top: 18px;
}
.item {
  display: flex;
  text-align: left;
  align-items: center;
  gap: 12px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 10px;
  background: none;
  cursor: pointer;
  padding: 10px;
  color: inherit;
  font: inherit;
}
.item:hover {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
img {
  width: 62px;
  height: 82px;
  border-radius: 7px;
  object-fit: cover;
}
small {
  display: block;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.7;
}
b {
  display: block;
  margin-top: 6px;
  color: var(--el-color-primary);
}
h3,
.sum,
article,
footer {
  display: flex;
  gap: 10px;
  align-items: center;
  justify-content: space-between;
}
h3 {
  font-size: 16px;
  margin: 0;
}
article {
  padding: 16px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
article div:first-child {
  flex: 1;
}
.sum {
  margin: 18px 0;
}
.sum b {
  font-size: 23px;
}
footer {
  margin: 16px 0;
}
.specs {
  gap: 10px;
}
.specs :deep(.el-radio) {
  margin: 0;
}
.success {
  background: #eefaf3;
  color: #167846;
  margin-bottom: 16px;
}
em {
  font-size: 12px;
  color: var(--el-color-danger);
}
@media (max-width: 1000px) {
  .desk {
    grid-template-columns: 1fr;
  }
}
</style>
