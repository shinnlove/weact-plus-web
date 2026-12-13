<script lang="ts">
import type { MerchantApi, Product, ProductBatch, ProductTag } from '@weact/api'

export const tags: Record<ProductTag, string> = {
  feature: '精选',
  new: '新品',
  preferential: '折扣',
}
export function isLow(stock: number, threshold: number) {
  return threshold > 0 && stock <= threshold
}
export function lowSkus(p: Product) {
  return p.skus.filter((sku) => isLow(sku.stock, p.warningThreshold))
}

export type CatalogTask = {
  action: 'tag' | 'warning' | 'activate' | 'deactivate' | 'recycle' | 'restore'
  items: Product[]
  removeTag?: ProductTag
}
</script>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { ElMessage } from 'element-plus'

const props = defineProps<{ api: MerchantApi; task: CatalogTask }>()
const emit = defineEmits<{ close: []; saved: [items: Product[]] }>()
const { action, items, removeTag } = props.task
const selected = items[0]
const saving = ref(false)
const error = ref('')
const tag = ref<ProductTag>(removeTag ?? 'feature')
const addTag = ref(!removeTag)
const threshold = ref(
  items.every((p) => p.warningThreshold === selected.warningThreshold)
    ? String(selected.warningThreshold)
    : '',
)
const titles = {
  tag: '商品标签',
  warning: '库存预警',
  activate: '批量上架',
  deactivate: '批量下架',
  recycle: '移入回收站',
  restore: '恢复商品',
}
const confirmText = computed(() => {
  switch (action) {
    case 'tag':
      return addTag.value ? '添加标签' : '移除标签'
    case 'warning':
      return threshold.value === '0' ? '关闭预警' : '保存预警'
    case 'activate':
      return '确认上架'
    case 'deactivate':
      return '确认下架'
    case 'recycle':
      return '确认回收'
    case 'restore':
      return '确认恢复'
  }
})
const validThreshold = computed(() => /^\d{1,6}$/.test(threshold.value))
const warnings = computed(() =>
  items.flatMap((product) =>
    product.skus
      .filter((sku) => isLow(sku.stock, Number(threshold.value)))
      .map((sku) => ({ code: product.code, ...sku })),
  ),
)
const affectedTags = computed(
  () => items.filter((p) => p.tags.includes(tag.value) !== addTag.value).length,
)
const explanation = {
  activate: '上架后，商品将在云总店销售。分店的销售状态保持不变。',
  deactivate: '商品将在云总店下架，保留商品资料和库存。',
  recycle:
    '回收后，商品从云总店和分店列表移出，规格、库存及商品资料保留。有未完结订单或在途单据的商品无法回收。',
  restore: '恢复后，云总店与分店均为已下架状态。核对商品资料和库存后，请按需重新上架。',
}

function disableWarning() {
  threshold.value = '0'
  error.value = ''
}

function payload(): ProductBatch {
  const ids = items.map((item) => item.id)
  switch (action) {
    case 'tag':
      return { ids, type: 'tag', tag: tag.value, enabled: addTag.value }
    case 'warning':
      return { ids, type: 'warning', threshold: Number(threshold.value) }
    case 'activate':
    case 'deactivate':
      return { ids, type: 'active', active: action === 'activate' }
    case 'recycle':
    case 'restore':
      return { ids, type: action }
  }
}

