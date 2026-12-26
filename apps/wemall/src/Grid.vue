<script setup lang="ts">
import { Heart, ShoppingBag } from '@lucide/vue'
import type { MallProduct } from '@weact/api'
import { money } from './format'
import { available, productPath, useShop } from './shop'
const shop = useShop()
defineProps<{ products: MallProduct[] }>()
function badge(item: MallProduct) {
  if (item.tags.includes('new')) return '新品'
  if (item.tags.includes('preferential')) return '特价'
  if (item.tags.includes('feature')) return '精选'
  if (item.delivery === 'pickup') return '仅自提'
}
</script>
<template>
  <div class="grid">
    <article v-for="(item, i) in products" :key="item.id" :data-product-id="item.id">
      <RouterLink :to="productPath(item.id)" :aria-label="item.name">
        <figure>
          <img
            v-if="item.image"
            :src="item.image"
            :alt="item.name"
            :loading="i < 4 ? 'eager' : 'lazy'"
          />
          <div v-else class="missing-photo muted">
            <ShoppingBag :size="32" :stroke-width="1" />暂无商品图
          </div>
          <span v-if="!available(item)" class="out">已售罄</span>
          <span v-else-if="badge(item)" class="flag">{{ badge(item) }}</span>
        </figure>
        <h3 class="clamp">{{ item.name }}</h3>
        <div class="row">
          <span class="price">{{ money(item.price) }}</span>
          <s v-if="item.originalPrice && item.originalPrice > item.price" class="muted">{{
            money(item.originalPrice)
          }}</s>
        </div>
      </RouterLink>
      <button
        class="icon love"
        :aria-pressed="shop.likes.includes(item.id)"
        :aria-label="'收藏' + item.name"
        @click="shop.toggleLike(item.id)"
      >
        <Heart :size="18" :fill="shop.likes.includes(item.id) ? 'currentColor' : 'none'" />
      </button>
    </article>
  </div>
</template>
<style scoped>
.grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 22px 12px;
  padding: 0 var(--edge);
}
article,
figure {
  position: relative;
}
figure {
  overflow: hidden;
  aspect-ratio: 4/5;
  background: var(--oat);
}
.missing-photo {
  height: 100%;
  display: grid;
  align-content: center;
  justify-items: center;
  gap: 8px;
}
figure img {
  object-fit: contain;
  width: 100%;
  height: 100%;
  transition: transform 0.6s ease;
}
h3 {
  font-size: 14px;
  margin: 11px 0 5px;
  font-weight: 500;
  line-height: 1.4;
}
.price {
  font-size: 15px;
  letter-spacing: 0.01em;
}
.love {
  position: absolute;
  right: 1px;
  top: 1px;
  color: var(--ink);
  filter: drop-shadow(0 0 3px #ffffffaf);
}
.love[aria-pressed='true'] {
  color: #9c422d;
}
.flag,
.out {
  position: absolute;
  font-size: 11px;
  letter-spacing: 0.08em;
}
.flag {
  left: 10px;
  top: 10px;
  background: var(--paper);
  padding: 4px 7px;
  line-height: 1.2;
}
.out {
  inset: 0;
  display: grid;
  place-items: center;
  background: #2b251d57;
  color: white;
  font-size: 14px;
}
@media (hover: hover) {
  a:hover img {
    transform: scale(1.045);
  }
}
@media (min-width: 680px) {
  .grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 29px 20px;
  }
  h3 {
    font-size: 16px;
  }
}
@media (min-width: 970px) {
  .grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 34px 22px;
  }
}
</style>
