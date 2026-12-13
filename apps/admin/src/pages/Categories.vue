<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Plus, RefreshCw, Search, FolderTree, CircleHelp } from '@lucide/vue'
import {
  productCategories,
  type Category,
  type MerchantApi,
  type Profile,
  type CategoryDraft,
  type ProductKind,
} from '@weact/api'
import { failureText } from '@weact/ui/OrderList'

const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const allowed = computed(
  () => profile.scope === 'admin' && profile.permissions.includes('category:write'),
)
const rows = ref<Category[]>([])
const kind = ref<ProductKind>('apparel')
const term = ref('')
const loading = ref(false)
const error = ref('')
const formError = ref('')
const current = ref<Category>()
const mode = ref<'create' | 'edit' | 'delete'>()
const saving = ref(false)
const form = ref<CategoryDraft>({ kind: 'apparel', name: '', description: '', sortOrder: 10 })
const group = computed(() => rows.value.filter((c) => c.kind === kind.value))
const filtered = computed(() =>
  group.value.filter((c) =>
    [c.name, c.description].some((t) => t.toLowerCase().includes(term.value.trim().toLowerCase())),
  ),
)
const parent = (k: ProductKind) => productCategories.find((g) => g.value === k)?.label
const heading = computed(() =>
  mode.value === 'create' ? '新增分类' : mode.value === 'edit' ? '编辑分类' : '删除分类',
)
const blocked = computed(() => mode.value === 'delete' && !!current.value?.references)
async function load() {
  if (!allowed.value || loading.value) return
  loading.value = true
  error.value = ''
  try {
    rows.value = await api.categories()
  } catch (e) {
    error.value = failureText(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)
function open(action: 'create' | 'edit' | 'delete', row?: Category) {
  current.value = row
  form.value = {
    kind: kind.value,
    name: row?.name ?? '',
    description: row?.description ?? '',
    sortOrder: row?.sortOrder ?? Math.min(999999, (group.value.at(-1)?.sortOrder ?? 0) + 10),
  }
  formError.value = ''
  mode.value = action
}
async function save() {
  if (!mode.value || saving.value || blocked.value) return
  const old = current.value
  const data = {
    ...form.value,
    name: form.value.name.trim(),
    description: form.value.description.trim(),
  }
  if (!data.name) {
    formError.value = '请填写分类名称'
    return
  }
  if (!Number.isInteger(data.sortOrder) || data.sortOrder < 0 || data.sortOrder > 999999) {
    formError.value = '请输入 0 至 999999 的整数'
    return
  }
  saving.value = true
  formError.value = ''
  try {
    if (old && mode.value === 'delete') await api.deleteCategory(old.id, { version: old.version })
    else if (old) await api.updateCategory(old.id, { ...data, version: old.version })
    else await api.createCategory(data)
    ElMessage.success(mode.value === 'delete' ? '分类已删除' : '分类已保存')
    mode.value = undefined
    kind.value = data.kind
    term.value = ''
    await load()
  } catch (e) {
    formError.value = failureText(e)
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <el-result v-if="!allowed" icon="warning" title="暂无商品分类管理权限" />
  <section v-else>
    <header class="page-head">
      <div>
        <h1>商品分类</h1>
        <p>维护品牌商品的末级分类。商城只展示当前店铺有在架商品的分类。</p>
      </div>
      <div>
        <el-button :icon="RefreshCw" :loading="loading" @click="load">刷新</el-button>
        <el-button type="primary" :icon="Plus" :disabled="loading || !!error" @click="open('create')"
          >新增分类</el-button
        >
      </div>
    </header>
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <div v-else class="panel categories" v-loading="loading">
      <div class="tools">
        <el-radio-group v-model="kind" aria-label="所属类型" @change="term = ''">
          <el-radio-button v-for="g in productCategories" :key="g.value" :value="g.value"
            >{{ g.label }} · {{ rows.filter((c) => c.kind === g.value).length }}</el-radio-button
          >
        </el-radio-group>
        <el-input
          clearable
          v-model="term"
          :prefix-icon="Search"
          placeholder="搜索分类名称或说明"
          aria-label="搜索分类"
        />
      </div>
      <el-table
        :data="filtered"
        row-key="id"
        :empty-text="term ? '没有匹配的分类' : '该类型暂无分类，请先新增'"
      >
        <el-table-column label="排序值" prop="sortOrder" width="100" align="center" />
        <el-table-column label="分类名称" min-width="180"
          ><template #default="{ row }"
            ><strong><FolderTree :size="16" />{{ row.name }}</strong></template
          ></el-table-column
        >
        <el-table-column label="分类说明" min-width="185" show-overflow-tooltip
          ><template #default="{ row }">{{ row.description || '—' }}</template></el-table-column
        >
        <el-table-column label="关联商品" width="165">
          <template #default="{ row }"
            >{{ row.references }} 款
            <small v-if="row.recycled">含回收站 {{ row.recycled }} 款</small></template
          >
        </el-table-column>
        <el-table-column label="操作" width="142" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="open('edit', row)">编辑</el-button>
            <el-button link :type="row.references ? 'info' : 'danger'" @click="open('delete', row)">{{
              row.references ? '删除限制' : '删除'
            }}</el-button>
          </template>
        </el-table-column>
      </el-table>
      <p class="hint">
        <CircleHelp :size="15" /> 数字越小越靠前。同一商品类型内排序值相同时，按分类名称排列。
      </p>
    </div>
    <el-dialog
      :model-value="!!mode"
      :title="blocked ? '删除限制' : heading"
      width="min(470px,94vw)"
      :show-close="!saving"
      :close-on-click-modal="false"
      :close-on-press-escape="!saving"
      @close="mode = undefined"
    >
      <template v-if="mode === 'delete'">
        <p v-if="blocked">
          「{{ current?.name }}」仍关联 {{ current?.references }} 款商品，其中
          {{ current?.recycled }}
          款在回收站。请先恢复回收站中的关联商品，将所有关联商品改到其他分类后再删除。
        </p>
        <p v-else>确定删除「{{ current?.name }}」？删除后将无法在商品编辑器中选择这一分类。</p>
      </template>
      <el-form v-else :disabled="saving" label-position="top" @submit.prevent="save">
        <el-form-item label="上级分类">
          <el-radio-group v-model="form.kind" :disabled="!!current">
            <el-radio-button v-for="g in productCategories" :key="g.value" :value="g.value">{{
              g.label
            }}</el-radio-button>
          </el-radio-group></el-form-item
        >
        <el-form-item label="分类名称" required
          ><el-input v-model="form.name" maxlength="32" show-word-limit placeholder="请输入分类名称"
        /></el-form-item>
        <el-form-item label="分类说明"
          ><el-input
            v-model="form.description"
            type="textarea"
            :rows="3"
            maxlength="250"
            show-word-limit
            placeholder="选填，用于后台辨识分类"
        /></el-form-item>
        <el-form-item label="排序值" required
          ><el-input-number
            v-model="form.sortOrder"
            :min="0"
            :max="999999"
            controls-position="right"
            aria-label="分类排序值"
          /><small>数字越小越靠前</small></el-form-item
        >
        <el-alert
          v-if="current?.references"
          :title="
            parent(current.kind) +
            '下有 ' +
            current.references +
            ' 款关联商品，改名会同步所有门店，保留历史订单。'
          "
          type="info"
          :closable="false"
        />
      </el-form>
      <el-alert v-if="formError" :title="formError" type="error" :closable="false" />
      <template #footer>
        <el-button :disabled="saving" @click="mode = undefined">{{
          blocked ? '知道了' : '取消'
        }}</el-button>
        <el-button
          v-if="!blocked"
          :type="mode === 'delete' ? 'danger' : 'primary'"
          :loading="saving"
          @click="save"
          >{{ mode === 'delete' ? '确认删除' : '保存分类' }}</el-button
        >
      </template>
    </el-dialog>
  </section>
</template>
<style scoped>
.categories {
  padding: 20px;
}
.tools,
.hint,
strong {
  display: flex;
  align-items: center;
  gap: 10px;
}
.tools {
  justify-content: space-between;
  flex-wrap: wrap;
  margin-bottom: 18px;
}
.tools .el-input {
  width: 260px;
  max-width: 100%;
}
strong {
  color: var(--el-text-color-primary);
  overflow-wrap: anywhere;
}
strong svg {
  color: var(--el-color-primary);
  flex-shrink: 0;
}
small,
.hint {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
small {
  margin-left: 8px;
}
.hint {
  margin: 18px 0 0;
}
</style>
