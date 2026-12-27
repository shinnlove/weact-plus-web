<script setup lang="ts">
import { ref } from 'vue'
import { CreditCard, Download, Plus } from '@lucide/vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useRouter } from 'vue-router'
import type { MerchantApi, Profile, Store } from '@weact/api'
import {
  memberDirectory,
  type MemberRow,
  type MemberRecord,
  type Program,
  type Purchase,
} from '@weact/ui/memberDirectory'
import { failureText, orderTime } from '@weact/ui/OrderList'
import { downloadCsv } from '@weact/ui/csv'
import MemberTable from '@weact/ui/MemberTable.vue'
import MemberEditor from './MemberEditor.vue'
import ActiveMembers from './community/ActiveMembers.vue'
import ProgramEditor from './ProgramEditor.vue'

const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const router = useRouter()
const table = ref<InstanceType<typeof MemberTable>>()
const busy = ref(false)
const edit = ref<{ member?: MemberRecord; program: Program; stores: Store[] }>()
const directory = memberDirectory(api, profile)
const { accounts, write: writable, points } = directory
const activeList = ref<MemberRow[]>()
const settings = ref<Program>()
const history = ref<{ id: string; name: string; page: number; rows: Purchase[]; stores: Store[] }>()

async function purchases(row: Pick<MemberRow, 'name' | 'id'>, page = 1) {
  if (!accounts || busy.value) return
  busy.value = true
  try {
    const [rows, stores] = await Promise.all([
      accounts.purchases(row.id, page),
      directory.stores().catch(() => []),
    ])
    history.value = { id: row.id, name: row.name, page, rows, stores }
  } catch (e) {
    ElMessage.error(failureText(e))
  } finally {
    busy.value = false
  }
}
async function openEditor(id?: string) {
  if (busy.value || !writable) return
  busy.value = true
  try {
    const [found, program, branches] = await Promise.all([
      id ? directory.get(id) : undefined,
      directory.program(),
      directory.stores(),
    ])
    if (id && (found?.id !== id || (!accounts && !found.enabled)))
      throw new Error('请刷新列表并选择已启用的会员')
    edit.value = {
      member: found,
      program,
      stores: [{ id: 'cloud', name: '直属总店', region: '' }, ...branches],
    }
  } catch (err) {
    ElMessage.error(failureText(err))
  } finally {
    busy.value = false
  }
}
async function configure() {
  if (busy.value || !directory.configure) return
  busy.value = true
  try {
    settings.value = await directory.program()
  } catch (err) {
    ElMessage.error(failureText(err))
  } finally {
    busy.value = false
  }
}
function reload(reset = false) {
  settings.value = edit.value = undefined
  void table.value?.reload(reset)
}
async function toggle(row: MemberRow, remove = false) {
  if (busy.value || !writable) return
  const verb = remove
    ? '删除'
    : accounts
      ? row.enabled
        ? '暂停登录'
        : '恢复登录'
      : row.enabled
        ? '停用'
        : '启用'
  const hint = remove
    ? '档案将被隐藏，账号失效，历史订单及流水保留。此操作不可从页面撤回。'
    : accounts
      ? '只调整本品牌的登录资格，不修改历史订单及积分。'
      : row.enabled
        ? '停用后将暂停会员权益，保留档案与历史流水。'
        : '启用后恢复会员权益。'
  busy.value = true
  try {
    try {
      await ElMessageBox.confirm('会员「' + row.name + '」 · ' + hint, verb, {
        type: 'warning',
        confirmButtonText: accounts ? verb : '确认' + verb,
        cancelButtonText: '取消',
      })
    } catch {
      return
    }
    if (remove && accounts) await accounts.remove(row.id)
    else await directory.toggle(row)
    ElMessage.success('会员已' + verb)
    reload()
  } catch (e) {
    ElMessage.error(failureText(e))
    reload()
  } finally {
    busy.value = false
  }
}
function exportMembers(rows: MemberRow[]) {
  if (!writable || accounts || !rows.length) return
  downloadCsv('会员信息.csv', [
    [
      '会员编号',
      '姓名',
      '手机号',
      '会员卡号',
      '入会来源',
      '归属门店',
      '等级',
      '积分',
      '状态',
      '入会时间',
    ],
    ...rows.map((m) => [
      m.id,
      m.name,
      m.phone,
      m.cardNumber,
      m.source === 'online' ? '商城入会' : '线下登记',
      m.storeName,
      m.levelName,
      m.points ?? '',
      m.enabled ? '已启用' : '已停用',
      orderTime(m.createdAt),
    ]),
  ])
}
</script>
<template>
  <el-result v-if="!directory.read" icon="warning" title="暂无会员查看权限" />
  <MemberTable v-else ref="table" :api="api" :profile="profile" :busy="busy">
    <template #tools="{ disabled, rows }">
      <el-button :disabled="disabled" @click="activeList = rows">今日活跃会员</el-button>
      <el-button
        v-if="writable && !accounts"
        :disabled="disabled || !rows.length"
        :icon="Download"
        @click="exportMembers(rows)"
        >导出会员</el-button
      >
      <el-button v-if="directory.configure" :disabled="disabled" :icon="CreditCard" @click="configure">{{
        accounts ? '会员等级' : '会员卡设置'
      }}</el-button>
      <el-button v-if="writable" :disabled="disabled" :icon="Plus" type="primary" @click="openEditor()"
        >新增会员</el-button
      >
    </template>
    <template v-if="writable || points" #actions="{ row }">
      <el-button
        v-if="writable && (accounts || row.enabled)"
        link
        type="primary"
        @click="openEditor(row.id)"
        >编辑</el-button
      >
      <el-button
        v-if="points"
        link
        type="primary"
        @click="router.push({ path: '/points', query: { member: row.id } })"
        >积分</el-button
      >
      <el-button v-if="accounts" link @click="purchases(row)">消费记录</el-button>
      <el-button v-if="writable" link :type="row.enabled ? 'danger' : 'primary'" @click="toggle(row)">{{
        accounts ? (row.enabled ? '暂停登录' : '恢复登录') : row.enabled ? '停用' : '启用'
      }}</el-button>
      <el-button v-if="accounts" link type="danger" @click="toggle(row, true)">删除</el-button>
    </template>
  </MemberTable>
  <ActiveMembers
    v-if="activeList && directory.read"
    :members="activeList"
    :load="accounts?.activity"
    @close="activeList = undefined"
  />
  <MemberEditor
    v-if="edit"
    :directory="directory"
    v-bind="edit"
    @close="edit = undefined"
    @saved="reload(!edit?.member)"
    @refresh="reload()"
  />
  <ProgramEditor
    v-if="settings"
    :api="api"
    :program="settings"
    :directory="directory"
    @changed="table?.reload()"
    @close="settings = undefined"
    @saved="reload()"
    @refresh="reload()"
  />
  <el-dialog
    :model-value="!!history"
    :show-close="!busy"
    :close-on-press-escape="!busy"
    :close-on-click-modal="!busy"
    :title="history?.name + ' · 消费记录'"
    width="min(850px,93vw)"
    @close="history = undefined"
  >
    <template v-if="history">
      <p>只列已付款的普通商城订单。原实付与已退金额分别显示，单位为元。</p>
      <el-table :data="history.rows">
        <el-table-column prop="orderedAt" label="下单时间" width="175" />
        <el-table-column label="订单号" min-width="150"
          ><template #default="{ row }">{{ row.number || row.orderId }}</template></el-table-column
        >
        <el-table-column label="成交门店" min-width="122"
          ><template #default="{ row }">{{
            row.branchId === '-1'
              ? '云总店'
              : history.stores.find((b) => b.id === row.branchId)?.name || row.branchId
          }}</template></el-table-column
        >
        <el-table-column prop="paid" label="原实付" width="85" />
        <el-table-column prop="refunded" label="已退" width="85" />
        <el-table-column label="状态"
          ><template #default="{ row }">{{
            row.afterSale === 2
              ? '已退款'
              : row.afterSale === 1
                ? '售后中'
                : ['待支付', '待发货', '待签收', '已签收', '已评价'][row.stage] || '已取消'
          }}</template></el-table-column
        >
      </el-table>
      <el-button :disabled="busy || history.page === 1" @click="purchases(history, history.page - 1)"
        >上一页</el-button
      >
      <el-button
        :disabled="busy || history.rows.length < 20"
        @click="purchases(history, history.page + 1)"
        >下一页</el-button
      ></template
    >
  </el-dialog>
</template>
