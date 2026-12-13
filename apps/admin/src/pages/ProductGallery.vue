<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { ImagePlus, ArrowLeft, ArrowRight, X } from '@lucide/vue'
import { previewCover } from './cover'

defineProps<{ disabled: boolean }>()
const pictures = defineModel<string[]>({ required: true })
const emit = defineEmits<{ busy: [value: boolean] }>()
const picker = ref<HTMLInputElement>()
const loading = ref(false)
const replacing = ref<number>()

function choose(index?: number) {
  if (!picker.value || loading.value) return
  replacing.value = index
  picker.value.multiple = index === undefined
  picker.value.click()
}

async function change(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  if (!files.length || loading.value) return
  const index = replacing.value
  const capacity = index === undefined ? 5 - pictures.value.length : 1
  if (files.length > capacity) {
    ElMessage.warning('还可选择 ' + capacity + ' 张图片，每款商品最多 5 张')
    return
  }
  loading.value = true
  emit('busy', true)
  try {
    // Decode sequentially and commit only after every preview in this selection succeeds.
    const next = [...pictures.value]
    for (const file of files) {
      const preview = await previewCover(file)
      if (index === undefined) next.push(preview)
      else next[index] = preview
    }
    pictures.value = next
  } catch (e) {
    ElMessage.error(
      e instanceof Error && !(e instanceof DOMException)
        ? e.message
        : '无法读取图片，请选择完整的 JPG、PNG 或 WebP 文件',
    )
  } finally {
    loading.value = false
    emit('busy', false)
  }
}

function move(from: number, to: number) {
  const next = [...pictures.value]
  const [picture] = next.splice(from, 1)
  next.splice(to, 0, picture)
  pictures.value = next
}
</script>

<template>
  <div class="product-gallery" :aria-busy="loading">
    <input
      type="file"
      ref="picker"
      hidden
      multiple
      accept="image/png,image/jpeg,image/webp"
      @change="change"
    />
    <div class="tiles">
      <div v-for="(picture, index) in pictures" :key="index" class="tile">
        <div class="frame">
          <el-image
            :src="picture"
            :alt="index ? '商品图片 ' + (index + 1) : '商品封面预览'"
            fit="cover"
            :preview-src-list="pictures"
            :initial-index="index"
            preview-teleported
          />
          <span v-if="!index" class="primary">封面</span>
          <button
            type="button"
            class="remove"
            :disabled="disabled || loading"
            :aria-label="'移除第 ' + (index + 1) + ' 张图片'"
            @click="pictures = pictures.filter((_, i) => i !== index)"
          >
            <X :size="13" />
          </button>
        </div>
        <div class="tools">
          <button
            v-if="index > 0"
            type="button"
            :disabled="disabled || loading"
            :aria-label="'第 ' + (index + 1) + ' 张图片前移'"
            @click="move(index, index - 1)"
          >
            <ArrowLeft :size="13" />
          </button>
          <button type="button" :disabled="disabled || loading" @click="choose(index)">替换</button>
          <button
            v-if="index < pictures.length - 1"
            type="button"
            :disabled="disabled || loading"
            :aria-label="'第 ' + (index + 1) + ' 张图片后移'"
            @click="move(index, index + 1)"
          >
            <ArrowRight :size="13" />
          </button>
        </div>
      </div>
      <button
        type="button"
        v-if="pictures.length < 5"
        class="choose"
        :disabled="disabled || loading"
        @click="choose()"
      >
        <ImagePlus :size="23" />
        <span>{{ loading ? '处理中…' : '选择图片' }}</span>
        <small>{{ pictures.length }} / 5</small>
      </button>
    </div>
    <p>首图作为封面。支持 JPG、PNG、WebP，单张最大 8.5 MB。演示仅保存压缩预览。</p>
  </div>
</template>

<style scoped>
.product-gallery {
  width: 100%;
}
.tiles,
.tools {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}
.frame,
.choose {
  position: relative;
  width: 104px;
  height: 100px;
  border-radius: 9px;
  overflow: hidden;
  background: var(--el-fill-color-light);
}
.frame .el-image {
  display: block;
  width: 100%;
  height: 100%;
}
.primary,
.remove {
  position: absolute;
  color: white;
}
.primary {
  left: 0;
  bottom: 0;
  font-size: 12px;
  line-height: 20px;
  padding-inline: 7px;
  background: var(--el-color-primary);
  border-top-right-radius: 6px;
  pointer-events: none;
}
.remove {
  top: 5px;
  right: 5px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #172135aa;
  border: 0;
  display: grid;
  place-content: center;
}
.remove:hover {
  background: var(--el-color-danger);
}
.tools {
  gap: 2px;
  justify-content: center;
  margin-top: 3px;
}
.tools button,
.choose {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--el-color-primary);
}
.tools button {
  background: none;
  padding: 4px;
  border: none;
  border-radius: 5px;
  min-width: 23px;
  font-size: 12px;
}
.tools button:hover,
.choose:hover {
  background: var(--el-color-primary-light-9);
}
.choose {
  flex-direction: column;
  border: 1px dashed var(--el-color-primary-light-5);
  gap: 3px;
}
.choose small,
p {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.55;
}
p {
  margin: 7px 0 0;
}
@media (max-width: 550px) {
  .frame,
  .choose {
    width: 90px;
    height: 88px;
  }
  .tiles {
    gap: 7px;
  }
}
</style>
