<script setup lang="ts">
import type { Redemption } from '@weact/api'
defineProps<{ order: Redemption }>()
</script>
<template>
  <div class="row">
    <img :src="order.image" :alt="order.productName" />
    <div class="stretch">
      <h3>{{ order.productName }}</h3>
      <p class="muted">{{ [order.color, order.size].filter(Boolean).join(' / ') }}</p>
    </div>
    <div class="price">
      <strong>{{ order.points }} 积分</strong>
      <p class="muted">× {{ order.amount ?? 1 }}</p>
    </div>
  </div>
</template>
<style scoped>
.row {
  gap: 14px;
  padding: 6px 0;
}
img {
  width: 70px;
  aspect-ratio: 4/5;
  object-fit: contain;
  background: var(--oat);
}
h3 {
  font-size: 15px;
  font-weight: 500;
}
.price {
  text-align: right;
  color: var(--accent);
}
p {
  margin-top: 6px;
}
</style>
