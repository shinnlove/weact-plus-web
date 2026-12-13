<script setup lang="ts">
import type { CateDish } from '@weact/api'
defineProps<{ dish: CateDish }>()
function amount(n: number) {
  return n.toFixed(2).replace(/\.00$/, '')
}
</script>
<template>
  <span class="dish-prices">
    <span class="regular-price" v-if="dish.dPrice != null"
      ><small>¥</small>{{ amount(dish.dPrice)
      }}<span class="unit">/ {{ dish.dUnitName || '份' }}</span></span
    >
    <span v-else>价格待确认</span>
    <span
      v-if="dish.dIsSpecial === 1 && dish.dSpecialPrice != null && dish.dSpecialPrice !== dish.dPrice"
      class="member-price"
      >会员 ¥{{ amount(dish.dSpecialPrice) }}</span
    >
  </span>
</template>
