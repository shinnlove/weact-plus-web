<script setup lang="ts">
import { ChevronRight, RefreshCw } from '@lucide/vue'

defineProps<{ waiting: boolean; busy: boolean }>()
defineEmits<{ refresh: []; extra: [] }>()
</script>

<template>
  <aside class="round-action" :class="{ waiting }">
    <div>
      <strong>{{ waiting ? '等待门店接单' : '门店已接单' }}</strong>
      <p>{{ waiting ? '接单后就能继续加餐。' : '不用先结账，新菜另记一轮。' }}</p>
    </div>
    <button v-if="waiting" type="button" :disabled="busy" @click="$emit('refresh')">
      <RefreshCw :size="14" aria-hidden="true" />刷新状态
    </button>
    <button v-else type="button" :disabled="busy" @click="$emit('extra')">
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
.waiting {
  background: #fbf1df;
  color: #744617;
}
.waiting button {
  color: inherit;
  background: var(--paper);
  border: 1px solid #ead4b1;
}
</style>
