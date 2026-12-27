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
import { previewCover } from './cover'
import { failureText } from '@weact/ui/OrderList'

const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const managed = profile.permissions.includes('products')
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
const uploading = ref(false)
const confirmed = ref(false)
const root = ref('')
const noProduct = ref(false)
const page = ref(1)
const pageSize = ref(10)
const roots = computed(() => rows.value.filter((c) => c.kind === kind.value && c.isRoot))
const children = (id: string) => rows.value.filter((c) => c.parentId === id)
const count = (r: Category) => r.references + children(r.id).reduce((v, c) => v + c.references, 0)
const group = computed(() =>
  rows.value.filter(
    (c) => !c.isRoot && c.kind === kind.value && (!root.value || c.parentId === root.value),
  ),
)
const filtered = computed(() =>
  group.value.filter(
    (c) =>
      (!noProduct.value || c.references === 0) &&
      [c.name, c.description, parent(c.parentId)].some((t) =>
        t.toLowerCase().includes(term.value.trim().toLowerCase()),
      ),
  ),
)
const parent = (id?: string) => roots.value.find((r) => r.id === id)?.name ?? '—'
const visible = computed(() =>
  filtered.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value),
)
const target = computed(() => roots.value.find((r) => r.id === form.value.parentId))
const canMoveUp = computed(
  () =>
    !managed && !!target.value && children(target.value.id).length === 1 && !!current.value?.references,
)
const moveProducts = computed(() =>
  mode.value === 'delete' && canMoveUp.value
    ? current.value?.references
    : mode.value === 'create' && !managed
      ? target.value?.references
      : 0,
)
const rootBlock = computed(
  () =>
    current.value?.isRoot &&
    (children(current.value.id).length
      ? '还有子分类，请先调整其上级。'
      : !managed && roots.value.length === 1
        ? '本演示需保留一个可选上级。'
        : ''),
)
function selectRoot(id: string) {
  root.value = root.value === id ? '' : id
  page.value = 1
}
function resetFilters() {
  term.value = ''
  root.value = ''
  page.value = 1
  noProduct.value = false
}
async function upload(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  input.value = ''
  formError.value = ''
  uploading.value = true
  try {
    form.value.icon = await previewCover(file)
  } catch (e) {
    formError.value = failureText(e)
  } finally {
    uploading.value = false
  }
}
const heading = computed(() =>
  mode.value === 'create' ? '新增分类' : mode.value === 'edit' ? '编辑分类' : '删除分类',
)
const blocked = computed(
  () =>
    mode.value === 'delete' && (!!rootBlock.value || (!!current.value?.references && !canMoveUp.value)),
)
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
  confirmed.value = false
  form.value = {
    kind: kind.value,
    ...(managed ? { paused: !!row?.paused } : {}),
    parentId: row?.isRoot ? undefined : (row?.parentId ?? (root.value || roots.value[0]?.id)),
    icon: row?.icon ?? '',
    name: row?.name ?? '',
    description: row?.description ?? '',
    sortOrder: row?.sortOrder ?? Math.min(999999, (group.value.at(-1)?.sortOrder ?? 0) + 10),
  }
  formError.value = ''
  mode.value = action
}
async function save() {
  if (
    !mode.value ||
    saving.value ||
    blocked.value ||
    uploading.value ||
    (moveProducts.value && !confirmed.value)
  )
    return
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
    if (managed && mode.value === 'create' && target.value?.references)
      throw Error('上级分类已有商品，请先将商品移至其他分类')
    const move = moveProducts.value ? { moveProducts: moveProducts.value } : {}
    if (old && mode.value === 'delete')
      await api.deleteCategory(old.id, { version: old.version, ...move })
    else if (old) await api.updateCategory(old.id, { ...data, version: old.version })
    else await api.createCategory({ ...data, ...move })
    ElMessage.success(mode.value === 'delete' ? '分类已删除' : '分类已保存')
    mode.value = undefined
    kind.value = data.kind
    resetFilters()
    await load()
    const index = filtered.value.findIndex((c) => c.name === data.name)
    if (index >= 0) page.value = 1 + Math.floor(index / pageSize.value)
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
        <p>
          按商品类型维护两级导航，点击上级查看子分类。{{
            managed ? '款数按当前商品台账统计。' : '款数含回收站，商城只展示在架商品。'
          }}
        </p>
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
        <el-radio-group v-model="kind" aria-label="所属类型" @change="resetFilters">
          <el-radio-button v-for="g in productCategories" :key="g.value" :value="g.value"
            >{{ g.label }} ·
            {{ rows.filter((c) => !c.isRoot && c.kind === g.value).length }}</el-radio-button
          >
        </el-radio-group>
        <el-input
          clearable
          v-model="term"
          @input="page = 1"
          :prefix-icon="Search"
          placeholder="搜索分类名称或说明"
          aria-label="搜索分类"
        />
      </div>
      <div class="roots">
        <article v-for="g in roots" :key="g.id" :class="{ chosen: root === g.id }">
          <button class="root-name" :aria-pressed="root === g.id" @click="selectRoot(g.id)">
            <img v-if="g.icon" :src="g.icon" alt="" /><FolderTree v-else :size="19" />
            <span
              >{{ g.name }}<small>{{ children(g.id).length }} 个子类 · {{ count(g) }} 款</small></span
            >
          </button>
          <div>
            <el-button link @click="open('edit', g)">编辑上级</el-button>
            <el-button link @click="open('delete', g)">删除上级</el-button>
          </div>
        </article>
      </div>
      <div class="tools">
        <div>
          {{ root ? parent(root) : '全部上级' }} · {{ filtered.length }} 个子类
          <el-button v-if="root" link type="primary" @click="selectRoot('')">显示全部</el-button>
        </div>
        <el-checkbox v-model="noProduct" @change="page = 1">只看空分类</el-checkbox>
      </div>
      <el-table
        :data="visible"
        row-key="id"
        :empty-text="term ? '没有匹配的分类' : '该类型暂无分类，请先新增'"
      >
        <el-table-column label="排序值" prop="sortOrder" width="100" align="center" />
        <el-table-column label="分类名称" min-width="180"
          ><template #default="{ row }"
            ><strong
              ><img v-if="row.icon" :src="row.icon" alt="分类图标" /><FolderTree v-else :size="16" />{{
                row.name
              }}</strong
            ></template
          ></el-table-column
        >
        <el-table-column label="上级分类" min-width="140"
          ><template #default="{ row }">{{ parent(row.parentId) }}</template></el-table-column
        >
        <el-table-column v-if="managed" label="展示状态"
          ><template #default="{ row }">{{
            row.paused ? '已暂停' : '展示中'
          }}</template></el-table-column
        >
        <el-table-column v-else label="分类说明" min-width="185" show-overflow-tooltip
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
      <el-pagination
        v-if="filtered.length > 5"
        v-model:current-page="page"
        v-model:page-size="pageSize"
        :page-sizes="[5, 10, 20]"
        :total="filtered.length"
        layout="total, sizes, prev, pager, next"
      />
      <p class="hint">
        <CircleHelp :size="15" /> 数字越小越靠前。同一商品类型内排序值相同时，{{
          managed ? '按栏目编号排列。' : '按分类名称排列。'
        }}
      </p>
    </div>
    <el-dialog
      :model-value="!!mode"
      :title="blocked ? '删除限制' : heading"
      width="min(470px,94vw)"
      :show-close="!saving && !uploading"
      :close-on-click-modal="false"
      :close-on-press-escape="!saving && !uploading"
      @close="mode = undefined"
    >
      <template v-if="mode === 'delete'">
        <p v-if="rootBlock">{{ rootBlock }}</p>
        <p v-else-if="blocked && managed">请先将该分类下的商品移至其他分类。</p>
        <p v-else-if="blocked">
          「{{ current?.name }}」仍关联 {{ current?.references }} 款商品，其中
          {{ current?.recycled }}
          款在回收站。请先恢复回收站中的关联商品，将所有关联商品改到其他分类后再删除。
        </p>
        <p v-else-if="canMoveUp">
          「{{ current?.name }}」为唯一子类。删除后，其商品将回到上级「{{ target?.name }}」。
        </p>
        <p v-else>确定删除「{{ current?.name }}」？删除后将无法在商品编辑器中选择这一分类。</p>
      </template>
      <el-form v-else :disabled="saving" label-position="top" @submit.prevent="save">
        <el-form-item label="上级分类">
          <span v-if="current?.isRoot">一级分类，不能更换上级</span>
          <span v-else-if="managed && current">{{ parent(current.parentId) }}</span>
          <el-select v-else v-model="form.parentId" aria-label="上级分类" @change="confirmed = false">
            <el-option v-if="managed" label="作为一级分类" value="" />
            <el-option v-for="g in roots" :key="g.id" :value="g.id" :label="g.name" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="!managed" label="分类图标">
          <img v-if="form.icon" :src="form.icon" alt="分类图标预览" />
          <label class="picker"
            >{{ uploading ? '正在处理' : form.icon ? '更换图标' : '上传图标'
            }}<input
              type="file"
              aria-label="选择分类图标"
              :disabled="uploading"
              accept="image/jpeg,image/webp,image/png"
              @change="upload"
          /></label>
          <el-button v-if="form.icon" link type="danger" :disabled="uploading" @click="form.icon = ''"
            >移除图标</el-button
          >
        </el-form-item>
        <el-form-item label="分类名称" required
          ><el-input v-model="form.name" maxlength="32" show-word-limit placeholder="请输入分类名称"
        /></el-form-item>
        <el-form-item v-if="managed" label="暂停展示"
          ><el-switch v-model="form.paused" aria-label="暂停展示"
        /></el-form-item>
        <el-form-item v-else label="分类说明"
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
            current.name +
            '下有 ' +
            current.references +
            ' 款关联商品，改名会同步所有门店，保留历史订单。'
          "
          type="info"
          :closable="false"
        />
      </el-form>
      <div v-if="moveProducts">
        <p v-if="mode === 'create'">上级已有商品。新增首个子类会将这些商品移入新分类。</p>
        <el-checkbox v-model="confirmed">确认迁移 {{ moveProducts }} 款关联商品，含回收站</el-checkbox>
      </div>
      <el-alert v-if="formError" :title="formError" type="error" :closable="false" />
      <template #footer>
        <el-button :disabled="saving || uploading" @click="mode = undefined">{{
          blocked ? '知道了' : '取消'
        }}</el-button>
        <el-button
          v-if="!blocked"
          :type="mode === 'delete' ? 'danger' : 'primary'"
          :loading="saving"
          :disabled="uploading || (!!moveProducts && !confirmed)"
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
.roots {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 315px), 1fr));
  gap: 12px;
  margin-bottom: 14px;
}
.roots article {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  padding: 12px 14px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background: var(--el-fill-color-lighter);
}
.roots .chosen {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.root-name {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 10px;
  text-align: left;
  background: transparent;
  border: 0;
  cursor: pointer;
  font: inherit;
  color: var(--el-text-color-primary);
  padding: 0;
  overflow-wrap: anywhere;
}
.root-name small {
  display: block;
  margin: 3px 0 0;
  font-size: 12px;
}
.root-name svg {
  color: var(--el-color-primary);
}
img {
  width: 36px;
  height: 36px;
  border-radius: 7px;
  object-fit: cover;
}
.picker {
  display: inline-flex;
  position: relative;
  margin: 0 12px;
  padding: 0 10px;
  border-radius: 6px;
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
  cursor: pointer;
  overflow: hidden;
}
.picker input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.picker:focus-within {
  outline: 2px solid var(--el-color-primary);
}
.el-pagination {
  margin-top: 15px;
  flex-wrap: wrap;
}
</style>
