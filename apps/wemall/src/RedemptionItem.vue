<script setup lang="ts">
import type { Redemption } from '@weact/api'
defineProps<{ order: Redemption }>()
</script>
<template>
  <template v-if="order.scoreLines && order.scoreLines.length > 1">
    <div class="row" v-for="(line, i) in order.scoreLines" :key="i">
      <div class="stretch">
        <h3>{{ line.name }}</h3>
        <p class="muted">{{ [line.color, line.size].filter(Boolean).join(' / ') }}</p>
      </div>
      <p>{{ line.unitPoints }} 分 × {{ line.amount }}</p>
    </div>
    <div class="price">
      <strong>合计 {{ order.points }} 积分</strong>
    </div>
  </template>
  <div class="row" v-else>
    <img v-if="order.image" :src="order.image" :alt="order.productName" />
    <div class="stretch">
      <h3>{{ order.productName }}</h3>
      <p class="muted">{{ [order.color, order.size].filter(Boolean).join(' / ') }}</p>
    </div>
    <div class="price">
      <strong>{{ order.points }} 积分</strong>
      <p v-if="order.scoreLines?.length" class="muted">
        {{ order.scoreLines[0].unitPoints }} 分 × {{ order.amount }}
      </p>
      <p v-else-if="!order.scoreLines" class="muted">× {{ order.amount ?? 1 }}</p>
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
