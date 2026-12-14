<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import {
  productCategories,
  type Product,
  type MerchantApi,
  type ProductInput,
  type ProductKind,
  type ProductBlock,
} from '@weact/api'
import ProductGallery from './ProductGallery.vue'
import ProductContent from './ProductContent.vue'
import ProductSkus from './ProductSkus.vue'
import ProductRules from './ProductRules.vue'

const props = defineProps<{
  api: MerchantApi
  canExchange: boolean
  product?: Product
  products: Product[]
}>()
const emit = defineEmits<{ close: []; saved: [product: Product] }>()
const original = props.product
const kind = ref<ProductKind>(original?.kind ?? 'apparel')
const categoryLoading = ref(false)
const treeVersion = ref(0)
const categoryError = ref('')
const categoryId = ref(original?.categoryId)
type TreeEntry = { value: string; label: string; children?: { value: string; label: string }[] }
const tree = ref<TreeEntry[]>([])
let generation = 0
const choices = computed(() => tree.value.flatMap((item) => item.children ?? [item]))
async function loadCategories() {
  const ticket = ++generation
  const type = kind.value
  categoryLoading.value = true
  categoryError.value = ''
  try {
    const { categories } = props.api.distribution
    const rows = await categories(type)
    const entry = (item: { id: string; text: string }) => ({ value: item.id, label: item.text })
    const result = await Promise.all(
      rows.map(async (root) => {
        if (root.state === 'open') return entry(root)
        const nested = await categories(type, root.id)
        if (!nested.length || nested.some((c) => c.state !== 'open'))
          throw new Error('分类层级已变化，请刷新后重试')
        return { ...entry(root), children: nested.map(entry) }
      }),
    )
    if (ticket !== generation) return
    tree.value = result
    treeVersion.value++
    if (!original?.categoryId && original && !categoryId.value)
      categoryId.value = choices.value.find((c) => c.label === original.category)?.value
    if (categoryId.value && !choices.value.some((c) => c.value === categoryId.value))
      categoryId.value = undefined
  } catch (e) {
    if (ticket !== generation) return
    categoryError.value = e instanceof Error ? e.message : '分类加载失败'
  } finally {
    if (ticket === generation) categoryLoading.value = false
  }
}
onMounted(loadCategories)
watch(kind, () => {
  categoryId.value = undefined
  tree.value = []
  void loadCategories()
})
const category = computed(() => choices.value.find((c) => c.value === categoryId.value))

const draft = reactive({
  name: original?.name ?? '',
  code: original?.code ?? '',
  price: original ? String(original.price) : '',
  active: original?.active ?? false,
  sex: original?.sex ?? '通用',
  material: original?.material ?? '',
  unit: original?.unit ?? '件',
  originalPrice: original?.originalPrice == null ? '' : String(original.originalPrice),
  weight: original?.weight == null ? '' : String(original.weight),
  description: original?.description ?? '',
})
const pictures = ref(
  original?.images?.length ? [...original.images] : original?.image ? [original.image] : [],
)
const content = ref<ProductBlock[]>(original?.content?.map((block) => ({ ...block })) ?? [])
const skus = ref<InstanceType<typeof ProductSkus>>()
const rules = ref<InstanceType<typeof ProductRules>>()
const working = ref(false)
const saving = ref(false)
const error = ref('')
const busy = computed(() => working.value || saving.value)
const sections = ['基本信息', '规格库存', '配送与权益', '图文详情']
const attrs = ref<HTMLDetailsElement>()
const form = ref<HTMLElement>()
function go(index: number) {
  form.value?.querySelectorAll<HTMLElement>('.section')[index]?.scrollIntoView({ block: 'start' })
}
function decimal(raw: string, label: string, minimum = 0) {
  const value = Number(raw)
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw.trim()) || value < minimum || value > 999999.99) {
    throw new Error(label + '须在 ' + minimum + ' 到 999999.99 之间，最多保留两位小数')
  }
  return value
}

