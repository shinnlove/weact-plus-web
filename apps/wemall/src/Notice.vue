<script setup lang="ts">
import { ShoppingBag } from '@lucide/vue'
import { Loading as VanLoading } from 'vant'
defineProps<{ busy?: boolean; title?: string; hint?: string }>()
</script>
<template>
  <div class="notice" role="status">
    <VanLoading v-if="busy" size="25" color="var(--muted)" vertical>加载中</VanLoading>
    <template v-else>
      <slot name="icon"><ShoppingBag :size="34" color="var(--muted-gold)" /></slot>
      <h2>{{ title }}</h2>
      <p v-if="hint" class="muted">{{ hint }}</p>
      <slot />
    </template>
  </div>
</template>
<style scoped>
.notice {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: 68px 25px;
  gap: 14px;
  overflow-wrap: anywhere;
}
h2 {
  font-size: 16px;
  font-weight: 500;
}
p {
  margin: -7px 0 6px;
}
</style>
