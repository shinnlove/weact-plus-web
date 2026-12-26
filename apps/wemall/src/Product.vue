<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Heart, ChevronRight, ShoppingBag, X, Store } from '@lucide/vue'
import {
  Popup as VanPopup,
  Swipe as VanSwipe,
  SwipeItem as VanSwipeItem,
  Stepper as VanStepper,
  showImagePreview,
  showToast,
} from 'vant'
import type { MallProduct } from '@weact/api'
import { api, demo, available, useShop } from './shop'
import { money, errorText } from './format'
import PageHeader from './PageHeader.vue'
import Grid from './Grid.vue'
import ReviewFeed from './ReviewFeed.vue'
import Notice from './Notice.vue'

const shop = useShop()
const router = useRouter()
const route = useRoute()
const loading = ref(true)
const error = ref('')
const product = ref<MallProduct>()
const dialog = ref<'' | 'buy' | 'cart'>('')
const color = ref('')
const size = ref('')
const quantity = ref(1)
const index = ref(0)
const photos = computed(() =>
  product.value?.images.length
    ? product.value.images
    : product.value?.image
      ? [product.value.image]
      : [],
)
const skus = computed(() => product.value?.skus || [])
const colors = computed(() => [...new Set(skus.value.map((s) => s.color))])
const options = computed(() => skus.value.filter((s) => s.color === color.value))
const selected = computed(() => options.value.find((s) => s.size === size.value))
const max = computed(() => selected.value?.stock || 0)
const related = computed(() =>
  shop.products
    .filter((p) => p.id !== product.value?.id && p.category === product.value?.category)
    .slice(0, 4),
)
function delivery(p: MallProduct) {
  const freight = p.postage === 'free' ? '快递包邮' : '运费以结算为准'
  if (demo && ['online', 'cloud'].includes(p.storeId)) return freight + ' · 仅支持快递配送'
  return p.delivery === 'pickup' ? '仅支持到店自提' : freight + ' · 支持到店自提'
}
function preview(list: string[], start: number) {
  showImagePreview({ images: list, startPosition: start, closeable: false })
}
async function load() {
  loading.value = true
  error.value = ''
  try {
    const result = await api.product(shop.storeId, String(route.params.id))
    if (result.storeId !== shop.storeId) throw new Error('此商品不在本店销售')
    product.value = result
    const first = result.skus.find((s) => s.stock > 0) || result.skus[0]
    color.value = first?.color || ''
    size.value = first?.size || ''
  } catch (e) {
    error.value = errorText(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(color, () => {
  if (!selected.value?.stock) size.value = options.value.find((s) => s.stock > 0)?.size || ''
})
watch(selected, () => {
  quantity.value = 1
})
const adding = ref(false)
async function confirm() {
  if (adding.value) return
  const p = product.value
  const sku = selected.value
  if (!p || !sku || !dialog.value || quantity.value < 1 || quantity.value > max.value) return
  adding.value = true
  const direct = dialog.value !== 'cart'
  try {
    const row =
      direct && !demo && shop.online
        ? { cartid: '-1', productId: p.id, skuId: sku.id, quantity: quantity.value }
        : await shop.add(p, sku.id, quantity.value)
    if (!row) return
    if (direct) {
      shop.checkout([row], false)
      router.push('/checkout')
    } else showToast('已加入购物车')
  } catch (e) {
    showToast(errorText(e))
    return
  } finally {
    adding.value = false
  }
  quantity.value = 1
  dialog.value = ''
}
</script>
<template>
  <main class="screen detail">
    <PageHeader title="商品详情" />
    <Notice v-if="loading || !product" :busy="loading" title="无法查看商品" :hint="error">
      <button class="button outline" @click="load">重试</button>
      <RouterLink to="/category" class="link">看看其他商品</RouterLink>
    </Notice>
    <template v-else>
      <section class="overview">
        <div class="gallery">
          <VanSwipe
            v-if="photos.length"
            :show-indicators="false"
            :loop="photos.length > 1"
            @change="index = $event"
          >
            <VanSwipeItem v-for="(src, i) in photos" :key="i">
              <button :aria-label="'放大商品图 ' + (i + 1)" @click="preview(photos, i)">
                <img :src="src" :alt="product.name" />
              </button>
            </VanSwipeItem>
          </VanSwipe>
          <div v-else class="missing-photo muted">
            <ShoppingBag :size="40" :stroke-width="1" />暂无商品图
          </div>
          <small v-if="photos.length > 1">{{ index + 1 }} / {{ photos.length }}</small>
        </div>
        <div class="intro">
          <div class="split">
            <h1 class="display">{{ product.name }}</h1>
            <button
              class="icon"
              aria-label="收藏"
              :aria-pressed="shop.likes.includes(product.id)"
              @click="shop.toggleLike(product.id)"
            >
              <Heart :size="21" :fill="shop.likes.includes(product.id) ? 'currentColor' : 'none'" />
            </button>
          </div>
          <div class="row">
            <strong class="price">{{ money(product.price) }}</strong>
            <s v-if="product.originalPrice && product.originalPrice > product.price" class="muted">{{
              money(product.originalPrice)
            }}</s>
            <span v-if="product.rewardPoints" class="points"
              >每件可获 {{ product.rewardPoints }} 积分</span
            >
          </div>
          <p v-if="product.description">{{ product.description }}</p>
          <div class="info">
            <div class="row"><span>门店</span>{{ shop.store?.name }}</div>
            <div class="row"><span>配送</span>{{ delivery(product) }}</div>
            <button class="row" :disabled="!available(product)" @click="dialog = 'cart'">
              <span>规格</span
              ><b class="stretch">{{
                available(product) ? [color, size].filter(Boolean).join(' / ') || '选择规格' : '已售罄'
              }}</b
              ><ChevronRight v-if="available(product)" :size="16" />
            </button>
          </div>
        </div>
      </section>
      <ReviewFeed
        kind="product"
        :target-id="product.id"
        :store-id="product.storeId"
        :store-name="shop.store?.name || ''"
      />
      <div class="rich">
        <h2 class="display">商品详情</h2>
        <p class="muted">
          货号　{{ product.code }}
          <template v-if="product.material">　·　材质　{{ product.material }}</template>
        </p>
        <template v-for="(block, i) in product.content" :key="i">
          <h3 v-if="block.type === 'heading'">{{ block.value }}</h3>
          <p v-else-if="block.type === 'text'">{{ block.value }}</p>
          <button v-else-if="block.type === 'image'" class="block" @click="preview([block.value], 0)">
            <img loading="lazy" :src="block.value" alt="商品细节" />
          </button>
        </template>
      </div>
      <template v-if="related.length"
        ><h2 class="display more">同类推荐</h2>
        <Grid :products="related"
      /></template>
      <footer class="fixed-bar row">
        <RouterLink to="/" aria-label="店铺"><Store :size="19" />店铺</RouterLink>
        <RouterLink to="/cart" aria-label="购物车"
          ><ShoppingBag :size="19" />购物车<b v-if="shop.count">{{ shop.count }}</b></RouterLink
        >
        <button class="button outline stretch" :disabled="!available(product)" @click="dialog = 'cart'">
          加入购物车
        </button>
        <button class="button stretch" :disabled="!available(product)" @click="dialog = 'buy'">
          {{ available(product) ? '立即购买' : '已售罄' }}
        </button>
      </footer>
      <VanPopup position="bottom" class="sheet" :show="!!dialog" @close="dialog = ''">
        <header class="sheet-head split">
          <h2>{{ dialog === 'buy' ? '立即购买' : '加入购物车' }}</h2>
          <button class="icon" aria-label="关闭" @click="dialog = ''"><X :size="21" /></button>
        </header>
        <div class="row summary">
          <img v-if="product.image" :src="product.image" :alt="product.name" />
          <div>
            <p>{{ product.name }}</p>
            <strong class="price">{{ money(product.price) }}</strong>
            <p class="muted">库存 {{ selected?.stock || 0 }} {{ product.unit || '件' }}</p>
          </div>
        </div>
        <div v-if="colors.length && colors[0]" class="choice">
          <h3>{{ product.kind === 'apparel' ? '颜色' : '款式' }}</h3>
          <button
            v-for="c in colors"
            :key="c"
            :disabled="!skus.some((s) => s.color === c && s.stock)"
            :aria-pressed="c === color"
            @click="color = c"
          >
            {{ c }}
          </button>
        </div>
        <div v-if="options.length && options[0].size" class="choice">
          <h3>{{ product.kind === 'apparel' ? '尺码' : '规格' }}</h3>
          <button
            v-for="s in options"
            :key="s.id"
            :disabled="!s.stock"
            :aria-pressed="s.id === selected?.id"
            @click="size = s.size"
          >
            {{ s.size }}
          </button>
        </div>
        <div class="split units">
          <h3>数量</h3>
          <VanStepper
            v-model="quantity"
            integer
            :max="max || 1"
            :disabled="!max"
            input-width="42px"
            button-size="32px"
          />
        </div>
        <button class="button apply" :disabled="!max || quantity < 1 || quantity > max" @click="confirm">
          确定
        </button>
      </VanPopup>
    </template>
  </main>
</template>
<style scoped>
.gallery {
  position: relative;
  background: var(--oat);
  min-width: 0;
}
.missing-photo {
  display: grid;
  justify-items: center;
  gap: 12px;
  padding: 42px 0;
}
.gallery button {
  display: block;
  width: 100%;
  height: min(119vw, 54svh);
  cursor: zoom-in;
}
.gallery img,
.summary img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.gallery small {
  position: absolute;
  bottom: 15px;
  right: 20px;
  background: #2d292581;
  color: white;
  padding: 5px 10px;
  border-radius: 14px;
}
.intro,
.rich {
  padding: 18px var(--edge);
}
.intro .price {
  font-size: 23px;
}
.intro .icon {
  margin-right: -8px;
}
.intro .icon[aria-pressed='true'] {
  color: #9c422d;
}
.points {
  color: var(--accent);
  font-size: 12px;
}
.intro > p,
.rich p,
.rich h3 {
  line-height: 1.9;
  color: var(--muted);
  margin: 13px 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.info {
  border-top: 1px solid var(--rule);
  margin-top: 17px;
  padding-top: 6px;
}
.info .row {
  min-height: 40px;
  gap: 25px;
  font-size: 13px;
  text-align: left;
  width: 100%;
}
.info span {
  color: var(--muted);
}
.info b {
  font-weight: 400;
}
.rich {
  border-top: 7px solid var(--oat);
  padding-block: 27px;
  max-width: 800px;
  margin: auto;
}
.rich h3 {
  font-size: 16px;
  color: var(--ink);
}
.rich h2,
.more {
  font-size: 19px;
}
.more {
  margin: 18px var(--edge);
}
.block {
  width: 100%;
  display: block;
  cursor: zoom-in;
}
.block img {
  margin: auto;
  object-fit: contain;
}
footer a {
  display: grid;
  justify-items: center;
  position: relative;
  font-size: 11px;
  gap: 3px;
  min-width: 35px;
}
footer a b {
  position: absolute;
  right: -3px;
  top: -5px;
  font-size: 10px;
  background: var(--accent);
  color: white;
  border-radius: 10px;
  padding: 1px 4px;
}
footer .button {
  padding-inline: 5px;
  font-size: 14px;
}
.summary {
  gap: 17px;
}
.summary img {
  width: 79px;
  height: 96px;
  background: var(--oat);
}
.summary .price {
  display: block;
  font-size: 18px;
  margin: 7px 0;
}
.choice,
.units {
  margin-top: 21px;
}
.choice h3,
.units h3 {
  font-size: 14px;
  font-weight: 500;
}
.choice button {
  margin: 10px 9px 0 0;
  background: var(--oat);
  border: 1px solid transparent;
  min-width: 54px;
  padding: 9px 15px;
}
.choice button[aria-pressed='true'] {
  color: var(--paper);
  background: var(--ink);
}
.choice button:disabled {
  opacity: 0.4;
  text-decoration: line-through;
}
.apply {
  width: 100%;
  margin-top: 24px;
}
@media (min-width: 760px) {
  .overview {
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: center;
    padding: 22px var(--edge);
  }
  .gallery button {
    height: min(57vw, 620px);
  }
  .intro {
    padding-right: 0;
  }
  .rich {
    margin-top: 25px;
  }
}
</style>
