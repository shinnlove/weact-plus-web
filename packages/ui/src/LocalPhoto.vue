<script setup lang="ts">
import { ref } from 'vue'
import { previewCover } from './previewCover'
const model = defineModel<string>()
defineProps<{ label: string }>()
const loading = ref(false)
const error = ref('')
async function choose(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || loading.value) return
  error.value = ''
  loading.value = true
  try {
    model.value = await previewCover(file)
  } catch (e) {
    error.value = e instanceof Error ? e.message : '图片读取失败'
  } finally {
    loading.value = false
  }
}
</script>
<template>
  <div class="local-photo">
    <img v-if="model" :src="model" :alt="label + '预览'" />
    <label
      >{{ loading ? '图片处理中…' : model ? '重新选择' : label }}
      <input
        type="file"
        :aria-label="label"
        :disabled="loading"
        accept="image/png,image/jpeg,image/webp"
        @change="choose"
    /></label>
    <el-button v-if="model" :disabled="loading" link type="danger" @click="model = ''">移除</el-button>
    <small v-if="error" role="alert">{{ error }}</small>
  </div>
</template>
<style scoped>
.local-photo {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
label {
  display: inline-block;
  padding: 4px 12px;
  font-size: 13px;
  color: var(--accent);
  background: var(--soft);
  cursor: pointer;
  border-radius: 6px;
  position: relative;
}
input {
  cursor: pointer;
  opacity: 0;
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
label:focus-within {
  outline: 2px solid currentColor;
}
img {
  height: 52px;
  max-width: 116px;
  object-fit: cover;
  border-radius: 6px;
}
small {
  color: #b4232b;
}
</style>
