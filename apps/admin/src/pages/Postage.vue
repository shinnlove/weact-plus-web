<script setup lang="ts">
import { ref, onMounted } from 'vue'
import type { MerchantApi, Mode, FeeLine } from '@weact/api'
import { ElMessage, ElMessageBox } from 'element-plus'
import { carriers } from '@weact/api'
import { failureText } from '@weact/ui/OrderList'
const { api } = defineProps<{ api: MerchantApi }>()
const query = ref<'mode_name' | 'exp_company'>('mode_name'),
  term = ref(''),
  chosen = ref<Mode[]>([])
let submitted: { field: typeof query.value; term: string } | undefined
function search(reset = false) {
  if (busy.value) return
  if (reset) {
    term.value = ''
    query.value = 'mode_name'
  }
  submitted = term.value.trim() ? { field: query.value, term: term.value.trim() } : undefined
  page.value = 1
  void run(load)
}
async function batch(action: 'on' | 'off' | 'delete') {
  const selected = [...chosen.value]
  if (!selected.length || busy.value) return
  const titles = { on: '启用', off: '停用', delete: '删除' }
  if (
    !(await ElMessageBox.confirm(
      '确认' +
        titles[action] +
        '选中的 ' +
        selected.length +
        ' 个模板？' +
        (action === 'delete' ? '模板的地区明细也将删除。' : ''),
      '批量' + titles[action],
      { type: 'warning' },
    ).then(
      () => true,
      () => false,
    ))
  )
    return
  await run(async () => {
    const ids = selected.map((m) => m.mode_id).join(',')
    if (action === 'delete') await api.postage.remove(ids)
    else await api.postage.toggle(ids, action === 'on')
    await load()
  })
}
async function dropLine(i: number) {
  const line = lines.value[i]
  if (!line?.detail_id) {
    lines.value.splice(i, 1)
    return
  }
  if (
    !(await ElMessageBox.confirm(
      '确认立即删除「' +
        line.designated_area +
        '」地区组？此操作独立保存，关闭编辑窗口也会生效。删除最后一个地区组将停用该模板。',
      '删除地区组',
      { type: 'warning' },
    ).then(
      () => true,
      () => false,
    ))
  )
    return
  await run(async () => {
    await api.postage.deleteDetail(line.detail_id)
    lines.value.splice(i, 1)
    if (!lines.value.some((l) => l.detail_id) && draft.value) draft.value.status = 0
    if (!lines.value.length) add()
    await load()
  })
}
const rows = ref<Mode[]>([]),
  total = ref(0),
  page = ref(1),
  busy = ref(false),
  error = ref('')
const draft = ref<Mode>(),
  lines = ref<FeeLine[]>([])
