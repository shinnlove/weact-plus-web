<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessageBox } from 'element-plus'
import { spring } from '@weact/api'
import { signInOffice } from '@weact/ui/liveOffice'

type Enterprise = {
  e_id: string
  e_name: string
  account: string
  service_end_time: string | number | null
}
type Contract = { id: string; title: string; state: string; plan: string | null; expires?: string }
type Identity = { authenticated: boolean; userId: string; role: string; tenantId: string }
const root = '/SuperAdmin/EnterpriseAuth/'
const demoMode = __WEACT_BACKEND__ !== 'api'
const identity = ref<Identity>()
const loginTenant = ref(new URLSearchParams(location.search).get('e_id') || '')
const remote = spring({ token: () => '' }, (s) => {
  if (
    !identity.value ||
    s.role !== 'PLATFORM' ||
    identity.value.userId !== s.userId ||
    identity.value.tenantId !== s.tenantId
  )
    throw new Error('操作员已变更，请刷新后重试')
})
const request =
  __WEACT_BACKEND__ === 'api'
    ? remote
    : async <T,>(path: string, fields?: object, key?: string) => {
        const demo = await import('./platformDemo')
        return demo.request<T>(path, fields instanceof URLSearchParams ? fields : undefined, key)
      }
const query = ref('')
const page = ref(1)
const total = ref(0)
const tenants = ref<Enterprise[]>([])
const selected = ref<Enterprise>()
const items = ref<Contract[]>([])
const branch = ref('')
const loadedBranch = ref('')
const plans = computed(() => [
  ...new Set(items.value.map((x) => x.plan).filter((p): p is string => !!p && /^\d+$/.test(p))),
])
const months = ref(1)
const opening = ref(false)
const form = reactive({ eid: '', ena: '', eac: '', epa: '' })
const busy = ref(false)
const error = ref('')
const note = ref('')
let previous: { key: string; body: string } | undefined

async function run(action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  error.value = note.value = ''
  try {
    await action()
  } catch (e) {
    if (e !== 'cancel' && e !== 'close')
      error.value = e instanceof Error ? e.message : '操作结果未确认，请刷新核实'
  } finally {
    busy.value = false
  }
}
async function list(n = 1) {
  const result = await request<{ total: number; rows: Enterprise[] }>(
    root +
      'readEnterprise?' +
      new URLSearchParams({ page: String(n), rows: '12', searchcontent: query.value.trim() }),
  )
  if (!Array.isArray(result.rows)) throw new Error('企业列表返回异常')
  tenants.value = result.rows
  page.value = n
  total.value = result.total
}
async function load(tenant: Enterprise, target = '') {
  selected.value = tenant
  items.value = []
  loadedBranch.value = branch.value = target
  items.value = await request<Contract[]>(
    root + 'contracts?' + new URLSearchParams({ tenant: tenant.e_id, branch: target }),
  )
}
async function adjust(enabled: boolean, item?: Contract, plan?: string) {
  const e = selected.value!
  const target = loadedBranch.value
  const action = (enabled ? '开通' : '暂停') + (item?.title || '套餐 ' + plan + ' 中的全部服务')
  await ElMessageBox.confirm(
    e.e_name + ' · ' + (target || '总部') + ' · ' + action + '？',
    '调整服务授权',
  )
  const args = new URLSearchParams({ tenant: e.e_id, branch: target, enabled: String(enabled) })
  if (item) args.set('service', item.id)
  if (plan) args.set('plan', plan)
  items.value = await request<Contract[]>(root + 'adjust', args)
  note.value =
    __WEACT_BACKEND__ === 'api'
      ? '服务已更新，商户刷新工作台可查看变更。'
      : '演示授权已更新，仅在本窗口生效。'
}
async function renew() {
  const e = selected.value!
  const payload = new URLSearchParams({
    e_id: e.e_id,
    continuetime: String(months.value),
    continueOrMinus: '1',
  })
  await ElMessageBox.confirm(e.e_name + ' 合同续期 ' + months.value + ' 个月？', '确认续期')
  if (previous?.body !== payload.toString())
    previous = { key: crypto.randomUUID(), body: payload.toString() }
  await request(root + 'putOffEnterpriseService', payload, previous.key)
  previous = undefined
  await list(page.value)
  await load(tenants.value.find((t) => t.e_id === e.e_id) || e, loadedBranch.value)
  note.value = '合同已续期。'
}
async function create() {
  await request(root + 'addAuthConfirm', new URLSearchParams(form))
  query.value = form.eac
  Object.assign(form, { eid: '', ena: '', eac: '', epa: '' })
  opening.value = false
  await list()
  note.value = '企业已开通。请选择企业核对套餐。'
}
function expires(value: string | number | null) {
  if (!value) return '未设置'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString('zh-CN')
}
async function logout() {
  if (demoMode) {
    if (parent !== window) parent.postMessage({ weactPreview: 'home' }, '*')
    else location.assign('../')
    return
  }
  await request('/auth/logout', {})
  location.reload()
}
onMounted(() =>
  run(async () => {
    const s = await request<Identity>('/auth/status')
    if (!s.authenticated) return
    if (s.role !== 'PLATFORM') throw new Error('此入口仅供平台管理员使用')
    identity.value = s
    await list()
    if (__WEACT_BACKEND__ === 'offline' && tenants.value[0]) await load(tenants.value[0])
  }),
)
</script>

