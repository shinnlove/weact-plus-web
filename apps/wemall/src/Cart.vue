<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Stepper as VanStepper, showConfirmDialog, showToast } from 'vant'
import { Check, ChevronDown, MapPin, Trash2, ShoppingBag } from '@lucide/vue'
import { useShop, productPath } from './shop'
import { errorText, money } from './format'
import Notice from './Notice.vue'

const shop = useShop()
const router = useRouter()
type Row = (typeof shop.cartRows)[number]
const busy = ref(false)
const error = ref('')
const checked = ref<string[]>([])
const chosen = computed(() =>
  shop.cartRows.filter((r) => r.valid && checked.value.includes(r.line.skuId)),
)
const mode = computed(() => chosen.value[0]?.product?.delivery)
const all = computed(
  () =>
    !!chosen.value.length &&
    eligible()
      .slice(0, 100)
      .every((r) => checked.value.includes(r.line.skuId)),
)
const total = computed(
  () =>
    chosen.value.reduce(
      (sum, r) => sum + Math.round((r.product?.price || 0) * 100) * r.line.quantity,
      0,
    ) / 100,
)
const pieces = computed(() => chosen.value.reduce((sum, r) => sum + r.line.quantity, 0))
const mixed = computed(
  () => new Set(shop.cartRows.filter((r) => r.valid).map((r) => r.product?.delivery)).size > 1,
)
function eligible() {
  const valid = shop.cartRows.filter((r) => r.valid)
  const delivery = mode.value || valid[0]?.product?.delivery
  return valid.filter((r) => r.product?.delivery === delivery)
}
function toggleAll() {
  checked.value = all.value
    ? []
    : eligible()
        .slice(0, 100)
        .map((r) => r.line.skuId)
}
function toggle(row: Row) {
  if (!row.valid) return
  const id = row.line.skuId
  if (checked.value.includes(id)) checked.value = checked.value.filter((item) => item !== id)
  else if (mode.value && row.product?.delivery !== mode.value)
    showToast('仅限自提商品请单独下单，请先取消其他勾选')
  else if (chosen.value.length >= 100) showToast('一笔订单最多可选 100 个规格')
  else checked.value.push(id)
}
async function refresh() {
  busy.value = true
  error.value = ''
  checked.value = []
  try {
    await shop.refresh()
    toggleAll()
  } catch (e) {
    error.value = errorText(e)
  } finally {
    busy.value = false
  }
}
onMounted(refresh)
async function remove(row: Row) {
  try {
    await showConfirmDialog({
      title: '移除商品',
      message: '确定从购物车移除「' + row.line.name + '」？',
      confirmButtonText: '移除',
    })
    await shop.remove(row.line)
    checked.value = checked.value.filter((id) => id !== row.line.skuId)
  } catch (e) {
    if (e instanceof Error) showToast(errorText(e))
  }
}
const updating = ref(false)
async function change(row: Row, value: string | number) {
  const n = Number(value)
  if (!Number.isInteger(n) || n < 1 || n > row.limit) return
  if (updating.value) return
  updating.value = true
  try {
    await shop.update(row.line, n)
  } catch (e) {
    showToast(errorText(e))
  } finally {
    updating.value = false
  }
}
function checkout() {
  if (!chosen.value.length || busy.value) return
  shop.checkout(
    chosen.value.map((r) => r.line),
    true,
  )
  router.push('/checkout')
}
</script>
<template>
  <main class="screen narrow cart">
    <header class="split">
      <h1 class="display">
        购物车 <small>{{ shop.count }}</small>
      </h1>
      <button class="link" aria-label="切换门店" @click="shop.sheet = 'store'">
        <MapPin :size="16" />{{ shop.store?.name }}<ChevronDown :size="14" />
      </button>
    </header>
    <Notice v-if="error || busy" :busy="busy" title="未能刷新购物车" :hint="error">
      <button class="button outline" @click="refresh">重试</button>
    </Notice>
    <Notice
      v-else-if="!shop.cartRows.length"
      title="本店购物车还是空的"
      hint="挑几件喜欢的衣服，留在这里慢慢选。"
    >
      <template #icon><ShoppingBag :size="36" color="var(--muted-gold)" /></template>
      <RouterLink class="button" to="/category">去逛逛</RouterLink>
    </Notice>
    <template v-else>
      <p v-if="mixed" class="hint">仅自提商品需单独下单。取消当前勾选后，可选另一类商品。</p>
      <article class="row" v-for="row in shop.cartRows" :key="row.line.skuId">
        <button
          class="tick"
          role="checkbox"
          :aria-checked="row.valid && checked.includes(row.line.skuId)"
          :disabled="!row.valid"
          :aria-label="'选择' + row.line.name + row.line.size"
          @click="toggle(row)"
        >
          <Check :size="13" />
        </button>
        <RouterLink v-if="row.product" :to="productPath(row.product.id)"
          ><img v-if="row.product.image" :src="row.product.image" :alt="row.product.name" />
          <span v-else class="missing">暂无商品图</span>
        </RouterLink>
        <span v-else class="missing">已下架</span>
        <div class="stretch">
          <div class="split">
            <h2 class="clamp">{{ row.product?.name || row.line.name }}</h2>
            <button class="icon" :aria-label="'移除' + row.line.name" @click="remove(row)">
              <Trash2 :size="16" />
            </button>
          </div>
          <div class="muted">
            {{ [row.line.color, row.line.size].filter(Boolean).join(' / ') }}
            <span class="accent" v-if="row.product?.delivery === 'pickup'"> · 仅自提</span>
          </div>
          <div class="split sub">
            <span class="price" v-if="row.product">{{ money(row.product.price) }}</span>
            <VanStepper
              v-if="row.valid"
              :model-value="row.line.quantity"
              integer
              :max="row.limit"
              :disabled="updating"
              button-size="26"
              input-width="31"
              @change="change(row, $event)"
            />
            <button v-else-if="row.limit" class="link accent" @click="change(row, row.limit)">
              仅余 {{ row.limit }} 件，调整数量
            </button>
            <span v-else class="muted"
              >{{ row.product ? '已售罄' : '本店暂无此商品' }} × {{ row.line.quantity }}</span
            >
          </div>
        </div>
      </article>
      <footer class="fixed-bar split">
        <button class="row" role="checkbox" :aria-checked="all" @click="toggleAll">
          <span class="tick" :aria-checked="all"><Check :size="13" /></span
          >{{ mixed ? '同类全选' : '全选' }}
        </button>
        <div class="stretch sum">
          <span>合计　</span><b class="price">{{ money(total) }}</b>
          <p class="muted">不含运费</p>
        </div>
        <button class="button" :disabled="!pieces || updating" @click="checkout">
          去结算 ({{ pieces }})
        </button>
      </footer>
    </template>
  </main>