async function run(work: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await work()
  } catch (e) {
    error.value = failureText(e)
  } finally {
    busy.value = false
  }
}
async function load() {
  const result = submitted
    ? await api.postage.search(submitted.field, submitted.term, page.value)
    : await api.postage.list(page.value)
  chosen.value = []
  rows.value = result.rows
  total.value = result.total
  if (!rows.value.length && page.value > 1) {
    page.value--
    await load()
  }
}
onMounted(() => run(load))
function add() {
  lines.value.push({ detail_id: '', designated_area: '', first_fee: 0, added_fee: 0 })
}
function edit(m?: Mode) {
  run(async () => {
    lines.value = m ? await api.postage.details(m.mode_id) : []
    if (!lines.value.length) add()
    draft.value = m
      ? { ...m }
      : {
          mode_id: '',
          mode_name: '',
          exp_company: '',
          mode_sort: 0,
          first_weight: 1,
          added_weight: 1,
          status: 0,
          remark: '',
        }
  })
}
function save() {
  run(async () => {
    if (!draft.value) return
    if (lines.value.some((l) => !l.designated_area.trim() || l.designated_area.includes('|')))
      throw Error('各组请填写省份，用逗号分隔')
    await api.postage.save(draft.value, lines.value)
    draft.value = undefined
    ElMessage.success('已保存邮费模板')
    await load()
  })
}
async function remove(m: Mode) {
  if (
    !(await ElMessageBox.confirm('确定删除「' + m.mode_name + '」及其地区明细？', '删除邮费模板', {
      type: 'warning',
    }).then(
      () => true,
      () => false,
    ))
  )
    return
  await run(async () => {
    await api.postage.remove(m.mode_id)
    await load()
  })
}
function closeEditor() {
  draft.value = undefined
  error.value = ''
}
</script>
<template>
  <section class="postage">
    <header>
      <div>
        <h2>邮费模板</h2>
        <p>按排序依次匹配启用的模板。免邮商品和自提订单不收运费。</p>
      </div>
      <el-button type="primary" :disabled="busy" @click="edit()">新增模板</el-button>
    </header>
    <el-alert v-if="error && !draft" :title="error" type="error" :closable="false" />
    <div class="controls">
      <el-select v-model="query" aria-label="查询类型" style="width: 120px" @change="term = ''"
        ><el-option label="模板名称" value="mode_name" /><el-option label="快递公司" value="exp_company"
      /></el-select>
      <el-input
        v-if="query === 'mode_name'"
        v-model="term"
        clearable
        style="width: 205px"
        placeholder="搜索邮费模板"
        @keyup.enter="search()"
      />
      <el-select
        v-else
        v-model="term"
        style="width: 205px"
        filterable
        clearable
        allow-create
        default-first-option
        placeholder="选择或输入公司"
      >
        <el-option
          v-for="(label, key) of carriers"
          :key="key"
          :label="key + ' · ' + label"
          :value="key"
        />
      </el-select>
      <el-button :disabled="busy" @click="search()">查询</el-button>
      <el-button :disabled="busy" @click="search(true)">重置</el-button>
      <el-button :disabled="busy || !chosen.length" @click="batch('on')">批量启用</el-button>
      <el-button :disabled="busy || !chosen.length" @click="batch('off')">批量停用</el-button>
      <el-button type="danger" plain :disabled="busy || !chosen.length" @click="batch('delete')"
        >批量删除</el-button
      >
    </div>
    <el-table :data="rows" stripe @selection-change="chosen = $event">
      <el-table-column type="selection" width="44" />
      <el-table-column prop="mode_sort" label="排序" width="72" />
      <el-table-column prop="mode_name" label="模板名称" min-width="150" />
      <el-table-column prop="exp_company" label="快递公司" min-width="120"
        ><template #default="{ row }">{{
          carriers[row.exp_company] || row.exp_company
        }}</template></el-table-column
      >
      <el-table-column prop="first_weight" label="首重 (kg)" />
      <el-table-column prop="added_weight" label="续重 (kg)" />
      <el-table-column label="状态"
        ><template #default="{ row }"
          ><el-tag :type="row.status ? 'success' : 'info'">{{
            row.status ? '启用' : '停用'
          }}</el-tag></template
        ></el-table-column
      >
      <el-table-column label="操作" width="182"
        ><template #default="{ row }">
          <el-button link type="primary" :disabled="busy" @click="edit(row)">编辑</el-button>
          <el-button
            link
            :disabled="busy"
            @click="
              run(async () => {
                await api.postage.toggle(row.mode_id, !row.status)
                await load()
              })
            "
            >{{ row.status ? '停用' : '启用' }}</el-button
          >
          <el-button link type="danger" :disabled="busy" @click="remove(row)">删除</el-button>
        </template></el-table-column
      >
    </el-table>
    <el-pagination
      v-if="total > 20"
      v-model:current-page="page"
      :disabled="busy"
      :total="total"
      :page-size="20"
      layout="prev,pager,next"
      @current-change="run(load)"
    />
    <el-dialog
      :model-value="!!draft"
      :title="draft?.mode_id ? '编辑邮费模板' : '新增邮费模板'"
      width="min(840px,94vw)"
      :close-on-click-modal="false"
      @close="closeEditor"
    >
      <el-form v-if="draft" label-position="top" :disabled="busy">
        <div class="fields">
          <el-form-item label="模板名称"
            ><el-input v-model="draft.mode_name" maxlength="50"
          /></el-form-item>
          <el-form-item label="快递公司"
            ><el-select
              v-model="draft.exp_company"
              filterable
              allow-create
              default-first-option
              placeholder="选择或输入公司"
            >
              <el-option
                v-for="(label, key) of carriers"
                :key="key"
                :label="key + ' · ' + label"
                :value="key"
              /> </el-select
          ></el-form-item>
          <el-form-item label="是否启用"
            ><el-switch v-model="draft.status" :active-value="1" :inactive-value="0"
          /></el-form-item>
          <el-form-item label="首重 (kg)"
            ><el-input-number v-model="draft.first_weight" :min="0" :precision="2"
          /></el-form-item>
          <el-form-item label="续重 (kg)"
            ><el-input-number v-model="draft.added_weight" :min="0.01" :precision="2"
          /></el-form-item>
          <el-form-item label="排序"
            ><el-input-number v-model="draft.mode_sort" :precision="0"
          /></el-form-item>
        </div>
        <p>每组填写收件地址的省份全称，用逗号分隔。同一模板内省份不能重复。</p>
        <div v-for="(line, i) in lines" :key="i" class="regions">
          <el-form-item label="指定地区"
            ><el-input v-model="line.designated_area" placeholder="浙江省,江苏省,上海市"
          /></el-form-item>
          <el-form-item label="首费 (元)"
            ><el-input-number v-model="line.first_fee" :precision="2" :min="0"
          /></el-form-item>
          <el-form-item label="续费 (元)"
            ><el-input-number v-model="line.added_fee" :precision="2" :min="0"
          /></el-form-item>
          <el-button
            link
            type="danger"
            :disabled="busy || (!line.detail_id && lines.length === 1)"
            @click="dropLine(i)"
            >{{ line.detail_id ? '立即删除' : '移除' }}</el-button
          >
        </div>
        <el-button link type="primary" :disabled="lines.length >= 100" @click="add"
          >＋ 添加地区组</el-button
        >
        <el-form-item label="备注"><el-input v-model="draft.remark" maxlength="300" /></el-form-item>
      </el-form>
      <el-alert v-if="error" :title="error" type="error" :closable="false" />
      <template #footer
        ><el-button :disabled="busy" @click="draft = undefined">取消</el-button
        ><el-button type="primary" :loading="busy" @click="save">保存模板</el-button></template
      >
    </el-dialog>
  </section>
</template>
<style scoped>
.controls {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
  margin-bottom: 15px;
}
.postage {
  background: var(--el-bg-color);
  padding: 24px;
  border-radius: 14px;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
h2 {
  margin: 0;
  font-size: 21px;
}
p {
  font-size: 14px;
  color: var(--el-text-color-secondary);
  margin: 8px 0 20px;
}
.fields,
.regions {
  display: grid;
  gap: 0 14px;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.regions {
  grid-template-columns: minmax(160px, 1fr) 160px 160px auto;
  align-items: center;
}
:deep(.el-input-number) {
  max-width: 100%;
}
@media (max-width: 760px) {
  .fields,
  .regions {
    grid-template-columns: 1fr 1fr;
  }
}
</style>