<template>
  <main class="contracts">
    <header>
      <h1>企业服务与授权</h1>
      <span>微动 · 平台管理{{ demoMode ? ' · 独立样例，刷新后还原' : '' }}</span>
      <el-button v-if="identity" :disabled="busy" @click="run(logout)">退出</el-button>
    </header>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <el-alert v-if="note" :title="note" type="success" :closable="false" />
    <form v-if="!identity" @submit.prevent="signInOffice(loginTenant)">
      <el-input v-model.trim="loginTenant" placeholder="平台账号所属企业编号" maxlength="32" />
      <el-button type="primary" :disabled="busy || !loginTenant" native-type="submit"
        >前往统一登录</el-button
      >
    </form>
    <template v-else>
      <form @submit.prevent="run(() => list())">
        <el-input v-model="query" placeholder="企业名称或登录账号" clearable />
        <el-button native-type="submit" :disabled="busy">查找企业</el-button>
        <el-button type="primary" :disabled="busy" @click="opening = true">开通企业</el-button>
      </form>
      <el-table :data="tenants" row-key="e_id" empty-text="暂无匹配的企业">
        <el-table-column label="企业" prop="e_name" /><el-table-column label="企业编号" prop="e_id" />
        <el-table-column label="登录账号" prop="account" />
        <el-table-column label="合同截止"
          ><template #default="{ row }">{{ expires(row.service_end_time) }}</template></el-table-column
        >
        <el-table-column label="操作"
          ><template #default="{ row }"
            ><el-button :disabled="busy" @click="run(() => load(row))">管理服务</el-button></template
          ></el-table-column
        >
      </el-table>
      <el-pagination
        layout="prev, pager, next"
        :disabled="busy"
        :page-size="12"
        :total="total"
        :current-page="page"
        @current-change="(n: number) => run(() => list(n))"
      />
      <section v-if="selected">
        <h2>{{ selected.e_name }} · {{ loadedBranch || '云总店' }}</h2>
        <form @submit.prevent="run(() => load(selected!, branch))">
          <el-input
            v-model.trim="branch"
            placeholder="门店编号，留空查看总部"
            maxlength="32"
            clearable
          />
          <el-button native-type="submit" :disabled="busy">查询授权</el-button>
          <el-input-number v-model="months" :min="1" :max="36" :precision="0" />
          <el-button :disabled="busy || !months" @click="run(renew)">企业续期（月）</el-button>
        </form>
        <div v-if="!loadedBranch && plans.length">
          <el-button
            v-for="p in plans"
            :key="p"
            :disabled="busy"
            @click="run(() => adjust(true, undefined, p))"
            >开通套餐 {{ p }}</el-button
          >
          <p>按服务目录中的版本一次开通，保留其他手工授权。</p>
        </div>
        <el-table :data="items" row-key="id" empty-text="没有匹配服务，请核对门店编号">
          <el-table-column prop="title" label="服务" /><el-table-column prop="state" label="授权状态" />
          <el-table-column prop="expires" label="服务截止" />
          <el-table-column label="操作"
            ><template #default="{ row }">
              <el-button :disabled="busy" @click="run(() => adjust(row.state !== '生效中', row))">{{
                row.state === '生效中' ? '暂停' : '开通'
              }}</el-button>
            </template></el-table-column
          >
        </el-table>
      </section>
      <el-dialog v-model="opening" title="开通企业" width="420px" @closed="form.epa = ''">
        <el-form label-position="top" @submit.prevent="run(create)">
          <el-form-item label="企业编号"
            ><el-input v-model.trim="form.eid" maxlength="32"
          /></el-form-item>
          <el-form-item label="企业名称"
            ><el-input v-model.trim="form.ena" maxlength="50"
          /></el-form-item>
          <el-form-item label="登录账号"
            ><el-input v-model.trim="form.eac" maxlength="50"
          /></el-form-item>
          <el-form-item label="初始密码（至少 12 个字符）"
            ><el-input v-model="form.epa" type="password" autocomplete="new-password"
          /></el-form-item>
          <el-button
            type="primary"
            native-type="submit"
            :disabled="busy || !form.eid || !form.ena || !form.eac || form.epa.length < 12"
            >确认开通</el-button
          >
        </el-form>
      </el-dialog>
    </template>
  </main>
</template>
<style scoped>
.contracts {
  max-width: 1080px;
  margin: 32px auto;
  padding: 28px;
  background: white;
  border-radius: 16px;
  color: #174f45;
}
header,
form {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin: 20px 0;
}
header span {
  margin-right: auto;
}
h1 {
  font-size: 23px;
  margin: 0;
}
h2 {
  font-size: 19px;
}
section {
  margin-top: 30px;
  border-top: 1px solid #dfe8e8;
}
form > .el-input {
  max-width: 280px;
}
p,
span {
  color: #60716f;
  font-size: 14px;
}
.el-pagination {
  margin-top: 16px;
}
</style>
