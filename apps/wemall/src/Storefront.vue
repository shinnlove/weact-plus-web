<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  MapPin,
  Heart,
  Search,
  TicketPercent,
  Truck,
  UserRoundCheck,
} from '@lucide/vue'
import { useShop } from './shop'
import Grid from './Grid.vue'
import Notice from './Notice.vue'
import hero from './assets/hero.webp'

const shop = useShop()
const filters = [
  { name: '店铺精选', id: 'all' },
  { name: '新品上架', id: 'new' },
  { name: '特价促销', id: 'preferential' },
] as const
const filter = ref<(typeof filters)[number]['id']>('all')
const collections = computed(() => {
  const active = filter.value
  if (active !== 'all') return shop.products.filter((p) => p.tags.includes(active))
  return shop.products
    .slice()
    .sort((a, b) => Number(b.tags.includes('feature')) - Number(a.tags.includes('feature')))
})
</script>
<template>
  <main class="screen">
    <header class="split">
      <button class="row store" aria-label="切换门店" @click="shop.sheet = 'store'">
        <MapPin :size="17" /><span class="clamp">{{ shop.store?.name }}</span
        ><ChevronDown :size="14" />
      </button>
      <h1>素川<small>SUCHUAN</small></h1>
      <div class="icons row">
        <RouterLink class="icon" to="/category?search=1" aria-label="搜索商品"
          ><Search :size="21"
        /></RouterLink>
        <RouterLink class="icon" to="/category?favorite=1" aria-label="我的收藏"
          ><Heart :size="21"
        /></RouterLink>
      </div>
    </header>
    <RouterLink class="hero" to="/category">
      <img :src="hero" alt="" fetchpriority="high" />
      <div>
        <span class="kicker">AUTUMN / WINTER</span>
        <h2>冬日柔序</h2>
        <p>羊毛与羊绒的温暖叠穿</p>
        <span class="explore">探索系列 <ArrowRight :size="16" /></span>
      </div>
    </RouterLink>
    <div class="guide split">
      <span v-if="shop.online" class="row"><Truck :size="18" />品牌直营 · 快递配送</span>
      <button v-else class="row" aria-label="选择导购" @click="shop.sheet = 'guide'">
        <UserRoundCheck :size="18" /><span class="clamp">{{
          shop.guide
            ? '专属导购　' + shop.guide.name
            : shop.previousGuide(shop.storeId, shop.guides)
              ? '确认原导购'
              : '选择导购'
        }}</span>
        <ChevronDown :size="14" />
      </button>
      <RouterLink class="row" to="/coupons"
        ><TicketPercent :size="18" />领券中心<ChevronRight :size="15"
      /></RouterLink>
    </div>
    <div class="choices split">
      <div class="strip">
        <button
          v-for="item in filters"
          :key="item.id"
          :class="{ active: filter === item.id }"
          :aria-pressed="filter === item.id"
          @click="filter = item.id"
        >
          {{ item.name }}
        </button>
      </div>
      <RouterLink class="link" to="/category">全部<ChevronRight :size="15" /></RouterLink>
    </div>
    <Grid v-if="collections.length" :products="collections" />
    <Notice v-else title="本店暂无这类商品"
      ><RouterLink class="button outline" to="/category">查看全部商品</RouterLink></Notice
    >
    <div v-if="collections.length" class="end">
      <RouterLink class="button outline" to="/category">查看全部商品</RouterLink>
    </div>
  </main>
</template>
<style scoped>
header {
  position: relative;
  height: 67px;
  padding: 0 var(--edge);
}
.store {
  max-width: calc(50% - 50px);
  font-size: 13px;
  gap: 3px;
  height: 44px;
}
h1 {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  font: 600 24px/1.25 var(--serif);
  letter-spacing: 0.21em;
  padding-left: 0.21em;
  text-align: center;
}
h1 small {
  display: block;
  font: 500 9px/1.5 var(--sans);
  letter-spacing: 0.25em;
  padding-right: 0.23em;
}
.icons {
  gap: 0;
  margin-right: -9px;
}
.hero {
  width: 100%;
  height: clamp(236px, 72vw, 470px);
  display: flex;
  align-items: center;
  position: relative;
  color: #372d23;
  background: #e8dfd1;
  isolation: isolate;
  overflow: hidden;
}
.hero img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: -2;
  object-position: 62% 38%;
}
.hero::before {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, #f2ebde63, transparent 69%);
  z-index: -1;
}
.hero div {
  padding: 0 7%;
  position: relative;
}
.kicker {
  font-size: clamp(9px, 2.2vw, 13px);
  letter-spacing: 0.19em;
}
.hero h2 {
  font: 500 clamp(30px, 8.2vw, 62px)/1.25 var(--serif);
  margin: 10px 0 8px;
  letter-spacing: 0.08em;
}
.hero p {
  font-size: clamp(12px, 3.1vw, 17px);
  letter-spacing: 0.04em;
}
.explore {
  display: inline-flex;
  gap: 16px;
  align-items: center;
  padding: 6px 0;
  border-bottom: 1px solid;
  margin-top: clamp(19px, 5vw, 44px);
  font-size: clamp(12px, 3vw, 15px);
}
.guide {
  width: 100%;
  padding: 0 var(--edge);
  height: 47px;
  background: var(--oat);
  font-size: 13px;
}
.guide .row {
  height: 100%;
  gap: 6px;
  min-width: 0;
}
.guide a {
  flex: none;
  color: var(--accent);
}
.choices {
  padding: 13px var(--edge) 14px;
  gap: 5px;
}
.choices .link {
  font-size: 12px;
  gap: 1px;
  flex: none;
}
.strip {
  padding: 0;
  gap: clamp(13px, 5.4vw, 38px);
}
.strip button {
  font-size: clamp(13px, 3.7vw, 17px);
}
.strip button.active {
  font-family: var(--serif);
  font-size: clamp(16px, 4.4vw, 20px);
}
.end {
  padding: 35px 0 0;
  text-align: center;
}
@media (min-width: 760px) {
  header {
    height: 76px;
  }
  .store,
  .guide,
  .choices .link {
    font-size: 14px;
  }
  .hero {
    height: clamp(390px, 48vw, 510px);
  }
  .hero img {
    object-position: 60% 12%;
  }
  .choices {
    padding-block: 24px;
  }
  .guide {
    height: 56px;
  }
}
@media (max-width: 355px) {
  .store {
    font-size: 11px;
    gap: 1px;
  }
  .store svg:first-child {
    display: none;
  }
  .choices .link {
    font-size: 11px;
  }
  .strip {
    gap: 11px;
  }
}
</style>
