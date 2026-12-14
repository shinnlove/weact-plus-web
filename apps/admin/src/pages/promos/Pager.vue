<script setup lang="ts">
import { computed, watch } from 'vue'
const props = defineProps<{ total: number; size: number }>()
const page = defineModel<number>({ required: true })
const pages = computed(() => Math.max(1, Math.ceil(props.total / props.size)))
watch(pages, (value) => {
  if (page.value > value) page.value = value
})
</script>
<template>
  <nav v-if="total" class="pm-inline pager" aria-label="记录分页">
    <span>共 {{ total }} 条</span>
    <template v-if="pages > 1">
      <el-button :disabled="page <= 1" size="small" @click="page--">上一页</el-button>
      <span>{{ page }} / {{ pages }}</span>
      <el-button :disabled="page >= pages" size="small" @click="page++">下一页</el-button>
    </template>
  </nav>
</template>
