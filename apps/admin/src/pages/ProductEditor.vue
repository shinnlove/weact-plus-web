<script setup lang="ts">
import { previewCover } from './cover'
import { computed, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { ImagePlus, Plus, Trash2 } from '@lucide/vue'
import type { MerchantApi, Product, ProductInput } from '@weact/api'

const props = defineProps<{
  api: MerchantApi
  product?: Product
  products: Product[]
  categories: string[]
}>()
const emit = defineEmits<{ close: []; saved: [product: Product] }>()
const original = props.product
const initialCount = original?.skus.length ?? 0
const blankSku = () => ({ color: '', size: '', stock: '0' })
const draft = reactive({
  name: original?.name ?? '',
  category: original?.category ?? '',
  code: original?.code ?? '',
  price: original ? String(original.price) : '',
  active: original?.active ?? false,
  description: original?.description ?? '',
  image: original?.image ?? '',
  skus: original?.skus.map(({ color, size, stock }) => ({ color, size, stock: String(stock) })) ?? [
    blankSku(),
  ],
})
const fileInput = ref<HTMLInputElement>()
const previewing = ref(false)
const saving = ref(false)
const error = ref('')
const stock = computed(() =>
  draft.skus.reduce((sum, item) => sum + (/^\d+$/.test(item.stock) ? Number(item.stock) : 0), 0),
)
function categorySuggestions(query: string, done: (data: { value: string }[]) => void) {
  done(props.categories.filter((value) => value.includes(query)).map((value) => ({ value })))
}

async function setImage(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  previewing.value = true
  try {
    draft.image = await previewCover(file)
  } catch (e) {
    ElMessage.error(
      e instanceof Error && !(e instanceof DOMException) ? e.message : '封面读取失败，请选择有效的图片',
    )
  } finally {
    previewing.value = false
  }
}

function validate(data: ProductInput) {
  if (!data.name || !data.code || !data.category) return '请填写商品名称、货号和分类'
  if (
    props.products.some((p) => p.id !== original?.id && p.code.toUpperCase() === data.code.toUpperCase())
  ) {
    return '该货号已存在，请更换货号'
  }
  if (
    !/^\d+(?:\.\d{1,2})?$/.test(draft.price.trim()) ||
    !Number.isFinite(data.price) ||
    data.price <= 0
  ) {
    return '零售价必须大于 0 元，最多保留两位小数'
  }
  if (!data.skus.length) return '商品至少需要一种规格'
  const keys = new Set<string>()
  for (const [index, sku] of data.skus.entries()) {
    const prefix = '第 ' + (index + 1) + ' 行规格'
    if (!sku.color || !sku.size) return prefix + '缺少颜色或尺码'
    if (!Number.isSafeInteger(sku.stock) || sku.stock < 0) return prefix + '的库存必须为非负整数'
    const key = JSON.stringify([sku.color.toUpperCase(), sku.size.toUpperCase()])
    if (keys.has(key)) return prefix + '与已有规格重复，请检查颜色和尺码'
    keys.add(key)
  }
  return ''
}
async function save() {
  if (saving.value || previewing.value) return
  const data: ProductInput = {
    ...draft,
    price: Number(draft.price),
    name: draft.name.trim(),
    code: draft.code.trim(),
    category: draft.category?.trim() ?? '',
    description: draft.description.trim(),
    skus: draft.skus.map(({ color, size, stock }) => ({
      color: color.trim(),
      size: size.trim(),
      stock: /^\d+$/.test(stock.trim()) ? Number(stock) : NaN,
    })),
  }
  error.value = validate(data)
  if (error.value) return
  saving.value = true
  try {
    const p = original
      ? await props.api.updateProduct(original.id, data)
      : await props.api.createProduct(data)
    emit('saved', p)
    ElMessage.success(original ? '商品已更新' : '商品已创建')
    emit('close')
  } catch (e) {
    error.value = e instanceof Error ? e.message : '保存失败，请稍后重试'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-drawer
    :model-value="true"
    :title="original ? '编辑商品' : '新增商品'"
    size="min(660px, 100vw)"
    :close-on-click-modal="false"
    :show-close="!saving"
    :close-on-press-escape="!saving"
    @close="emit('close')"
  >
    <el-form
      :model="draft"
      :disabled="saving"
      label-position="top"
      class="editor"
      @submit.prevent="save"
    >
      <h3>基本信息</h3>
      <div class="basic">
        <el-form-item label="商品名称" required>
          <el-input v-model="draft.name" :maxlength="80" placeholder="请输入商品名称" />
        </el-form-item>
        <el-form-item label="商品货号" required>
          <el-input v-model="draft.code" :maxlength="40" placeholder="请输入唯一货号" />
        </el-form-item>
        <el-form-item label="商品分类" required>
          <el-autocomplete
            v-model="draft.category"
            :fetch-suggestions="categorySuggestions"
            placeholder="选择或输入分类"
            :maxlength="32"
            :debounce="0"
          />
        </el-form-item>
        <el-form-item label="零售价（元）" required>
          <el-input v-model="draft.price" inputmode="decimal" placeholder="请输入零售价" />
        </el-form-item>
      </div>
      <el-form-item label="商品封面">
        <div class="cover">
          <button
            type="button"
            :disabled="saving || previewing"
            aria-label="选择商品封面"
            @click="fileInput?.click()"
          >
            <img v-if="draft.image" :src="draft.image" alt="商品封面预览" />
            <ImagePlus v-else :size="23" />
          </button>
          <input
            ref="fileInput"
            type="file"
            hidden
            accept="image/jpeg,image/png,image/webp"
            @change="setImage"
          />
          <div>
            <el-button type="primary" link :loading="previewing" @click="fileInput?.click()">
              {{ draft.image ? '更换图片' : '选择图片' }}
            </el-button>
            <el-button
              v-if="draft.image && draft.image !== original?.image"
              link
              :disabled="previewing"
              @click="draft.image = original?.image ?? ''"
              >{{ original?.image ? '恢复原图' : '移除' }}</el-button
            >
            <p>支持 JPG、PNG、WebP，最大 8.5 MB。演示仅保存预览图。</p>
          </div>
        </div>
      </el-form-item>
      <el-form-item label="商品描述">
        <el-input
          v-model="draft.description"
          type="textarea"
          :maxlength="500"
          show-word-limit
          :rows="2"
          placeholder="可填写商品面料、版型与洗护说明"
        />
      </el-form-item>
      <div class="section-head">
        <h3>规格与库存</h3>
        <el-button link type="primary" @click="draft.skus.push(blankSku())"
          ><Plus :size="15" />添加规格</el-button
        >
      </div>
      <p v-if="original">既有规格的颜色、尺码和云库库存只读。新增规格可填写初始库存。</p>
      <div class="sku-grid labels"><span>颜色</span><span>尺码</span><span>云库库存（件）</span></div>
      <div v-for="(sku, index) in draft.skus" :key="index" class="sku-grid">
        <el-input
          v-model="sku.color"
          :disabled="index < initialCount"
          :maxlength="24"
          placeholder="颜色"
          :aria-label="'规格 ' + (index + 1) + ' 颜色'"
        />
        <el-input
          v-model="sku.size"
          :disabled="index < initialCount"
          :maxlength="24"
          placeholder="尺码"
          :aria-label="'规格 ' + (index + 1) + ' 尺码'"
        />
        <el-input
          v-model="sku.stock"
          :disabled="index < initialCount"
          inputmode="numeric"
          :aria-label="'规格 ' + (index + 1) + ' 库存'"
        />
        <el-button
          v-if="index >= initialCount"
          :disabled="draft.skus.length === 1"
          link
          type="danger"
          :aria-label="'删除规格 ' + (index + 1)"
          @click="draft.skus.splice(index, 1)"
        >
          <Trash2 :size="16" />
        </el-button>
      </div>
      <div class="section-head">
        <span>共 {{ draft.skus.length }} 个规格，合计 {{ stock.toLocaleString() }} 件</span>
        <el-switch v-model="draft.active" aria-label="是否上架" active-text="上架" />
      </div>
    </el-form>
    <template #footer>
      <el-alert
        v-if="error"
        :title="error"
        type="error"
        show-icon
        :closable="false"
        class="validation"
      />
      <el-button :disabled="saving" @click="emit('close')">取消</el-button>
      <el-button type="primary" :disabled="previewing" :loading="saving" @click="save"
        >保存商品</el-button
      >
    </template>
  </el-drawer>
</template>

<style scoped>
.editor h3 {
  font-size: 16px;
  margin: 0;
  color: var(--el-text-color-primary);
}
.editor p {
  margin: 3px 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
  line-height: 1.5;
}
.basic {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 16px;
  margin-top: 18px;
}
.editor :deep(.el-autocomplete) {
  width: 100%;
}
.cover,
.section-head {
  display: flex;
  align-items: center;
  gap: 14px;
}
.cover button:first-child:not(.el-button) {
  width: 70px;
  height: 70px;
  padding: 0;
  overflow: hidden;
  flex: none;
  border: 1px dashed var(--el-border-color);
  background: var(--el-fill-color-light);
  border-radius: 8px;
  color: var(--el-text-color-secondary);
  cursor: pointer;
}
.cover button:first-child:hover {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
}
.cover img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.section-head {
  justify-content: space-between;
  padding-top: 16px;
  margin: 18px 0 10px;
  border-top: 1px solid var(--el-border-color-lighter);
}
.sku-grid {
  display: grid;
  grid-template-columns: 1fr 0.8fr 1fr 26px;
  gap: 10px;
  align-items: center;
  margin-top: 10px;
}
.labels {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.validation {
  margin-bottom: 14px;
  text-align: left;
}
@media (max-width: 480px) {
  .basic {
    grid-template-columns: 1fr;
  }
  .sku-grid {
    gap: 4px;
  }
}
</style>
