<script setup lang="ts">
import { ref } from 'vue'
import { previewCover } from '../cover'
defineProps<{ label: string }>()
const image = defineModel<string>({ required: true })
const issue = ref('')
const loading = ref(false)
async function read(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  loading.value = true
  issue.value = ''
  try {
    image.value = await previewCover(file)
  } catch (err) {
    issue.value = (err as Error).message || '无法读取这张图片'
  } finally {
    input.value = ''
    loading.value = false
  }
}
</script>
<template>
  <div class="pm-field">
    <span>{{ label }}</span>
    <div class="pm-inline">
      <img v-if="image" :src="image" class="thumb" :alt="label" />
      <input
        type="file"
        :aria-label="label"
        :disabled="loading"
        accept="image/png,image/jpeg,image/webp"
        @change="read"
      />
      <el-button v-if="image" link :disabled="loading" @click="image = ''">移除</el-button>
    </div>
    <small v-if="issue" role="alert">{{ issue }}</small>
  </div>
</template>