</template>
<style scoped>
.cart {
  padding-bottom: calc(145px + var(--safe));
}
header {
  padding: 17px var(--edge);
}
h1 small {
  font: 15px var(--sans);
  color: var(--muted);
}
.hint {
  padding: 11px var(--edge);
  background: var(--oat);
  color: var(--accent);
  font-size: 12px;
  line-height: 1.7;
}
article {
  margin-inline: var(--edge);
  border-top: 1px solid var(--rule);
  padding: 19px 0;
  gap: 13px;
}
article img,
.missing {
  width: clamp(74px, 22vw, 114px);
  aspect-ratio: 4/5;
  object-fit: contain;
  background: var(--oat);
}
.missing {
  display: grid;
  place-items: center;
  color: var(--muted);
}
.tick {
  display: grid;
  place-items: center;
  position: relative;
  width: 19px;
  height: 19px;
  border: 1px solid #b6ada4;
  border-radius: 50%;
  color: transparent;
  flex: none;
}
.tick::after {
  content: '';
  position: absolute;
  inset: -10px;
}
.tick[aria-checked='true'] {
  background: var(--ink);
  color: white;
  border-color: var(--ink);
}
.tick:disabled {
  background: var(--rule);
}
h2 {
  font-size: 15px;
  font-weight: 500;
}
.icon {
  margin: -7px -10px -5px 0;
  color: var(--muted);
}
.sub {
  margin-top: 19px;
}
footer {
  bottom: calc(60px + var(--safe));
  padding-bottom: 10px;
}
.sum {
  text-align: right;
  font-size: 12px;
}
.sum b {
  font-size: 18px;
}
@media (max-width: 365px) {
  article {
    gap: 9px;
  }
  article img,
  .missing {
    width: 66px;
  }
  .sub {
    gap: 5px;
    font-size: 13px;
  }
  .sum b {
    font-size: 15px;
  }
  footer {
    gap: 6px;
  }
  .button {
    padding-inline: 8px;
  }
}
</style>
