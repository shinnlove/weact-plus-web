<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { Profile } from '@weact/api'
import { officeRequest } from '@weact/ui/liveOffice'
import { branchChoices, useDirectoryTask, type DirectoryBranch } from './directoryLive'
import StorefrontCard from './StorefrontCard.vue'

interface Guide extends DirectoryBranch {
  guide_id: string
  guide_name: string
  nickname?: string
  guide_number: string
  account: string
  cellphone?: string
  guide_level?: number
  guide_type?: number
}
interface Sale {
  order_id: string
  visual_number: string
  order_time: number
  subbranch_id: string
  is_payed: number
  pay_indeed: number
}
const { profile } = defineProps<{ profile: Profile }>()
const { run, busy } = useDirectoryTask()
const root = '/Admin/GuideManageRequest/'
const rows = ref<Guide[]>([]),
  stores = ref<DirectoryBranch[]>([]),
  page = ref(1),
  total = ref(0)
const key = ref('guide_name'),
  term = ref(''),
  applied = ref('')
const card = ref<Guide>(),
  history = ref<{ name: string; orders: Sale[] }>()
const fresh = () => ({
  gid: '',
  gac: '',
  gsi: '',
  gna: '',
  gni: '',
  gnu: '',
  gph: '',
  gls: '1',
  gts: '0',
  password: '',
})
const draft = ref<ReturnType<typeof fresh>>()
async function reload(next = 1, search = false) {
  const q = search
    ? new URLSearchParams({ searchcondition: key.value, searchcontent: term.value.trim() }).toString()
    : applied.value
  const data = await officeRequest<{ total: number; rows: Guide[] }>(
    root + 'read?page=' + next + '&' + q,
  )
  rows.value = data.rows
  total.value = data.total
  page.value = next
  applied.value = q
}
onMounted(() =>
  run(async () => {
    await reload()
    stores.value = (await branchChoices()).filter(
      (s) => !['-1', 'online', 'cloud'].includes(s.subbranch_id),
    )
  }),
)
function edit(row?: Guide) {
  const f = fresh()
  if (row)
    Object.assign(f, {
      gid: row.guide_id,
      gsi: row.subbranch_id,
      gac: row.account,
      gna: row.guide_name,
      gni: row.nickname || '',
      gnu: row.guide_number || '',
      gph: row.cellphone || '',
      gls: String(row.guide_level ?? 1),
      gts: String(row.guide_type ?? 0),
    })
  draft.value = f
}
function save() {
  const f = draft.value
  if (!f) return
  void run(async () => {
    if (!f.gna.trim() || !f.gsi || !/^[A-Za-z0-9_@.+-]{1,32}$/.test(f.gac))
      throw Error('请核对实体门店、姓名和登录账号')
    if (
      (!f.gid || f.password) &&
      ([...f.password].length < 12 || new TextEncoder().encode(f.password).length > 72)
    )
      throw Error('请设置至少 12 个字符、最多 72 字节的独立口令')
    const body = new URLSearchParams(f)
    if (!f.gid) body.delete('gid')
    const r = await officeRequest<{ guide_id: string }>(
      root + (f.gid ? 'editGuideCfm' : 'addGuideCfm'),
      body,
    )
    if (!r.guide_id) throw Error('请刷新核对导购资料')
    draft.value = undefined
    ElMessage.success('导购资料已保存')
    await reload(f.gid ? page.value : 1)
  })
}
function showOrders(row: Guide) {
  void run(async () => {
    const { data } = await officeRequest<{ data: { detaillist: Sale[] } }>(
      root + 'getGuideOrder?' + new URLSearchParams({ gid: row.guide_id }),
    )
    history.value = { name: row.guide_name, orders: data.detaillist }
  })
}
async function remove(row: Guide) {
  if (
    !(await ElMessageBox.confirm(
      '有在管顾客时须先交接。离职后将停用账号和名片，历史订单保留。',
      row.guide_name + ' · 解除任职',
      { type: 'warning', confirmButtonText: '确认离职', cancelButtonText: '取消' },
    ).then(
      () => true,
      () => false,
    ))
  )
    return
  await run(async () => {
    const r = await officeRequest<{ count: number }>(
      root + 'del',
      new URLSearchParams({ rowgdata: row.guide_id }),
    )
    if (r.count !== 1) throw Error('导购状态已变化，请刷新')
    await reload(rows.value.length === 1 ? Math.max(1, page.value - 1) : page.value)
  })
}
</script>
<template>
  <section class="directory">
    <header>
      <div>
        <h2>导购管理</h2>
        <p>实体门店的导购档案、个人名片及成交订单。</p>
      </div>
      <el-button type="primary" :disabled="busy" @click="edit()">新增导购</el-button>
    </header>
    <form class="filters" @submit.prevent="run(() => reload(1, true))">
      <el-select v-model="key" aria-label="查询字段"
        ><el-option value="guide_name" label="导购姓名" /><el-option
          value="guide_number"
          label="工号" /><el-option value="account" label="登录账号" /><el-option
          value="cellphone"
          label="手机号" /><el-option value="subbranch_name" label="完整门店名称"
      /></el-select>
      <el-input v-model="term" placeholder="输入查询内容" clearable /><el-button
        native-type="submit"
        :loading="busy"
        >查询</el-button
      >
    </form>
    <el-table :data="rows" stripe>
      <el-table-column prop="guide_number" label="工号" min-width="94" />
      <el-table-column label="导购姓名" min-width="116"
        ><template #default="{ row }"
          >{{ row.guide_name }}<small>{{ row.nickname }}</small></template
        ></el-table-column
      >
      <el-table-column prop="subbranch_name" label="归属门店" min-width="135" />
      <el-table-column prop="account" label="登录账号" min-width="130" />
      <el-table-column prop="cellphone" label="手机号" min-width="120" />
      <el-table-column label="操作" width="254"
        ><template #default="{ row }">
          <el-button link type="primary" :disabled="busy" @click="edit(row)">编辑</el-button>
          <el-button link type="primary" :disabled="busy" @click="card = row">导购名片</el-button>
          <el-button link :disabled="busy" @click="showOrders(row)">最近订单</el-button>
          <el-button link type="danger" :disabled="busy" @click="remove(row)">离职</el-button>
        </template></el-table-column
      >
    </el-table>
    <el-pagination
      :current-page="page"
      :total="total"
      layout="total,prev,pager,next"
      :disabled="busy"
      @current-change="(n: number) => run(() => reload(n))"
    />
    <StorefrontCard
      v-if="card"
      :eid="profile.brand"
      :sid="card.subbranch_id"
      :gid="card.guide_id"
      :name="card.subbranch_name + ' · ' + card.guide_name"
      @close="card = undefined"
    />
    <el-dialog
      :model-value="!!draft"
      :title="draft?.gid ? '编辑导购' : '新增导购'"
      width="min(640px,92vw)"
      :close-on-click-modal="false"
      @close="draft = undefined"
    >
      <el-form v-if="draft" class="fields" label-position="top" :disabled="busy" @submit.prevent="save">
        <el-form-item label="导购姓名" required
          ><el-input v-model.trim="draft.gna" maxlength="50"
        /></el-form-item>
        <el-form-item label="所属门店" required
          ><el-select v-model="draft.gsi"
            ><el-option
              v-for="s in stores"
              :key="s.subbranch_id"
              :value="s.subbranch_id"
              :label="s.subbranch_name" /></el-select
        ></el-form-item>
        <el-form-item label="登录账号" required
          ><el-input v-model.trim="draft.gac" maxlength="32" autocomplete="off"
        /></el-form-item>
        <el-form-item :label="draft.gid ? '重设口令' : '初始口令'" :required="!draft.gid"
          ><el-input
            type="password"
            v-model="draft.password"
            autocomplete="new-password"
            :placeholder="draft.gid ? '已开通账号可留空' : '至少 12 个字符，最多 72 字节'"
        /></el-form-item>
        <el-form-item label="工号"><el-input v-model.trim="draft.gnu" maxlength="50" /></el-form-item>
        <el-form-item label="手机号"><el-input v-model.trim="draft.gph" maxlength="18" /></el-form-item>
        <el-form-item label="昵称"><el-input v-model="draft.gni" maxlength="50" /></el-form-item>
        <el-form-item label="导购等级"
          ><el-input v-model="draft.gls" maxlength="6" inputmode="numeric"
        /></el-form-item>
      </el-form>
      <template #footer
        ><el-button @click="draft = undefined">取消</el-button
        ><el-button type="primary" :loading="busy" @click="save">保存导购</el-button></template
      ></el-dialog
    >
    <el-dialog
      :title="history?.name + ' · 最近三笔订单'"
      :model-value="!!history"
      width="min(680px,94vw)"
      @close="history = undefined"
    >
      <el-table v-if="history" :data="history.orders">
        <el-table-column label="下单时间" min-width="152"
          ><template #default="{ row }">{{
            new Date(row.order_time * 1000).toLocaleString()
          }}</template></el-table-column
        >
        <el-table-column label="展示订单号" min-width="148"
          ><template #default="{ row }">{{
            row.visual_number || row.order_id
          }}</template></el-table-column
        >
        <el-table-column label="门店" min-width="116"
          ><template #default="{ row }">{{
            stores.find((s) => s.subbranch_id === row.subbranch_id)?.subbranch_name || row.subbranch_id
          }}</template></el-table-column
        >
        <el-table-column label="原实付" width="92"
          ><template #default="{ row }">{{
            row.is_payed ? '¥ ' + row.pay_indeed : '未付款'
          }}</template></el-table-column
        >
      </el-table>
    </el-dialog>
  </section>
</template>
<style scoped src="./directoryLive.css"></style>
