<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { KeyRound, Search } from '@lucide/vue'
import type { MerchantApi, AuthorityRow, AuthorityQuery, ShopRecord } from '@weact/api'
import { failureText } from '@weact/ui/OrderList'
const { api } = defineProps<{ api: MerchantApi }>()
const demo = __WEACT_BACKEND__ !== 'api'
const rows = ref<AuthorityRow[]>([]),
  selected = ref<AuthorityRow[]>([]),
  page = ref(1),
  total = ref(0),
  busy = ref(false),
  error = ref('')
const field = ref<AuthorityQuery>('subbranch_name'),
  query = ref('')
const shops = ref<ShopRecord[]>([])
const form = ref<{ aid?: string; cus: string; aac: string; apa: string; iop: 0 | 1 }>()
async function work(task: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await task()
  } catch (e) {
    if (e !== 'cancel' && e !== 'close') error.value = failureText(e)
  } finally {
    busy.value = false
  }
}
async function load() {
  const result = await api.authority.page(page.value, field.value, query.value.trim())
  if (page.value > 1 && result.total <= (page.value - 1) * 10) {
    page.value--
    return load()
  }
  rows.value = result.rows
  total.value = result.total
  selected.value = []
}
function search() {
  page.value = 1
  work(load)
}
onMounted(search)
function edit(r?: AuthorityRow) {
  work(async () => {
    if (!r) {
      const all: ShopRecord[] = []
      let n = 1
      for (;;) {
        const result = await api.directory.read(n++, 'subbranch_name', '')
        all.push(...result.rows)
        if (!result.rows.length || all.length >= result.total) break
      }
      shops.value = all
    }
    form.value = {
      aid: r?.auth_id,
      cus: r?.subbranch_id ?? '',
      aac: r?.auth_account ?? '',
      apa: '',
      iop: r?.auth_open ?? 0,
    }
  })
}
function close() {
  form.value = undefined
  error.value = ''
}
function save() {
  work(async () => {
    const data = form.value!
    const length = new TextEncoder().encode(data.apa).length
    if (!data.cus || !data.aac.trim()) throw Error('请选择分店并填写授权账号')
    if ((!data.aid || length) && (length < 8 || length > 72)) throw Error('门店密码须为8到72个UTF-8字节')
    await api.authority.save({ ...data, aac: data.aac.trim() })
    form.value = undefined
    query.value = ''
    page.value = 1
    ElMessage.success('分店授权已保存')
    await load()
  })
}
const labels = { on: '开启授权', off: '关闭授权', delete: '删除授权' }
function change(type: keyof typeof labels) {
  work(async () => {
    const chosen = selected.value
    if (!chosen.length) throw Error('请选择分店授权')
    if (type !== 'delete' && chosen.length >= 10) throw Error('一次最多选择 9 条授权变更开关')
    if (type !== 'delete' && chosen.some((s) => s.auth_open === (type === 'on' ? 1 : 0)))
      throw Error('所选账号已包含目标状态，请重新选择')
    await ElMessageBox.confirm(
      chosen.map((r) => r.subbranch_name + ' · ' + r.auth_account).join('、') +
        '。' +
        (type === 'delete' ? '将撤销这些账号，保留分店档案。' : '变更后需重新登录分店后台。'),
      labels[type],
      { confirmButtonText: '确认变更', cancelButtonText: '取消', type: 'warning' },
    )
    await api.authority.change(
      chosen.map((s) => s.auth_id),
      type,
    )
    ElMessage.success('授权状态已更新')
    await load()
  })
}
</script>
<template>
  <div class="panel grants">
    <header>
      <div>
        <h2>分店授权</h2>
        <p>每家分店可设置一个授权账号。关闭账号不影响门店营业状态。</p>
      </div>
      <el-button type="primary" :disabled="busy" @click="edit()"
        ><KeyRound :size="16" />新增授权</el-button
      >
    </header>
    <div class="filters">
      <el-select aria-label="查询条件" v-model="field" style="width: 130px"
        ><el-option label="分店名称" value="subbranch_name" /><el-option
          label="授权账号"
          value="auth_account"
      /></el-select>
      <el-input
        placeholder="输入分店名称或账号"
        style="width: 212px"
        v-model="query"
        clearable
        @keyup.enter="search"
        @clear="search"
      />
      <el-button :disabled="busy" @click="search"><Search :size="15" />查询</el-button>
      <el-button
        v-for="(text, key) in labels"
        :key="key"
        :disabled="busy || !selected.length"
        :type="key === 'delete' ? 'danger' : 'default'"
        plain
        @click="change(key)"
        >{{ text }}</el-button
      >
    </div>
    <p role="alert" v-if="error && !form">{{ error }}</p>
    <el-table v-loading="busy" :data="rows" row-key="auth_id" @selection-change="selected = $event">
      <el-table-column type="selection" width="44" />
      <el-table-column prop="subbranch_name" label="分店名称" min-width="155" />
      <el-table-column prop="auth_account" label="授权账号" min-width="150" />
      <el-table-column prop="auth_time" label="授权时间" min-width="178" />
      <el-table-column label="权限开启状态" width="128"
        ><template #default="{ row }"
          ><el-tag :type="row.auth_open ? 'success' : 'info'">{{
            row.auth_open ? '已开启' : '已关闭'
          }}</el-tag></template
        ></el-table-column
      >
      <el-table-column label="操作" width="85"
        ><template #default="{ row }"
          ><el-button type="primary" link @click="edit(row)">编辑</el-button></template
        ></el-table-column
      >
    </el-table>
    <el-pagination
      layout="total,prev,pager,next"
      :total="total"
      :page-size="10"
      v-model:current-page="page"
      @current-change="work(load)"
    />
    <p v-if="demo">
      仅使用演示账号和虚构密码。新建门店可维护授权记录，未配置演示菜单与库存。套餐体验账号单独保留。
    </p>
    <el-dialog
      :model-value="!!form"
      :title="form?.aid ? '编辑授权' : '新增授权'"
      width="min(460px,94vw)"
      :close-on-click-modal="false"
      @close="close"
    >
      <el-form v-if="form" label-position="top" @submit.prevent="save">
        <el-form-item label="分店名称" required>
          <span v-if="form.aid">{{ rows.find((r) => r.auth_id === form?.aid)?.subbranch_name }}</span>
          <el-select v-else v-model="form.cus" filterable placeholder="选择已建档的分店"
            ><el-option
              v-for="s in shops"
              :key="s.subbranch_id"
              :value="s.subbranch_id"
              :label="s.subbranch_name"
          /></el-select>
        </el-form-item>
        <el-form-item label="授权账号" required
          ><el-input autocomplete="off" v-model="form.aac" maxlength="50"
        /></el-form-item>
        <el-form-item label="门店密码" :required="!form.aid"
          ><el-input
            autocomplete="new-password"
            v-model="form.apa"
            type="password"
            :placeholder="form.aid ? '留空保留当前密码' : '8 至 72 个 UTF-8 字节'"
        /></el-form-item>
        <el-form-item label="开启授权"
          ><el-switch v-model="form.iop" :active-value="1" :inactive-value="0"
        /></el-form-item>
        <p role="alert" v-if="error">{{ error }}</p>
      </el-form>
      <template #footer
        ><el-button @click="close">取消</el-button
        ><el-button :loading="busy" type="primary" @click="save">保存授权</el-button></template
      >
    </el-dialog>
  </div>
</template>
<style scoped>
.grants {
  padding: 24px;
  display: grid;
  gap: 20px;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
}
header,
.filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}
header {
  justify-content: space-between;
}
p {
  font-size: 13px;
  line-height: 1.7;
  color: #68778c;
  margin: 5px 0 0;
}
p[role='alert'] {
  color: #b33127;
}
h2 {
  font-size: 20px;
  margin: 0;
}
.filters .el-button {
  margin: 0;
}
svg {
  margin-right: 6px;
}
</style>
