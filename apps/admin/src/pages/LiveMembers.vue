<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { officeRequest } from '@weact/ui/liveOffice'
import { branchChoices, useDirectoryTask, type DirectoryBranch } from './directoryLive'

interface Member {
  customer_id: string
  customer_name: string
  nick_name?: string
  account: string
  member_level: number
  level_name?: string
  original_membercard?: string
  contact_number?: string
  email?: string
  customer_address?: string
  birthday?: string | number
  sex?: string
  subbranch_name?: string
  subordinate_shop?: string
  login_suspended: boolean
}
interface Level {
  member_level_id: string
  level_name: string
  level: number
  description: string
  min_consumption: number
}
interface Purchase {
  orderId: string
  number: string
  branchId: string
  orderedAt: string
  paid: number
  refunded: number
  stage: number
  afterSale: number
}
const { busy, run } = useDirectoryTask()
const customers = '/Admin/CustomerRequest/'
const membership = '/Admin/MemberInfoRequest/'
const page = ref(1),
  total = ref(0),
  rows = ref<Member[]>([])
const levels = ref<Level[]>([]),
  branches = ref<DirectoryBranch[]>([])
const filters = reactive({
  customer_name: '',
  contact_number: '',
  original_membercard: '',
  subordinate_shop: '',
  channel: '',
})
const applied = ref('')
const history = ref<{ id: string; name: string; page: number; rows: Purchase[] }>()
const fresh = () => ({
  cnum: '',
  cnam: '',
  nick: '',
  cacc: '',
  cpas: '',
  cpho: '',
  clev: '0',
  shop: '-1',
  card: '',
  cadd: '',
  cbir: '',
  csex: '0',
  mail: '',
})
const draft = ref<ReturnType<typeof fresh>>()
const level = ref<Level>()
const showLevels = ref(false)
async function reload(next = 1, search = false) {
  const criteria = search ? new URLSearchParams(filters).toString() : applied.value
  const data = await officeRequest<{ total: number; rows: Member[] }>(
    customers + 'read?page=' + next + '&' + criteria,
  )
  applied.value = criteria
  rows.value = data.rows
  total.value = data.total
  page.value = next
}
async function readLevels() {
  const entries: Level[] = []
  for (let i = 1; ; i++) {
    const data = await officeRequest<{ total: number; rows: Level[] }>(
      membership + 'allMemberLevel?rows=100&page=' + i,
    )
    entries.push(...data.rows)
    if (!data.rows.length || entries.length >= data.total) break
  }
  levels.value = entries
}
onMounted(() =>
  run(async () => {
    await reload()
    await Promise.all([
      readLevels(),
      branchChoices().then((data) => {
        branches.value = data
      }),
    ])
  }),
)
function edit(row?: Member) {
  const f = fresh()
  if (row) {
    const birthday = row.birthday
    Object.assign(f, {
      cnum: row.customer_id,
      cnam: row.customer_name,
      nick: row.nick_name || '',
      cacc: row.account,
      cpho: row.contact_number || '',
      clev: String(row.member_level),
      shop: row.subordinate_shop || '-1',
      card: row.original_membercard || '',
      cadd: row.customer_address || '',
      cbir: birthday
        ? new Date(birthday).toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' })
        : '',
      csex: row.sex === '男' ? '1' : row.sex === '女' ? '2' : '0',
      mail: row.email || '',
    })
  }
  draft.value = f
}
function save() {
  const f = draft.value
  if (!f) return
  void run(async () => {
    const body = new URLSearchParams(f)
    if (!f.cnam.trim()) throw Error('请填写会员姓名')
    if (f.cnum) {
      body.delete('cpas')
      body.delete('cacc')
    } else {
      if (
        !/^[A-Za-z0-9_@.+-]{1,50}$/.test(f.cacc) ||
        f.cpas.length < 8 ||
        new TextEncoder().encode(f.cpas).length > 72
      )
        throw Error('请核对登录账号并设置至少 8 个字符、最多 72 字节的独立口令')
      body.delete('cnum')
    }
    const data = await officeRequest<{ status: number }>(
      customers + (f.cnum ? 'editCustomerConfirm' : 'addCustomerConfirm'),
      body,
    )
    if (data.status !== 1) throw Error('会员未保存，请刷新核对')
    draft.value = undefined
    ElMessage.success('会员档案已保存')
    await reload(f.cnum ? page.value : 1)
  })
}
async function change(row: Member, remove = false) {
  const action = remove ? '删除' : row.login_suspended ? '恢复登录' : '暂停登录'
  const hint = remove
    ? '档案将被隐藏，账号失效，历史订单及流水保留。此操作不可从页面撤回。'
    : '只调整本品牌的登录资格，不修改历史订单及积分。'
  if (
    !(await ElMessageBox.confirm(row.customer_name + ' · ' + hint, action, {
      confirmButtonText: action,
      cancelButtonText: '取消',
      type: 'warning',
    }).then(
      () => true,
      () => false,
    ))
  )
    return
  await run(async () => {
    if (remove) {
      const reply = await officeRequest<{ success: boolean }>(
        customers + 'del',
        new URLSearchParams({ customer_id: row.customer_id }),
      )
      if (!reply.success) throw Error('档案不存在或已经删除')
    } else {
      const reply = await officeRequest<{ data: number }>(
        customers + 'changeLogin',
        new URLSearchParams({ customerId: row.customer_id, suspended: String(!row.login_suspended) }),
      )
      if (reply.data !== 1) throw Error('请重新读取会员状态')
    }
    await reload(remove && rows.value.length === 1 ? Math.max(1, page.value - 1) : page.value)
  })
}
function purchases(id: string, name: string, number = 1) {
  void run(async () => {
    const data = await officeRequest<Purchase[]>(
      customers + 'purchases?' + new URLSearchParams({ customerId: id, page: String(number) }),
    )
    history.value = { id, name, page: number, rows: data }
  })
}
function saveLevel(deleteId = '') {
  void run(async () => {
    if (deleteId) {
      if (
        !(await ElMessageBox.confirm('仅允许删除未被使用的等级。', '删除等级', {
          confirmButtonText: '删除',
        }).then(
          () => true,
          () => false,
        ))
      )
        return
      const r = await officeRequest<{ status: number }>(
        membership + 'delLevelConfirm',
        new URLSearchParams({ mp: deleteId }),
      )
      if (r.status !== 1) throw Error('等级未删除')
    } else {
      const d = level.value
      if (!d?.level_name.trim()) throw Error('请填写等级名称')
      const body = new URLSearchParams({
        lv: String(d.level),
        ln: d.level_name,
        bd: d.description || '',
        mc: String(d.min_consumption || 0),
        ef: d.member_level_id ? '1' : '0',
        mp: d.member_level_id,
      })
      const r = await officeRequest<{ status: number }>(membership + 'setLevelConfirm', body)
      if (r.status !== 1) throw Error('等级未保存')
    }
    level.value = undefined
    await readLevels()
    await reload(page.value)
  })
}
</script>
<template>
  <section class="directory">
    <header>
      <div>
        <h2>会员档案</h2>
        <p>维护品牌会员、登录资格与归属门店。消费历史沿用下单时的门店。</p>
      </div>
      <el-button :disabled="busy" @click="showLevels = true">会员等级</el-button>
      <el-button type="primary" :disabled="busy" @click="edit()">新增会员</el-button>
    </header>
    <form class="filters" @submit.prevent="run(() => reload(1, true))">
      <el-input v-model="filters.customer_name" placeholder="会员姓名" clearable />
      <el-input v-model="filters.contact_number" placeholder="手机号" clearable />
      <el-input v-model="filters.original_membercard" placeholder="会员卡号" clearable />
      <el-select v-model="filters.subordinate_shop" placeholder="归属门店" clearable value-on-clear=""
        ><el-option label="直属总店" value="-1" /><el-option
          v-for="b in branches"
          :key="b.subbranch_id"
          :label="b.subbranch_name"
          :value="b.subbranch_id"
      /></el-select>
      <el-select v-model="filters.channel" aria-label="来源"
        ><el-option label="全部来源" value="" /><el-option label="微信会员" value="online" /><el-option
          label="实体卡会员"
          value="offline"
      /></el-select>
      <el-button native-type="submit" :loading="busy">查询</el-button>
    </form>
    <el-table :data="rows" stripe>
      <el-table-column label="姓名 / 登录账号" min-width="135"
        ><template #default="{ row }"
          >{{ row.customer_name
          }}<small>{{ row.account === '-1' ? '渠道账号' : row.account }}</small></template
        ></el-table-column
      >
      <el-table-column prop="contact_number" label="联系电话" min-width="124" />
      <el-table-column prop="original_membercard" label="会员卡号" min-width="119" />
      <el-table-column label="等级" width="105"
        ><template #default="{ row }">{{
          row.level_name || row.member_level + ' 级'
        }}</template></el-table-column
      >
      <el-table-column label="归属门店" min-width="120"
        ><template #default="{ row }">{{
          row.subbranch_name ||
          (row.subordinate_shop && row.subordinate_shop !== '-1' ? row.subordinate_shop : '直属总店')
        }}</template></el-table-column
      >
      <el-table-column label="会员登录" width="95"
        ><template #default="{ row }"
          ><el-tag :type="row.login_suspended ? 'warning' : 'success'">{{
            row.login_suspended ? '已暂停' : '正常'
          }}</el-tag></template
        ></el-table-column
      >
      <el-table-column label="操作" width="278"
        ><template #default="{ row }">
          <el-button link type="primary" :disabled="busy" @click="edit(row)">编辑</el-button>
          <el-button link :disabled="busy" @click="purchases(row.customer_id, row.customer_name)"
            >消费记录</el-button
          >
          <el-button link :disabled="busy" @click="change(row)">{{
            row.login_suspended ? '恢复登录' : '暂停登录'
          }}</el-button>
          <el-button link type="danger" :disabled="busy" @click="change(row, true)">删除</el-button>
        </template></el-table-column
      >
    </el-table>
    <el-pagination
      :current-page="page"
      :total="total"
      :disabled="busy"
      layout="total,prev,pager,next"
      @current-change="(n: number) => run(() => reload(n))"
    />
    <el-dialog
      :model-value="!!draft"
      :title="draft?.cnum ? '编辑会员' : '新增会员'"
      width="min(640px,92vw)"
      :close-on-click-modal="false"
      @close="draft = undefined"
    >
      <el-form v-if="draft" label-position="top" class="fields" :disabled="busy" @submit.prevent="save">
        <el-form-item label="会员姓名" required
          ><el-input v-model="draft.cnam" maxlength="50"
        /></el-form-item>
        <el-form-item label="昵称"><el-input v-model="draft.nick" maxlength="50" /></el-form-item>
        <el-form-item label="登录账号" required
          ><el-input
            v-model.trim="draft.cacc"
            :disabled="!!draft.cnum"
            maxlength="50"
            autocomplete="off"
        /></el-form-item>
        <el-form-item v-if="!draft.cnum" label="初始口令" required
          ><el-input
            v-model="draft.cpas"
            type="password"
            autocomplete="new-password"
            placeholder="至少 8 个字符，最多 72 字节"
        /></el-form-item>
        <el-form-item label="联系电话"
          ><el-input v-model.trim="draft.cpho" maxlength="20"
        /></el-form-item>
        <el-form-item label="会员卡号"
          ><el-input v-model.trim="draft.card" maxlength="32"
        /></el-form-item>
        <el-form-item label="会员等级"
          ><el-select v-model="draft.clev"
            ><el-option v-if="!levels.some((l) => l.level === 0)" label="普通会员" value="0" /><el-option
              v-for="l in levels"
              :key="l.level"
              :value="String(l.level)"
              :label="l.level_name" /></el-select
        ></el-form-item>
        <el-form-item label="归属门店"
          ><el-select v-model="draft.shop"
            ><el-option value="-1" label="直属总店" /><el-option
              v-for="b in branches"
              :key="b.subbranch_id"
              :label="b.subbranch_name"
              :value="b.subbranch_id" /></el-select
        ></el-form-item>
        <el-form-item label="性别"
          ><el-select v-model="draft.csex"
            ><el-option value="0" label="未填写" /><el-option value="1" label="男" /><el-option
              value="2"
              label="女" /></el-select
        ></el-form-item>
        <el-form-item label="生日"><el-input v-model="draft.cbir" type="date" /></el-form-item>
        <el-form-item label="电子邮件"
          ><el-input v-model.trim="draft.mail" maxlength="100" type="email"
        /></el-form-item>
        <el-form-item label="地址"><el-input v-model="draft.cadd" maxlength="200" /></el-form-item>
      </el-form>
      <template #footer
        ><el-button @click="draft = undefined">取消</el-button
        ><el-button type="primary" :loading="busy" @click="save">保存会员</el-button></template
      >
    </el-dialog>
    <el-dialog
      :model-value="!!history"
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
                : branches.find((b) => b.subbranch_id === row.branchId)?.subbranch_name || row.branchId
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
        <el-button
          :disabled="busy || history.page === 1"
          @click="purchases(history.id, history.name, history.page - 1)"
          >上一页</el-button
        >
        <el-button
          :disabled="busy || history.rows.length < 20"
          @click="purchases(history.id, history.name, history.page + 1)"
          >下一页</el-button
        ></template
      >
    </el-dialog>
    <el-dialog v-model="showLevels" title="会员等级" width="min(680px,92vw)" @close="level = undefined">
      <el-table :data="levels">
        <el-table-column prop="level" label="级别" width="65" /><el-table-column
          prop="level_name"
          label="名称"
        /><el-table-column label="消费门槛" prop="min_consumption" /><el-table-column
          prop="description"
          label="权益"
          show-overflow-tooltip
        />
        <el-table-column label="操作" width="128"
          ><template #default="{ row }"
            ><el-button link @click="level = { ...row }">编辑</el-button
            ><el-button link type="danger" :disabled="busy" @click="saveLevel(row.member_level_id)"
              >删除</el-button
            ></template
          ></el-table-column
        >
      </el-table>
      <el-button
        v-if="!level"
        @click="
          level = { member_level_id: '', level: 0, level_name: '', description: '', min_consumption: 0 }
        "
        >新增等级</el-button
      >
      <el-form v-else class="fields" label-position="top" :disabled="busy">
        <el-form-item label="级别"
          ><el-input-number v-model="level.level" :min="0" :precision="0"
        /></el-form-item>
        <el-form-item label="等级名称"
          ><el-input v-model="level.level_name" maxlength="50"
        /></el-form-item>
        <el-form-item label="消费门槛"
          ><el-input-number v-model="level.min_consumption" :min="0" :precision="0"
        /></el-form-item>
        <el-form-item label="权益说明"
          ><el-input v-model="level.description" maxlength="5000"
        /></el-form-item>
        <el-button type="primary" @click="saveLevel()">保存等级</el-button>
      </el-form>
    </el-dialog>
  </section>
</template>
<style scoped src="./directoryLive.css"></style>