async function submit() {
  if (saving.value) return
  if (action === 'warning' && !validThreshold.value) {
    error.value = '请输入 0 到 999999 之间的整数'
    return
  }
  if (action === 'tag' && !affectedTags.value) return
  saving.value = true
  error.value = ''
  try {
    const result = await props.api.batchProducts(payload())
    emit('saved', result)
    const updated = action === 'tag' ? affectedTags.value : items.length
    ElMessage.success(
      updated +
        ' 款商品已' +
        {
          tag: addTag.value ? '添加标签' : '移除标签',
          warning: Number(threshold.value) ? '更新库存预警' : '关闭库存预警',
          activate: '上架',
          deactivate: '下架',
          recycle: '移入回收站',
          restore: '恢复',
        }[action],
    )
  } catch (e) {
    error.value = e instanceof Error ? e.message : '保存失败，请稍后再试'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog
    :model-value="true"
    :title="titles[action]"
    width="min(490px, 94vw)"
    :close-on-click-modal="false"
    :show-close="!saving"
    :close-on-press-escape="!saving"
    append-to-body
    @close="emit('close')"
  >
    <section class="batch">
      <ul>
        <li v-for="item in items" :key="item.id">
          <img :src="item.image" alt="" />
          <span
            >{{ item.name }} <small>{{ item.code }}</small></span
          >
          <small v-if="action === 'warning'">{{
            item.warningThreshold ? '≤ ' + item.warningThreshold : '未开启'
          }}</small>
          <small v-else-if="action === 'tag'">{{
            item.tags.map((t) => tags[t]).join(' · ') || '无标签'
          }}</small>
        </li>
      </ul>
      <template v-if="action === 'tag'">
        <el-radio-group v-model="addTag" :disabled="saving" aria-label="标签操作">
          <el-radio :value="true">添加</el-radio>
          <el-radio :value="false">移除</el-radio>
        </el-radio-group>
        <el-radio-group v-model="tag" :disabled="saving" aria-label="选择标签">
          <el-radio-button v-for="(name, key) in tags" :key="key" :value="key">{{
            name
          }}</el-radio-button>
        </el-radio-group>
        <p>
          {{
            affectedTags
              ? '将修改 ' + affectedTags + ' 款商品，其他标签保持不变。'
              : '所选商品均无需修改。'
          }}
        </p>
      </template>
      <template v-else-if="action === 'warning'">
        <p>同款商品的所有规格使用同一预警值。任一规格的云库可用量小于或等于预警值时提醒，填 0 关闭。</p>
        <div class="threshold">
          <el-input
            v-model="threshold"
            :disabled="saving"
            inputmode="numeric"
            aria-label="规格预警值"
            placeholder="0 至 999999"
            @input="error = ''"
          >
            <template #prepend>预警值</template>
          </el-input>
          <el-button
            v-if="items.some((p) => p.warningThreshold) && threshold !== '0'"
            :disabled="saving"
            @click="disableWarning"
            >设为 0</el-button
          >
        </div>
        <template v-if="validThreshold && Number(threshold) > 0">
          <p>当前有 {{ warnings.length }} 个规格达到预警值</p>
          <div v-if="warnings.length" class="preview">
            <div v-for="sku in warnings" :key="sku.code + '/' + sku.id">
              <span>{{ sku.code }} · {{ sku.color }} / {{ sku.size }}</span
              ><strong>剩余 {{ sku.stock }}</strong>
            </div>
          </div>
        </template>
      </template>
      <p v-else>{{ explanation[action] }}</p>
      <el-alert v-if="error" type="error" :title="error" :closable="false" show-icon />
    </section>
    <template #footer>
      <el-button :disabled="saving" @click="emit('close')">取消</el-button>
      <el-button
        :type="action === 'recycle' ? 'danger' : 'primary'"
        :loading="saving"
        :disabled="action === 'tag' && !affectedTags"
        @click="submit"
        >{{ confirmText }}</el-button
      >
    </template>
  </el-dialog>
</template>

<style scoped>
.batch {
  display: grid;
  gap: 14px;
  line-height: 1.65;
}
.batch ul,
.preview {
  margin: 0;
  max-height: 24vh;
  overflow: auto;
  padding: 6px 14px;
  background: var(--el-fill-color-light);
  border-radius: 8px;
}
.batch li,
.preview div,
.threshold {
  display: flex;
  gap: 12px;
  align-items: center;
}
.batch li,
.preview div {
  padding: 6px 0;
  justify-content: space-between;
}
.batch img {
  height: 34px;
  width: 34px;
  border-radius: 5px;
  object-fit: cover;
}
.batch li span {
  flex: 1;
  overflow-wrap: anywhere;
  font-weight: 600;
}
.batch li small {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  font-weight: normal;
}
.batch li span small {
  display: block;
}
.preview strong {
  color: #ae5800;
  white-space: nowrap;
}
</style>
