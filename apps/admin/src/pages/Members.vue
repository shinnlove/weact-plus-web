<script setup lang="ts">
import { computed, ref } from 'vue'
import { CreditCard, Download, Plus } from '@lucide/vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useRouter } from 'vue-router'
import type { BranchMember, Member, MemberProgram, MerchantApi, Profile, Store } from '@weact/api'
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
const edit = ref<{ member?: Member; program: MemberProgram; stores: Store[] }>()
const demo = __WEACT_BACKEND__ !== 'api'
const activeList = ref<BranchMember[]>()
const settings = ref<MemberProgram>()
const can = (permission: string) => profile.scope === 'admin' && profile.permissions.includes(permission)
const writable = computed(() => can('member:write'))
const points = computed(() => can('member:points'))

async function openEditor(id?: string) {
  if (busy.value || !writable.value) return
  busy.value = true
  try {
    const [found, program, branches] = await Promise.all([
      id ? api.member(id) : undefined,
      api.memberProgram(),
      api.stores(),
    ])
    if (id && (found?.id !== id || !found.enabled)) throw new Error('请刷新列表并选择已启用的会员')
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
  if (busy.value || !can('member:program')) return
  busy.value = true
  try {
    settings.value = await api.memberProgram()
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
async function toggle(row: Member) {
  if (busy.value || !writable.value) return
  busy.value = true
  const verb = row.enabled ? '停用' : '启用'
  try {
    try {
      await ElMessageBox.confirm(
        '确认' +
          verb +
          '会员「' +
          row.name +
          '」？' +
          (row.enabled ? '停用后将暂停会员权益，保留档案与历史流水。' : '启用后恢复会员权益。'),
        verb + '会员',
        { type: 'warning', confirmButtonText: '确认' + verb, cancelButtonText: '取消' },
      )
    } catch {
      return
    }
    await api.setMemberStatus(row.id, { version: row.version, enabled: !row.enabled })
    ElMessage.success('会员已' + verb)
    reload()
  } catch (err) {
    ElMessage.error(failureText(err))
    reload()
  } finally {
    busy.value = false
  }
}
function exportMembers(rows: BranchMember[]) {
  if (!writable.value || !rows.length) return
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
      m.points,
      m.enabled ? '已启用' : '已停用',
      orderTime(m.createdAt),
    ]),
  ])
}
</script>
<template>
  <el-result v-if="!can('member:read')" icon="warning" title="暂无会员查看权限" />
  <MemberTable v-else ref="table" :api="api" :profile="profile" :busy="busy">
    <template #tools="{ disabled, rows }">
      <el-button v-if="demo" :disabled="disabled" @click="activeList = rows">今日活跃会员</el-button>
      <el-button
        v-if="writable"
        :disabled="disabled || !rows.length"
        :icon="Download"
        @click="exportMembers(rows)"
        >导出会员</el-button
      >
      <el-button v-if="can('member:program')" :disabled="disabled" :icon="CreditCard" @click="configure"
        >会员卡设置</el-button
      >
      <el-button v-if="writable" :disabled="disabled" :icon="Plus" type="primary" @click="openEditor()"
        >新增会员</el-button
      >
    </template>
    <template v-if="writable || points" #actions="{ row }">
      <el-button v-if="writable && row.enabled" link type="primary" @click="openEditor(row.id)"
        >编辑</el-button
      >
      <el-button
        v-if="points"
        link
        type="primary"
        @click="router.push({ path: '/points', query: { member: row.id } })"
        >积分</el-button
      >
      <el-button v-if="writable" link :type="row.enabled ? 'danger' : 'primary'" @click="toggle(row)">{{
        row.enabled ? '停用' : '启用'
      }}</el-button>
    </template>
  </MemberTable>
  <ActiveMembers
    v-if="activeList && can('member:read')"
    :members="activeList"
    @close="activeList = undefined"
  />
  <MemberEditor
    v-if="edit"
    :api="api"
    v-bind="edit"
    @close="edit = undefined"
    @saved="reload(!edit?.member)"
    @refresh="reload()"
  />
  <ProgramEditor
    v-if="settings"
    :api="api"
    :program="settings"
    @close="settings = undefined"
    @saved="reload()"
    @refresh="reload()"
  />
</template>
