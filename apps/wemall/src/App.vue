<script setup lang="ts">
import { watch } from 'vue'
import { useRoute } from 'vue-router'
import { House, LayoutGrid, ShoppingBag, UserRound, X, Check, Store } from '@lucide/vue'
import { Popup as VanPopup } from 'vant'
import { shopLink } from './live/context'
import { demo, useShop } from './shop'
import Notice from './Notice.vue'
import GuidePicker from './GuidePicker.vue'

const route = useRoute()
const shop = useShop()
const tabs = [
  { name: '精选', path: '/', icon: House },
  { name: '分类', path: '/category', icon: LayoutGrid },
  { name: '购物车', path: '/cart', icon: ShoppingBag },
  { name: '我的', path: '/me', icon: UserRound },
]
// 门店查询可直接从品牌入口打开，无需先读旧版商品、购物车接口。
watch(
  () => route.meta.directory,
  (directory) => {
    if (!directory && !shop.ready && !shop.loading) void shop.start()
  },
  { immediate: true },
)
watch(
  () => route.path,
  () => {
    shop.sheet = ''
  },
)
</script>
<template>
  <RouterView v-if="route.meta.directory" :key="route.fullPath" />
  <Notice
    v-else-if="!shop.ready"
    :busy="shop.loading || !shop.failure"
    title="店铺暂时无法加载"
    :hint="shop.failure"
  >
    <button class="button outline" @click="shop.start">重新加载</button>
  </Notice>
  <template v-else>
    <RouterView :key="route.path + ':' + shop.storeId" />
    <nav v-if="route.meta.nav" class="bottom" aria-label="商城导航">
      <RouterLink v-for="item in tabs" :key="item.path" :to="item.path">
        <component :is="item.icon" :size="22" />
        <small>{{ item.name }}</small>
        <b v-if="item.path === '/cart' && shop.count">{{ shop.count > 99 ? '99+' : shop.count }}</b>
      </RouterLink>
    </nav>
    <GuidePicker
      v-if="!shop.online && shop.sheet === 'guide' && shop.store"
      :store="shop.store"
      @close="shop.sheet = ''"
    />
    <VanPopup
      :show="shop.sheet === 'store'"
      position="bottom"
      class="sheet"
      :close-on-click-overlay="!shop.loading"
      @update:show="shop.sheet = ''"
    >
      <header class="sheet-head split">
        <h2>切换门店</h2>
        <button aria-label="关闭" class="icon" :disabled="shop.loading" @click="shop.sheet = ''">
          <X :size="21" />
        </button>
      </header>
      <p class="muted">云总店提供线上配送，实体分店可选专属导购。各店库存和购物车独立。</p>
      <button
        v-for="store in shop.stores"
        :key="store.id"
        class="pick row"
        :disabled="shop.loading"
        @click="shop.switchStore(store.id)"
      >
        <Store :size="19" /><span class="stretch">{{ store.name }}</span
        ><Check v-if="shop.storeId === store.id" :size="19" />
      </button>
      <a v-if="!demo" class="pick row" :href="shopLink()"><Store :size="19" /> 查看所有实体门店与地址</a>
      <RouterLink v-else class="pick row" :to="{ path: '/stores', query: { eid: route.query.eid } }"
        ><Store :size="19" /> 查看所有实体门店与地址</RouterLink
      >
      <p v-if="shop.failure" class="failure">{{ shop.failure }}</p>
    </VanPopup>
  </template>
</template>
<style scoped>
.bottom {
  display: flex;
  align-items: center;
  position: fixed;
  z-index: 18;
  bottom: 0;
  left: 0;
  right: 0;
  margin: auto;
  max-width: var(--width);
  height: calc(60px + var(--safe));
  padding-bottom: var(--safe);
  background: var(--paper);
  box-shadow: 0 -1px var(--rule);
}
.bottom a {
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 100%;
  color: #80786f;
}
.bottom small {
  font-size: 11px;
  line-height: 1.1;
  letter-spacing: 0.05em;
}
.bottom .router-link-active {
  color: var(--ink);
}
.bottom .router-link-active svg {
  stroke-width: 2;
}
.bottom .router-link-active small {
  font-weight: 600;
}
.bottom b {
  position: absolute;
  top: 4px;
  left: calc(50% + 4px);
  min-width: 16px;
  padding: 0 4px;
  background: var(--accent);
  color: white;
  font-size: 10px;
  text-align: center;
  border: 1px solid var(--paper);
  line-height: 15px;
  border-radius: 10px;
}
.pick {
  width: 100%;
  padding: 19px 0;
  font-size: 15px;
  text-align: left;
  border-bottom: 1px solid var(--rule);
}
@media (min-width: 760px) {
  .bottom {
    padding-inline: 15%;
    box-shadow:
      0 -1px var(--rule),
      0 -8px 24px #4c382108;
  }
  .bottom a {
    gap: 11px;
    flex-direction: row;
  }
  .bottom small {
    font-size: 14px;
  }
  .bottom b {
    left: calc(50% - 16px);
    top: 8px;
  }
}
</style>
