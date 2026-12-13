<script setup lang="ts">
import { visibleCategories } from '@weact/api'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowDown, ArrowUp, MapPin, Search, ChevronDown, X, Heart } from '@lucide/vue'
import { useShop, available } from './shop'
import Grid from './Grid.vue'
import Notice from './Notice.vue'
const shop = useShop()
const route = useRoute()
const router = useRouter()
const input = ref<HTMLInputElement>()
const keyword = ref(typeof route.query.q === 'string' ? route.query.q : '')
const selected = ref(typeof route.query.category === 'string' ? route.query.category : '')
const order = ref<'default' | 'asc' | 'desc'>('default')
const inStock = ref(false)
const favorites = computed(() => route.query.favorite === '1')
const categories = computed(() => visibleCategories(shop.products))
watch(
  categories,
  (available) => {
    if (shop.ready && selected.value && !available.includes(selected.value)) selected.value = ''
  },
  { immediate: true },
)
const result = computed(() => {
  const term = keyword.value.toLowerCase().trim()
  const list = shop.products.filter(
    (p) =>
      (!favorites.value || shop.likes.includes(p.id)) &&
      (!inStock.value || available(p) > 0) &&
      (!selected.value || selected.value === p.category) &&
      [p.name, p.code, p.category, p.material, ...p.skus.map((s) => s.color)].some((v) =>
        v?.toLowerCase().includes(term),
      ),
  )
  if (order.value !== 'default')
    list.sort((a, b) => (order.value === 'asc' ? a.price - b.price : b.price - a.price))
  return list
})
onMounted(() => {
  if (route.query.search === '1') input.value?.focus()
})
watch([keyword, selected], () => {
  router.replace({
    query: {
      favorite: route.query.favorite,
      q: keyword.value || undefined,
      category: selected.value || undefined,
    },
  })
})
async function reset() {
  await router.replace('/category')
  keyword.value = ''
  selected.value = ''
  inStock.value = false
  order.value = 'default'
}
</script>
<template>
  <main class="screen">
    <div class="head">
      <div class="split heading">
        <h1 class="display">{{ favorites ? '我的收藏' : '商品分类' }}</h1>
        <button class="link" aria-label="切换门店" @click="shop.sheet = 'store'">
          <MapPin :size="16" />{{ shop.store?.name }}<ChevronDown :size="15" />
        </button>
      </div>
      <form class="search row" role="search" @submit.prevent="input?.blur()">
        <Search :size="18" />
        <input
          type="search"
          class="stretch"
          placeholder="搜索店内商品、货号或颜色"
          aria-label="搜索商品"
          ref="input"
          v-model="keyword"
        />
        <button type="button" v-if="keyword" class="icon" aria-label="清空搜索" @click="keyword = ''">
          <X :size="16" />
        </button>
      </form>
      <div class="strip">
        <button :class="{ active: !selected }" @click="selected = ''">全部</button>
        <button
          v-for="c in categories"
          :key="c"
          :class="{ active: selected === c }"
          @click="selected = c"
        >
          {{ c }}
        </button>
      </div>
    </div>
    <div class="split sort">
      <span class="muted">共 {{ result.length }} 款</span>
      <div class="row">
        <button :class="{ chosen: inStock }" :aria-pressed="inStock" @click="inStock = !inStock">
          仅看有货
        </button>
        <button :class="{ chosen: order === 'default' }" @click="order = 'default'">综合</button>
        <button
          :class="{ chosen: order !== 'default' }"
          @click="order = order === 'asc' ? 'desc' : 'asc'"
        >
          价格 <ArrowDown v-if="order === 'desc'" :size="14" /><ArrowUp v-else :size="14" />
        </button>
      </div>
    </div>
    <Grid v-if="result.length" :products="result" />
    <Notice v-else :title="favorites ? '暂无匹配的收藏商品' : '没有符合条件的商品'">
      <template #icon
        ><Heart v-if="favorites" :size="34" color="var(--muted-gold)" /><Search
          v-else
          :size="34"
          color="var(--muted-gold)"
      /></template>
      <button class="button outline" @click="reset">查看全部商品</button>
    </Notice>
  </main>
</template>
<style scoped>
.head {
  position: sticky;
  top: 0;
  z-index: 9;
  padding-top: 14px;
  background: var(--paper);
  border-bottom: 1px solid var(--rule);
}
.heading,
.sort {
  padding: 0 var(--edge);
}
.search {
  background: var(--oat);
  height: 42px;
  margin: 13px var(--edge) 7px;
  padding: 0 12px;
  border-radius: 4px;
}
input {
  border: 0;
  background: transparent;
  height: 100%;
  padding: 0;
  outline: 0;
  font-size: 16px;
}
input::-webkit-search-cancel-button {
  display: none;
}
input::placeholder {
  font-size: 14px;
}
.sort {
  padding-block: 8px;
  color: var(--muted);
  font-size: 13px;
}
.sort button {
  display: inline-flex;
  align-items: center;
  min-height: 35px;
}
.sort .row {
  gap: 20px;
}
.chosen {
  color: var(--ink);
  font-weight: 600;
}
</style>
