<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowDown, ArrowUp, Check, Plus, RefreshCw, Truck } from '@lucide/vue'
import { ElMessage } from 'element-plus'
import type { CarrierSettings, MerchantApi, Profile } from '@weact/api'
import ExpressBook from './payments/ExpressBook.vue'
import CarrierInput from '@weact/ui/CarrierInput.vue'
import { failureText } from '@weact/ui/OrderList'

const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const allowed = computed(
  () =>
    profile.scope === 'admin' &&
    profile.permissions.includes('carrier:manage') &&
    profile.permissions.includes('order:write'),
)
const tab = ref<'list' | 'slip' | 'fee'>('list')
const demo = __WEACT_BACKEND__ !== 'api'
const settings = ref<CarrierSettings>()
const rows = computed(() => settings.value?.names ?? [])
const preview = ref('')
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const draft = ref('')
const editor = ref<{ mode: 'add' | 'edit' | 'remove'; index: number }>()
const title = { add: '添加快递公司', edit: '编辑快递公司', remove: '移除快递公司' }
const editError = ref('')
const presets = [
  '顺丰速运',
  '中通速递',
  '圆通速递',
  '申通快递',
  '韵达快递',
  '中国邮政EMS',
  '京东物流',
  '极兔速递',
  '德邦快递',
  'DHL',
  'UPS',
  'FedEx',
]
const key = (name: string) => name.trim().normalize('NFKC').toLowerCase()
const suggestions = computed(() => {
  const existing = new Set(rows.value.map(key))
  return presets.filter((name) => !existing.has(key(name)))
})
async function load() {
  if (!allowed.value || saving.value || loading.value) return
  loading.value = true
  error.value = ''
  try {
    settings.value = await api.carriers()
    preview.value = ''
  } catch (e) {
    error.value = failureText(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)
function fillName(name: string) {
  draft.value = name
  editError.value = ''
}
function open(mode: 'add' | 'edit' | 'remove', index = -1) {
  if (loading.value || saving.value || error.value || !settings.value) return
  fillName(rows.value[index] ?? '')
  editor.value = { mode, index }
}
async function save(names: string[]) {
  if (!allowed.value || !settings.value || saving.value || loading.value || error.value) return
  saving.value = true
  try {
    settings.value = await api.updateCarriers({ version: settings.value.version, names })
    preview.value = ''
    ElMessage.success('常用快递公司已保存')
  } catch (e) {
    error.value = failureText(e)
  } finally {
    editor.value = undefined
    saving.value = false
  }
}
function move(index: number, step: number) {
  const names = [...rows.value]
  if (index + step < 0 || index + step >= names.length) return
  names.splice(index + step, 0, ...names.splice(index, 1))
  void save(names)
}
function confirm() {
  if (!editor.value) return
  const { mode, index } = editor.value
  const names = [...rows.value]
  if (mode === 'remove') names.splice(index, 1)
  else {
    const name = draft.value.trim()
    if (!name) {
      editError.value = '请输入快递公司名称'
      return
    }
    if (names.some((item, i) => i !== index && key(item) === key(name))) {
      editError.value = '该快递公司已在列表中'
      return
    }
    if (mode === 'add') names.push(name)
    else names[index] = name
  }
  void save(names)
}
</script>
<template>
  <el-result v-if="!allowed" icon="warning" title="暂无快递公司管理权限" />
  <template v-else>
    <el-tabs v-if="demo && profile.permissions.includes('office:express')" v-model="tab">
      <el-tab-pane label="常用快递公司" name="list" />
      <el-tab-pane label="快递登记" name="slip" />
      <el-tab-pane label="快递类型与邮费" name="fee" />
    </el-tabs>
    <ExpressBook v-if="tab !== 'list'" :api="api" :profile="profile" :kind="tab" />
    <template v-else>
      <header class="page-head">
        <div>
          <h1>常用快递公司</h1>
          <p>{{ profile.brand }} · 云总店和各分店共用这份发货列表</p>
        </div>
        <div>
          <el-button :icon="RefreshCw" :loading="loading" :disabled="saving" @click="load"
            >刷新</el-button
          >
          <el-button
            :icon="Plus"
            type="primary"
            :disabled="!settings || !!error || loading || saving || rows.length >= 30"
            @click="open('add')"
            >添加快递公司</el-button
          >
        </div>
      </header>
      <el-alert v-if="error" :title="error" type="error" show-icon :closable="false"
        ><el-button @click="load">重新加载</el-button></el-alert
      >
      <div v-else v-loading="loading" class="carriers">
        <section class="panel directory">
          <div class="heading">
            <h2>发货选项</h2>
            <span>{{ rows.length }} / 30 家</span>
          </div>
          <el-table
            :data="rows"
            :row-key="(name: string) => name"
            empty-text="暂无常用快递公司，发货时可以手动填写"
          >
            <el-table-column type="index" label="顺序" width="64" align="center" />
            <el-table-column label="快递公司" min-width="148">
              <template #default="{ row }"
                ><b>{{ row }}</b></template
              >
            </el-table-column>
            <el-table-column label="调整顺序" width="118" align="center">
              <template #default="{ $index }">
                <el-button
                  :icon="ArrowUp"
                  aria-label="上移"
                  title="上移"
                  circle
                  size="small"
                  :disabled="saving || !$index"
                  @click="move($index, -1)"
                />
                <el-button
                  :icon="ArrowDown"
                  aria-label="下移"
                  title="下移"
                  circle
                  size="small"
                  :disabled="saving || $index === rows.length - 1"
                  @click="move($index, 1)"
                />
              </template>
            </el-table-column>
            <el-table-column label="操作" width="120" fixed="right" align="center">
              <template #default="{ $index }">
                <el-button type="primary" link :disabled="saving" @click="open('edit', $index)"
                  >编辑</el-button
                >
                <el-button type="danger" link :disabled="saving" @click="open('remove', $index)"
                  >移除</el-button
                >
              </template>
            </el-table-column>
          </el-table>
        </section>
        <section v-if="settings" class="panel sample">
          <h2><Truck :size="20" />发货预览</h2>
          <p>试选常用快递，或直接填写其他公司名称。</p>
          <CarrierInput v-model="preview" :api="api" :preview="settings" />
          <ul>
            <li><Check :size="16" />普通订单发货、修改物流及积分兑换单发货均可使用。</li>
            <li><Check :size="16" />调整后，在下次打开发货窗口时生效。</li>
            <li><Check :size="16" />改名或移除不会改动历史物流记录和运费。</li>
          </ul>
        </section>
      </div>
      <el-dialog
        v-if="editor"
        :model-value="true"
        :title="title[editor.mode]"
        width="min(438px, 96vw)"
        :close-on-click-modal="false"
        :close-on-press-escape="!saving"
        :show-close="!saving"
        @close="editor = undefined"
      >
        <template v-if="editor.mode === 'remove'">
          <p class="remove">确认从常用快递中移除「{{ draft }}」？历史订单保留原名称。</p>
        </template>
        <el-form v-else label-position="top" @submit.prevent="confirm">
          <el-form-item label="快递公司名称" required :error="editError">
            <el-input
              v-model="draft"
              maxlength="30"
              :disabled="saving"
              show-word-limit
              placeholder="例如 顺丰速运"
              @input="editError = ''"
            />
          </el-form-item>
          <template v-if="editor.mode === 'add' && suggestions.length">
            <span>快速填入</span>
            <div class="suggestions">
              <el-button
                v-for="name in suggestions"
                :key="name"
                size="small"
                :disabled="saving"
                @click="fillName(name)"
                >{{ name }}</el-button
              >
            </div>
          </template>
        </el-form>
        <template #footer>
          <el-button :disabled="saving" @click="editor = undefined">取消</el-button>
          <el-button
            :type="editor.mode === 'remove' ? 'danger' : 'primary'"
            :loading="saving"
            @click="confirm"
            >{{ editor.mode === 'remove' ? '确认移除' : '保存' }}</el-button
          >
        </template>
      </el-dialog>
    </template>
  </template>
</template>
<style scoped>
.carriers {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(300px, 31%);
  align-items: start;
  gap: 18px;
  min-height: 200px;
}
.directory,
.sample {
  padding: 20px;
  min-width: 0;
}
.heading,
h2,
li,
.suggestions {
  display: flex;
  gap: 9px;
  align-items: center;
}
.heading {
  justify-content: space-between;
  margin-bottom: 18px;
  color: #63758c;
  font-size: 13px;
}
h2 {
  font-size: 16px;
  color: #1c304c;
  margin: 0;
}
b {
  font-weight: 500;
  overflow-wrap: anywhere;
}
.sample p,
ul {
  font-size: 13px;
  color: #61748d;
  line-height: 1.75;
}
.sample p {
  margin: 14px 0;
}
ul {
  border-top: 1px solid var(--el-border-color-lighter);
  margin: 18px 0 0;
  padding: 6px 0 0;
}
li {
  align-items: flex-start;
  margin-top: 12px;
}
.sample svg {
  color: var(--el-color-primary);
  flex: none;
}
li svg {
  margin-top: 3px;
}
.directory :deep(.el-table__cell) {
  padding: 12px 0;
}
.remove {
  line-height: 1.8;
  overflow-wrap: anywhere;
}
.suggestions {
  margin-top: 10px;
  flex-wrap: wrap;
}
.suggestions .el-button {
  margin: 0;
}
@media (max-width: 1100px) {
  .carriers {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
