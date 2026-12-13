<script setup lang="ts">
import { onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { House, LayoutGrid, ShoppingBag, UserRound, X, Check, Store, UserRoundCheck } from '@lucide/vue'
import { Popup as VanPopup } from 'vant'
import { useShop } from './shop'
import Notice from './Notice.vue'

const route = useRoute()
const shop = useShop()
const tabs = [
  { name: '精选', path: '/', icon: House },
  { name: '分类', path: '/category', icon: LayoutGrid },
  { name: '购物车', path: '/cart', icon: ShoppingBag },
  { name: '我的', path: '/me', icon: UserRound },
]
onMounted(shop.start)
watch(
  () => route.path,
  () => {
    shop.sheet = ''
  },
)
</script>
<template>
  <Notice
    v-if="!shop.ready"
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
    <VanPopup
      :show="!!shop.sheet"
      position="bottom"
      class="sheet"
      :close-on-click-overlay="!shop.loading"
      @close="shop.sheet = ''"
    >
      <header class="sheet-head split">
        <h2>{{ shop.sheet === 'guide' ? '选择导购' : '切换门店' }}</h2>
        <button aria-label="关闭" class="icon" :disabled="shop.loading" @click="shop.sheet = ''">
          <X :size="21" />
        </button>
      </header>
      <template v-if="shop.sheet === 'guide'">
        <p class="muted">{{ shop.store?.name }} · 下单时将记录您选择的导购</p>
        <button
          v-for="person in shop.guides"
          :key="person.id"
          class="pick row"
          @click="shop.selectGuide(person.id)"
        >
          <UserRoundCheck :size="20" /><span class="stretch">{{ person.name }}</span
          ><Check v-if="shop.guide?.id === person.id" :size="19" />
        </button>
        <button class="pick row" @click="shop.selectGuide('')">
          <span class="stretch">暂不选择</span><Check v-if="!shop.guide" :size="19" />
        </button>
      </template>
      <template v-else>
        <p class="muted">各店库存、导购和购物车独立，切换后保留原店购物车。</p>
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
      </template>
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
