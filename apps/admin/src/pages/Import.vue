<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessageBox } from 'element-plus'
import { Check, CircleCheck, Download, FileSpreadsheet, UploadCloud } from '@lucide/vue'
import type { MerchantApi, Profile } from '@weact/api'
import { decodeCsv, downloadCsv, examples, headers, previewCsv, type PreviewRow } from './importCsv'

const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const allowed = computed(
  () => props.profile.scope === 'admin' && props.profile.permissions.includes('product:import'),
)
const canErp = computed(() => props.profile.permissions.includes('product:erp'))
const picker = ref<HTMLInputElement>()
const file = ref<File>()
const checking = ref(false)
const submitting = ref(false)
const dragging = ref(false)
const preview = ref<PreviewRow[]>([])
const error = ref('')
const result = ref<Awaited<ReturnType<MerchantApi['importProducts']>>>()
const page = ref(1)
const showInvalid = ref(false)
const failures = computed(() => preview.value.filter((line) => line.errors.length))
const rows = computed(() => preview.value.flatMap((line) => (line.row ? [line.row] : [])))
const count = computed(() => new Set(rows.value.map((row) => row.code.toUpperCase())).size)
const displayed = computed(() => (showInvalid.value ? failures.value : preview.value))
const visible = computed(() => displayed.value.slice((page.value - 1) * 10, page.value * 10))
const busy = computed(() => checking.value || submitting.value)
const ready = computed(
  () =>
    allowed.value &&
    !busy.value &&
    !error.value &&
    !result.value &&
    rows.value.length &&
    !failures.value.length,
)
const currentStep = computed(() => (result.value ? 3 : preview.value.length ? 2 : 1))
watch(showInvalid, () => (page.value = 1))

