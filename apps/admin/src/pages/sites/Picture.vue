<script setup lang="ts">
import { ref } from 'vue'
import type { Product } from '@weact/api'
import { previewCover } from '../cover'
const props = defineProps<{ products: Product[]; label: string }>()
const model = defineModel<string>({ required: true })
const error = ref('')
const loading = ref(false)
async function upload(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  error.value = ''
  loading.value = true
  try {
    model.value = await previewCover(file)
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    input.value = ''
    loading.value = false
  }
}
</script>
<template>
  <div class="site-field">
    {{ label }}
    <div class="site-line photos">
      <button
        type="button"
        v-for="p in products.slice(0, 5)"
        :key="p.id"
        :aria-label="'使用' + p.name + '图片'"
        :aria-pressed="p.id === model"
        @click="model = p.id"
      >
        <img class="site-thumb" :src="p.image" alt="" />
      </button>
      <img v-if="model.startsWith('data:image/')" class="site-thumb" :src="model" alt="本地图片" />
      <label class="browse"
        >{{ loading ? '读取中…' : '本地图片'
        }}<input
          type="file"
          accept="image/png,image/webp,image/jpeg"
          :aria-label="'上传' + label"
          @change="upload"
          :disabled="loading"
      /></label>
      <el-button v-if="model" link @click="model = ''">移除图片</el-button>
    </div>
    <span v-if="error" role="alert">{{ error }}</span>
  </div>
</template>
<style scoped>
.photos {
  margin-top: 6px;
}
.photos button {
  border: 2px solid transparent;
  padding: 1px;
  cursor: pointer;
  border-radius: 9px;
  background: white;
}
.photos button[aria-pressed='true'] {
  border-color: var(--accent);
}
.photos img {
  display: block;
}
.browse {
  display: inline-flex;
  padding: 7px 11px;
  border-radius: 6px;
  border: 1px solid #d9e1ef;
  background: white;
  position: relative;
  overflow: hidden;
}
.browse:focus-within {
  outline: 2px solid var(--accent);
}
.browse input {
  position: absolute;
  inset: 0;
  opacity: 0;
  width: 100%;
  cursor: pointer;
}
</style>
