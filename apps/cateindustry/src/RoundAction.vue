<script setup lang="ts">
import { ChevronRight } from '@lucide/vue'

defineProps<{ waiting: boolean; busy: boolean }>()
defineEmits<{ extra: [] }>()
</script>

<template>
  <aside class="round-action">
    <div>
      <strong>{{ waiting ? '等待门店接单' : '门店已接单' }}</strong>
      <p>追加菜品另记一轮。</p>
    </div>
    <button type="button" :disabled="busy" @click="$emit('extra')">
      继续加餐<ChevronRight :size="16" aria-hidden="true" />
    </button>
  </aside>
</template>

<style scoped>
.round-action {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--pine);
  background: #e5eee5;
  margin: 12px 0 4px;
  padding: 11px 12px;
  border-radius: 12px;
}
.round-action p {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.5;
}
.round-action button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  flex-shrink: 0;
  min-height: 42px;
  padding: 0 11px;
  border-radius: 22px;
  font-size: 13px;
  font-weight: 600;
  color: var(--paper);
  background: var(--pine);
}
</style>