function clear() {
  file.value = undefined
  result.value = undefined
  error.value = ''
  showInvalid.value = false
  page.value = 1
  preview.value = []
}
function selectFile() {
  if (!picker.value || busy.value) return
  picker.value.value = ''
  picker.value.click()
}
async function checkFile(files?: FileList | File[]) {
  dragging.value = false
  if (busy.value || !allowed.value || !files?.length) return
  clear()
  if (files.length !== 1) {
    error.value = '每次请选择一个 CSV 文件。'
    return
  }
  const chosen = files[0]
  file.value = chosen
  if (!/\.csv$/i.test(chosen.name)) {
    error.value = '只支持 CSV 文件，请将工作表另存为 CSV 后重试。'
    return
  }
  if (chosen.size > 2 * 1024 * 1024) {
    error.value = '文件超过 2 MB，请拆分后重试。'
    return
  }
  checking.value = true
  try {
    const text = decodeCsv(await chosen.arrayBuffer())
    const [products, recycled] = await Promise.all([
      props.api.products(),
      props.profile.permissions.includes('product:recycle') ? props.api.recycledProducts() : [],
    ])
    preview.value = previewCsv(
      text,
      [...products, ...recycled].map((product) => product.code),
    )
    showInvalid.value = !!failures.value.length
  } catch (e) {
    error.value = e instanceof Error ? e.message : '预检失败，请重新选择文件。'
  } finally {
    checking.value = false
  }
}
function reportErrors() {
  downloadCsv('商品导入错误.csv', [
    ['原始行号', '错误原因', ...headers],
    ...failures.value.map((line) => [line.line, line.errors.join('；'), ...line.cells]),
  ])
}
async function submit() {
  if (!ready.value) return
  submitting.value = true
  try {
    await ElMessageBox.confirm(
      '将在云总库新增 ' +
        count.value +
        ' 款商品，共 ' +
        rows.value.length +
        ' 个 SKU。商品将保存为未分类、已下架，库存按文件中的数量初始化。',
      '确认批量新增',
      { confirmButtonText: '确认新增', cancelButtonText: '返回检查', type: 'info' },
    )
  } catch {
    submitting.value = false
    return
  }
  try {
    result.value = await props.api.importProducts(rows.value)
  } catch (e) {
    error.value = e instanceof Error ? e.message : '导入未完成，请先核对商品列表并重新预检。'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <section class="import">
    <header class="page-head">
      <div>
        <h1>批量导入商品</h1>
        <p>按商品编号合并规格，批量新增云总库商品</p>
      </div>
      <el-button
        v-if="allowed && !result"
        @click="downloadCsv('商品批量导入模板.csv', [headers, ...examples])"
      >
        <Download :size="16" />下载 CSV 模板
      </el-button>
    </header>
    <el-alert
      v-if="!allowed"
      type="warning"
      title="当前账号没有批量导入权限"
      :closable="false"
      show-icon
    />
    <template v-else>
      <article class="panel setup">
        <ol class="steps" aria-label="导入进度">
          <li
            v-for="(title, i) in ['选择文件', '预检与确认', '导入结果']"
            :key="title"
            :class="{ reached: i < currentStep }"
            :aria-current="currentStep === i + 1 ? 'step' : undefined"
          >
            <b
              ><Check v-if="currentStep > i + 1" :size="14" /><template v-else>{{ i + 1 }}</template></b
            >{{ title }}
          </li>
        </ol>
        <div v-if="result" class="result" role="status">
          <CircleCheck :size="44" />
          <h2>导入成功</h2>
          <p>
            已新增 <strong>{{ result.created }}</strong> 款商品，共
            <strong>{{ result.skuCount }}</strong> 个 SKU。
          </p>
          <p>商品保存在「未分类」，当前为已下架状态。请补充图片与分类，再按需上架或授权分店。</p>
          <div class="buttons">
            <el-button @click="clear">继续导入</el-button>
            <el-button v-if="canErp" @click="$router.push('/erp')">查看 ERP 台账</el-button>
            <el-button type="primary" @click="$router.push('/products?status=inactive')"
              >查看已下架商品</el-button
            >
          </div>
        </div>
        <template v-else>
          <input
            ref="picker"
            hidden
            type="file"
            aria-label="选择 CSV 文件"
            accept=".csv,text/csv"
            :disabled="busy"
            @change="checkFile(picker?.files ?? undefined)"
          />
          <button
            v-if="!file"
            type="button"
            class="drop"
            :class="{ dragging }"
            :disabled="busy"
            @click="selectFile"
            @dragover.prevent="dragging = true"
            @dragleave="dragging = false"
            @drop.prevent="checkFile($event.dataTransfer?.files)"
          >
            <UploadCloud :size="32" />
            <span><strong>选择 CSV 文件</strong> 或将文件拖到这里</span>
            <small>支持 UTF-8 和 GBK，单个文件不超过 2 MB，每次最多 500 行 SKU</small>
          </button>
          <div v-else class="file">
            <FileSpreadsheet :size="28" />
            <div>
              <strong>{{ file.name }}</strong><small>{{
                checking ? '正在预检…' : Math.ceil(file.size / 1024) + ' KB'
              }}</small>
            </div>
            <el-button :disabled="busy" @click="selectFile">重新选择</el-button>
            <el-button :disabled="busy" @click="clear">移除</el-button>
          </div>
          <el-alert v-if="error" type="error" :title="error" :closable="false" show-icon>
            <el-button v-if="file" type="primary" link @click="checkFile([file])">重新预检</el-button>
          </el-alert>
        </template>
      </article>
      <article v-if="!result && !preview.length" class="panel instructions">
        <h2>模板填写说明</h2>
        <ul>
          <li>
            下载后替换两行示例数据，保留表头和列序。每个 SKU
            占一行，商品编号和条形码请按文本填写，以保留前导零。
          </li>
          <li>
            同款商品使用相同编号和基础信息，颜色与尺码组合不能重复。没有颜色或尺码时填「默认」。已存在的商品不能重复导入。
          </li>
          <li>
            质地和条形码可留空。性别填男、女或通用。重量以千克计，金额以元计，均最多两位小数。现售价须大于零，库存量为非负整数。
          </li>
        </ul>
        <div class="example">
          <table>
            <caption>
              同一款牛仔裤的两种尺码
            </caption>
            <thead>
              <tr>
                <th v-for="label in headers" :key="label">{{ label }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in examples" :key="row[8]">
                <td v-for="(cell, i) in row" :key="i">{{ cell }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </article>
      <article v-else-if="!result" class="panel preview">
        <div class="preview-head">
          <div>
            <h2>预检结果</h2>
            <p v-if="failures.length" role="alert">
              共 {{ preview.length }} 行，<strong class="red">{{ failures.length }} 行有误</strong
              >。请修正后重新选择文件。
            </p>
            <p v-else role="status">
              预检通过，将新增 {{ count }} 款商品，共 {{ rows.length }} 个 SKU。
            </p>
          </div>
          <div class="buttons">
            <template v-if="failures.length">
              <el-checkbox v-model="showInvalid">仅看错误行</el-checkbox>
              <el-button @click="reportErrors"><Download :size="15" />下载错误明细</el-button>
            </template>
            <el-button type="primary" :disabled="!ready" :loading="submitting" @click="submit"
              >确认导入</el-button
            >
          </div>
        </div>
        <el-table :data="visible" row-key="line">
          <el-table-column prop="line" label="行号" width="65" />
          <el-table-column v-if="failures.length" label="预检结果" min-width="235">
            <template #default="{ row }"
              ><span :class="{ red: row.errors.length }">{{
                row.errors.join('；') || '通过'
              }}</span></template
            >
          </el-table-column>
          <el-table-column
            v-for="(label, i) in headers"
            :key="label"
            :label="label"
            :min-width="i === 10 || i === 1 || i === 0 ? 135 : 92"
            show-overflow-tooltip
          >
            <template #default="{ row }">{{ row.cells[i] || '—' }}</template>
          </el-table-column>
        </el-table>
        <el-pagination
          v-if="displayed.length > 10"
          v-model:current-page="page"
          :total="displayed.length"
          :page-size="10"
          :pager-count="5"
          layout="prev, pager, next"
        />
      </article>
    </template>
  </section>
</template>

<style scoped>
.panel {
  padding: 22px 24px;
  margin-bottom: 18px;
}
h2 {
  font-size: 17px;
  font-weight: 600;
}
p,
li,
small {
  color: #64748b;
  line-height: 1.7;
}
.steps,
.steps li,
.steps b,
.drop,
.buttons,
.file,
.preview-head {
  display: flex;
  align-items: center;
}
.steps {
  list-style: none;
  padding: 0;
  margin: 0 auto 24px;
  max-width: 750px;
  font-weight: 550;
}
.steps li {
  gap: 9px;
  white-space: nowrap;
}
.steps li:not(:first-child) {
  flex: 1;
}
.steps li:not(:first-child)::before {
  content: '';
  height: 1px;
  background: #e1e6ee;
  margin: 0 12px 0 20px;
  flex: 1;
}
.steps .reached,
.drop strong {
  color: var(--accent);
}
.steps b {
  justify-content: center;
  width: 25px;
  height: 25px;
  border-radius: 50%;
  background: #eef1f6;
  font-size: 13px;
}
.reached b {
  color: white;
  background: var(--accent);
}
.drop {
  width: 100%;
  padding: 34px 14px;
  text-align: center;
  gap: 10px;
  flex-direction: column;
  font-size: 15px;
  color: #3d4b61;
  border-radius: 10px;
  border: 1px dashed #afc4ec;
  background: #f7faff;
}
.drop svg,
.file svg {
  color: var(--accent);
}
.drop:hover,
.drop.dragging {
  border-color: var(--accent);
  background: var(--soft);
}
.drop > * {
  pointer-events: none;
}
.file {
  padding: 14px;
  gap: 12px;
  background: #f6f8fc;
  border-radius: 8px;
  flex-wrap: wrap;
}
.file div {
  flex: 1;
  min-width: 110px;
  overflow-wrap: anywhere;
}
.file small {
  display: block;
}
.file + .el-alert {
  margin-top: 14px;
}
.instructions ul {
  padding: 0 0 0 20px;
  margin: 14px 0 20px;
}
.instructions li {
  margin: 6px 0;
}
.instructions li::marker {
  color: var(--accent);
}
.example {
  overflow: auto;
}
.example table {
  border-collapse: collapse;
  font-size: 13px;
  white-space: nowrap;
  width: 100%;
  text-align: left;
}
caption {
  text-align: left;
  margin-bottom: 12px;
  color: #566780;
}
th,
td {
  border-bottom: 1px solid #edf0f5;
  padding: 12px 10px;
}
th {
  background: #f5f7fa;
  color: #53637a;
  font-weight: 500;
}
.preview-head {
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 16px;
}
.buttons {
  flex-wrap: wrap;
  gap: 10px;
  justify-content: center;
}
.buttons .el-button,
.file .el-button {
  margin: 0;
}
.red {
  color: #bd3939;
}
.el-pagination {
  justify-content: flex-end;
  margin-top: 16px;
}
.result {
  text-align: center;
  padding: 30px 0;
}
.result svg {
  color: #08956f;
}
.result h2 {
  margin: 12px 0;
}
.result .buttons {
  margin-top: 24px;
}
@media (max-width: 640px) {
  .panel {
    padding: 16px 12px;
  }
  .steps {
    font-size: 12px;
  }
  .steps li {
    gap: 4px;
    flex-direction: column;
    flex: 1;
  }
  .steps li:not(:first-child)::before {
    display: none;
  }
  .steps b {
    width: 21px;
    height: 21px;
  }
}
</style>
