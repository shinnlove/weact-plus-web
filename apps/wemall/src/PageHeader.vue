<script setup lang="ts">
import { ChevronLeft, House } from '@lucide/vue'
import { useRouter } from 'vue-router'
const props = withDefaults(defineProps<{ title: string; fallback?: string; canGoBack?: boolean }>(), {
  canGoBack: true,
})
const router = useRouter()
function back() {
  if (props.canGoBack !== false && window.history.state?.back) router.back()
  else router.replace(props.fallback || '/')
}
</script>
<template>
  <header class="page-header">
    <button class="icon" aria-label="返回" @click="back"><ChevronLeft :size="23" /></button>
    <h1 class="clamp">{{ title }}</h1>
    <slot
      ><RouterLink to="/" class="icon" aria-label="回到首页"><House :size="20" /></RouterLink
    ></slot>
  </header>
</template>
<style scoped>
.page-header {
  position: sticky;
  top: 0;
  z-index: 10;
  display: grid;
  grid-template-columns: 64px 1fr 64px;
  align-items: center;
  justify-items: center;
  padding: 0 max(0px, calc(var(--edge) - 20px));
  height: 54px;
  background: var(--paper);
  border-bottom: 1px solid var(--rule);
}
h1 {
  max-width: 100%;
  font-size: 17px;
  font-weight: 500;
  letter-spacing: 0.05em;
}
</style>
