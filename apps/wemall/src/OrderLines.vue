<script setup lang="ts">
import type { MallOrderLine } from '@weact/api'
import { money } from './format'
defineProps<{ items: MallOrderLine[] }>()
</script>
<template>
  <div class="items">
    <div v-for="line in items" :key="line.skuId" class="row">
      <img v-if="line.image" :src="line.image" :alt="line.name" />
      <div class="stretch">
        <h3>{{ line.name }}</h3>
        <p class="muted">{{ [line.color, line.size].filter(Boolean).join(' / ') }}</p>
      </div>
      <div>
        <span class="price">{{ money(line.unitPrice) }}</span>
        <p class="muted">× {{ line.quantity }}</p>
      </div>
    </div>
  </div>
</template>
<style scoped>
.items {
  display: grid;
  gap: 16px;
}
.row {
  gap: 15px;
}
img {
  width: 74px;
  aspect-ratio: 4/5;
  object-fit: contain;
  background: var(--oat);
}
h3 {
  font-size: 15px;
  font-weight: 500;
  overflow-wrap: anywhere;
}
.row div:last-child {
  text-align: right;
}
p {
  margin-top: 7px;
}
</style>