function read(): ProductInput {
  const name = draft.name.trim()
  const code = draft.code.trim()
  const unit = draft.unit.trim()
  let section = 0
  try {
    if (!name || !code) throw new Error('请填写商品名称和货号')
    if (!category.value) throw new Error('请选择当前商品类型下的末级分类')
    if (props.products.some((p) => p.id !== original?.id && p.code.toUpperCase() === code.toUpperCase()))
      throw new Error('该货号已存在，请更换货号')
    const price = decimal(draft.price, '零售价', 0.01)
    if (!unit) throw new Error('请填写计量单位')
    const originalPrice = decimal(draft.originalPrice, '吊牌价')
    const weight = decimal(draft.weight, '重量')
    if (!pictures.value.length || pictures.value.length > 5)
      throw new Error('请为商品选择 1 至 5 张图片')
    if (!skus.value || !rules.value) throw new Error('表单尚未就绪，请重新打开')
    section = 1
    const skuData = skus.value.read()
    section = 2
    const policies = rules.value.read(price)
    // 仅在实际编辑换购门槛时提交，避免普通商品编辑覆盖另一窗口的积分商品设置。
    const previousExchange = original
      ? {
          exchangeEnabled: !!original.exchangeEnabled,
          exchangeRules: ([1, 2, 3] as const).map(
            (level) =>
              original.exchangeRules?.find((r) => r.level === level) ?? {
                level,
                enabled: false,
                points: 0,
              },
          ),
        }
      : undefined
    const changed =
      props.canExchange &&
      (!previousExchange ||
        JSON.stringify(previousExchange.exchangeRules) !== JSON.stringify(policies.exchangeRules))
    if (!changed) {
      delete policies.exchangeEnabled
      delete policies.exchangeRules
    }
    section = 3
    const blocks = content.value.map((block, i) => {
      if (!block.value.trim()) throw new Error('请填写或删除图文详情的第 ' + (i + 1) + ' 段')
      return { type: block.type, value: block.value.trim() }
    })
    return {
      name,
      code,
      price,
      originalPrice,
      weight,
      unit,
      kind: kind.value,
      categoryId: category.value.value,
      category: category.value.label,
      sex: kind.value === 'apparel' ? draft.sex : undefined,
      material: draft.material.trim(),
      active: draft.active,
      description: draft.description.trim(),
      image: pictures.value[0],
      images: [...pictures.value],
      content: blocks,
      ...skuData,
      ...policies,
      ...(changed && previousExchange ? { previousExchange } : {}),
    }
  } catch (e) {
    if (section === 0 && attrs.value) attrs.value.open = true
    go(section)
    throw e
  }
}
async function save() {
  if (busy.value || categoryLoading.value) return
  error.value = ''
  try {
    const data = read()
    saving.value = true
    const product = original
      ? await props.api.updateProduct(original.id, data)
      : await props.api.createProduct(data)
    emit('saved', product)
    ElMessage.success(original ? '商品已更新' : '商品已创建')
    emit('close')
  } catch (e) {
    error.value = e instanceof Error ? e.message : '保存失败，请稍后重试'
    if (saving.value && error.value.includes('分类')) {
      await loadCategories()
      if (!categoryError.value) error.value = '分类已刷新，请核对后重新保存'
      go(0)
    }
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-drawer
    :model-value="true"
    :title="original ? '编辑商品' : '新增商品'"
    size="min(800px, 100vw)"
    :close-on-click-modal="false"
    :show-close="!busy"
    :close-on-press-escape="!busy"
    @close="emit('close')"
  >
    <div ref="form" class="editor">
      <nav aria-label="编辑区域">
        <button type="button" v-for="(label, i) in sections" :key="label" @click="go(i)">
          {{ label }}
        </button>
      </nav>
      <el-form :model="draft" :disabled="saving" label-position="top" @submit.prevent="save">
        <section class="section">
          <div class="heading">
            <h3>基本信息</h3>
            <el-radio-group v-model="kind" :disabled="!!original" aria-label="商品类型" size="small">
              <el-radio-button v-for="item in productCategories" :key="item.value" :value="item.value">{{
                item.label
              }}</el-radio-button>
            </el-radio-group>
          </div>
          <div class="basic">
            <el-form-item label="商品名称" required>
              <el-input v-model="draft.name" :maxlength="80" placeholder="请输入商品名称" />
            </el-form-item>
            <el-form-item label="商品货号" required>
              <el-input v-model="draft.code" :maxlength="40" placeholder="请输入唯一货号" />
            </el-form-item>
            <el-form-item label="商品分类" required>
              <el-tree-select
                v-model="categoryId"
                :key="kind + treeVersion"
                :data="tree"
                :disabled="categoryLoading || !!categoryError || !choices.length"
                node-key="value"
                default-expand-all
                filterable
                placeholder="请选择末级分类"
                aria-label="选择商品分类"
              />
              <small v-if="categoryError" role="alert">{{ categoryError }}</small>
              <small v-else-if="!categoryLoading && !choices.length"
                >该类型暂无分类，请联系总店新增。</small
              >
              <el-button
                v-if="categoryError || !choices.length"
                link
                type="primary"
                :disabled="categoryLoading"
                @click="loadCategories"
                >刷新分类</el-button
              >
            </el-form-item>
            <el-form-item label="零售价（元）" required>
              <el-input v-model="draft.price" inputmode="decimal" placeholder="请输入零售价" />
            </el-form-item>
          </div>
          <details ref="attrs" class="attributes" :open="!original">
            <summary>更多商品属性</summary>
            <div class="basic">
              <el-form-item v-if="kind === 'apparel'" label="适用性别" required>
                <el-select v-model="draft.sex" placeholder="选择适用性别" aria-label="适用性别">
                  <el-option
                    v-for="value in ['通用', '男', '女']"
                    :key="value"
                    :value="value"
                    :label="value"
                  />
                </el-select>
              </el-form-item>
              <el-form-item label="材质">
                <el-input v-model="draft.material" :maxlength="80" placeholder="请输入材质" />
              </el-form-item>
              <el-form-item label="吊牌价（元）" required>
                <el-input
                  v-model="draft.originalPrice"
                  inputmode="decimal"
                  placeholder="请输入吊牌价"
                  aria-label="吊牌价"
                />
              </el-form-item>
              <el-form-item label="重量（kg）" required>
                <el-input
                  v-model="draft.weight"
                  inputmode="decimal"
                  placeholder="请输入重量"
                  aria-label="重量"
                />
              </el-form-item>
              <el-form-item label="计量单位" required>
                <el-input v-model="draft.unit" :maxlength="10" placeholder="件、套、双" />
              </el-form-item>
            </div>
          </details>
          <el-form-item label="商品图片" required>
            <ProductGallery v-model="pictures" :disabled="busy" @busy="working = $event" />
          </el-form-item>
        </section>
        <ProductSkus ref="skus" class="section" :kind="kind" :product="original" :unit="draft.unit" />
        <ProductRules
          :can-exchange="props.canExchange"
          ref="rules"
          class="section"
          :product="original"
        />
        <div class="section">
          <el-form-item label="商品摘要">
            <el-input
              v-model="draft.description"
              type="textarea"
              :maxlength="500"
              show-word-limit
              :rows="2"
              placeholder="可填写商品面料、版型与洗护说明"
            />
          </el-form-item>
          <ProductContent v-model="content" :disabled="busy" @busy="working = $event" />
        </div>
      </el-form>
    </div>
    <template #footer>
      <el-alert
        v-if="error"
        :title="error"
        type="error"
        show-icon
        :closable="false"
        class="validation"
      />
      <div class="footer-buttons">
        <el-switch v-model="draft.active" :disabled="busy" aria-label="是否上架" active-text="上架" />
        <el-button :disabled="busy" @click="emit('close')">取消</el-button>
        <el-button
          type="primary"
          :disabled="working || categoryLoading || !!categoryError"
          :loading="saving"
          @click="save"
          >保存商品</el-button
        >
      </div>
    </template>
  </el-drawer>
</template>

<style scoped>
.editor nav {
  position: sticky;
  top: -20px;
  z-index: 5;
  display: flex;
  gap: 4px;
  margin: -20px -20px 20px;
  padding: 10px 18px;
  background: white;
  border-block: 1px solid var(--el-border-color-lighter);
  overflow: auto;
}
.editor nav button {
  padding: 8px 14px;
  border-radius: 6px;
  border: 0;
  font-size: 14px;
  white-space: nowrap;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-light);
}
.editor nav button:hover,
.editor nav button:focus-visible {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.heading,
.footer-buttons {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}
.footer-buttons {
  gap: 0;
}
.footer-buttons .el-switch {
  margin-right: auto;
}
.editor h3 {
  font-size: 16px;
  color: var(--el-text-color-primary);
  margin: 0;
}
.section {
  scroll-margin-top: 70px;
}
.section + .section {
  margin-top: 22px;
  padding-top: 22px;
  border-top: 1px solid var(--el-border-color-lighter);
}
.basic {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 18px;
  margin-top: 16px;
}
.attributes {
  margin-bottom: 16px;
}
.attributes summary {
  color: var(--el-color-primary);
  cursor: pointer;
}
.attributes .basic {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.validation {
  margin-bottom: 14px;
  text-align: left;
}
@media (max-width: 550px) {
  .editor nav {
    padding-inline: 10px;
  }
  .editor nav button {
    padding-inline: 8px;
    font-size: 13px;
  }
  .basic,
  .attributes .basic {
    grid-template-columns: 1fr;
  }
}
</style>
