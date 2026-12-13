<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { ArrowUp, ArrowDown, ImagePlus, Trash2, Type, Heading2 } from '@lucide/vue'
import { ElMessage } from 'element-plus'
import type { ProductInput } from '@weact/api'
import { previewCover } from './cover'

type Blocks = NonNullable<ProductInput['content']>
const props = defineProps<{ disabled: boolean }>()
const emit = defineEmits<{ busy: [value: boolean] }>()
const blocks = defineModel<Blocks>({ required: true })
const picker = ref<HTMLInputElement>()
const body = ref<HTMLElement>()
const busy = ref(false)
const preview = ref(false)
const movingImage = ref<number>()

async function append(type: 'heading' | 'text') {
  if (props.disabled || blocks.value.length >= 20) return
  blocks.value = [...blocks.value, { type, value: '' }]
  await nextTick()
  body.value?.querySelector<HTMLElement>('.block:last-child input,.block:last-child textarea')?.focus()
}
function selectImage(index?: number) {
  movingImage.value = index
  picker.value?.click()
}
async function imageSelected(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || busy.value || props.disabled) return
  busy.value = true
  emit('busy', true)
  try {
    const value = await previewCover(file)
    const next = [...blocks.value]
    next[movingImage.value ?? next.length] = { type: 'image', value }
    blocks.value = next
  } catch (e) {
    ElMessage.error(
      e instanceof Error && !(e instanceof DOMException) ? e.message : '无法读取图片，请重新选择',
    )
  } finally {
    busy.value = false
    emit('busy', false)
  }
}
function move(index: number, offset: number) {
  const next = [...blocks.value]
  const [block] = next.splice(index, 1)
  next.splice(index + offset, 0, block)
  blocks.value = next
}
</script>

<template>
  <section>
    <div class="toolbar">
      <h3>
        图文详情 <small>{{ blocks.length }} / 20</small>
      </h3>
      <el-button v-if="blocks.length" link type="primary" :disabled="busy" @click="preview = !preview">
        {{ preview ? '继续编辑' : '预览图文' }}
      </el-button>
    </div>
    <div v-if="preview && blocks.length" class="reading">
      <template v-for="(block, index) in blocks" :key="index">
        <img v-if="block.type === 'image'" :src="block.value" :alt="'图文配图 ' + (index + 1)" />
        <h4 v-else-if="block.type === 'heading'">{{ block.value }}</h4>
        <p v-else>{{ block.value }}</p>
      </template>
    </div>
    <template v-else>
      <div ref="body" class="blocks">
        <div v-for="(block, index) in blocks" :key="index" class="block">
          <div class="toolbar">
            <span
              >{{ index + 1 }} ·
              {{ block.type === 'heading' ? '小标题' : block.type === 'image' ? '图片' : '正文' }}</span
            >
            <div class="controls">
              <el-button
                link
                :aria-label="'上移图文 ' + (index + 1)"
                :disabled="busy || index === 0"
                @click="move(index, -1)"
                ><ArrowUp :size="15"
              /></el-button>
              <el-button
                link
                :aria-label="'下移图文 ' + (index + 1)"
                :disabled="busy || index === blocks.length - 1"
                @click="move(index, 1)"
                ><ArrowDown :size="15"
              /></el-button>
              <el-button
                type="danger"
                link
                :aria-label="'删除图文 ' + (index + 1)"
                :disabled="busy"
                @click="blocks = blocks.filter((_, i) => i !== index)"
                ><Trash2 :size="15"
              /></el-button>
            </div>
          </div>
          <el-input
            v-if="block.type === 'heading'"
            v-model="block.value"
            :maxlength="80"
            placeholder="请输入图文小标题"
            :aria-label="'图文小标题 ' + (index + 1)"
          />
          <el-input
            v-else-if="block.type === 'text'"
            type="textarea"
            v-model="block.value"
            :maxlength="2000"
            :autosize="{ minRows: 3, maxRows: 8 }"
            placeholder="请输入图文正文"
            :aria-label="'图文正文 ' + (index + 1)"
          />
          <div v-else class="illustration">
            <el-image
              :src="block.value"
              :alt="'图文配图 ' + (index + 1)"
              fit="cover"
              :preview-src-list="[block.value]"
              preview-teleported
            />
            <el-button link type="primary" :disabled="busy" @click="selectImage(index)"
              >替换配图</el-button
            >
          </div>
        </div>
      </div>
      <div class="add">
        <el-button :disabled="busy || blocks.length >= 20" @click="append('heading')"
          ><Heading2 :size="16" />添加小标题</el-button
        >
        <el-button :disabled="busy || blocks.length >= 20" @click="append('text')"
          ><Type :size="16" />添加正文</el-button
        >
        <el-button :disabled="blocks.length >= 20" :loading="busy" @click="selectImage()"
          ><ImagePlus :size="16" />插入图片</el-button
        >
        <input
          type="file"
          hidden
          ref="picker"
          accept="image/jpeg,image/png,image/webp"
          aria-label="图文配图文件"
          @change="imageSelected"
        />
      </div>
    </template>
  </section>
</template>

<style scoped>
.toolbar,
.add,
.illustration,
.controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.toolbar {
  justify-content: space-between;
  margin-bottom: 10px;
}
.toolbar h3 {
  margin: 0;
  font-size: 16px;
  color: var(--el-text-color-primary);
}
small,
.block .toolbar {
  font-size: 13px;
  color: var(--el-text-color-secondary);
  font-weight: 400;
}
small {
  margin-left: 8px;
}
.block {
  padding: 12px;
  background: var(--el-fill-color-light);
  border-radius: 8px;
  margin-bottom: 10px;
}
.controls .el-button,
.add .el-button {
  margin: 0;
}
.illustration .el-image {
  width: 108px;
  height: 78px;
  border-radius: 6px;
}
.reading {
  max-width: 420px;
  margin: auto;
  border: 1px solid var(--el-border-color-light);
  padding: 14px;
  border-radius: 10px;
  overflow-wrap: anywhere;
}
.reading > * {
  margin: 0;
}
.reading > * + * {
  margin-top: 12px;
}
.reading p {
  white-space: pre-wrap;
  line-height: 1.8;
}
.reading h4 {
  font-size: 17px;
}
.reading img {
  display: block;
  width: 100%;
}
</style>
