<script setup lang="ts">
import { ref, watch } from 'vue'
import { RefreshCw, Search } from '@lucide/vue'
const props = defineProps<{ page: number; term: string; more: boolean; busy: boolean }>()
const emit = defineEmits<{ load: [page: number, term: string, productId: string]; refresh: [] }>()
const text = ref(props.term)
watch(
  () => props.term,
  (t) => (text.value = t),
)
</script>
<template>
  <form class="stock-query" @submit.prevent="emit('load', 1, text.trim(), '')">
    <el-input
      v-model="text"
      clearable
      :prefix-icon="Search"
      placeholder="商品名称、货号或规格编号"
      maxlength="100"
    />
    <el-button native-type="submit" :disabled="busy">查询库存</el-button>
    <el-button :disabled="busy" @click="emit('refresh')"><RefreshCw :size="14" />刷新库存</el-button>
    <template v-if="more || page > 1">
      <el-button :disabled="busy || page === 1" @click="emit('load', page - 1, term, '')"
        >上一页</el-button
      >
      <span>规格第 {{ page }} 页</span>
      <el-button :disabled="busy || !more" @click="emit('load', page + 1, term, '')">下一页</el-button>
    </template>
  </form>
</template>
<style scoped>
.stock-query {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 16px;
  font-size: 13px;
  color: #687b93;
}
.el-input {
  max-width: 300px;
}
.el-button {
  margin: 0;
}
svg {
  margin-right: 5px;
}
</style>
