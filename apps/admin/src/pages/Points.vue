<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Download, RefreshCw, Search, SlidersHorizontal } from '@lucide/vue'
import { ElMessage } from 'element-plus'
import type { BranchMember, Member, MerchantApi, Order, PointsEntry, Profile } from '@weact/api'
import { downloadCsv } from '@weact/ui/csv'
import { failureText, orderTime } from '@weact/ui/OrderList'
import OrderDetail from '@weact/ui/OrderDetail.vue'

const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const route = useRoute()
const router = useRouter()
const allowed = computed(
  () =>
    profile.scope === 'admin' &&
    ['member:read', 'member:points'].every((p) => profile.permissions.includes(p)),
)
const viewOrders = computed(() => profile.permissions.includes('order:read'))
const members = ref<BranchMember[]>([])
const member = ref<Member>()
const entries = ref<PointsEntry[]>([])
const order = ref<Order>()
const loading = ref(false)
const error = ref('')
const type = ref('')
const term = ref('')
const period = ref<string[] | null>(null)
const page = ref(1)
const size = 10
const labels = {
  opening: '期初积分',
  adjust: '人工调整',
  earn: '订单返分',
  refund: '退款冲回',
  gift: '礼品兑换',
  redeem: '积分兑换',
  return: '兑换退回',
}
const editing = ref(false)
const saving = ref(false)
const amount = ref('')
const direction = ref(1)
const reason = ref('')
const formError = ref('')
const stale = ref(false)
const delta = computed(() =>
  /^\d{1,6}$/.test(amount.value) ? direction.value * Number(amount.value) : 0,
)
const filtered = computed(() => {
  const q = term.value.trim().toLowerCase()
  return entries.value.filter((e) => {
    if (type.value && e.type !== type.value) return false
    if (period.value?.length) {
      const day = orderTime(e.at).slice(0, 10)
      if (day < period.value[0] || day > period.value[1]) return false
    }
    return !q || [e.reason, e.orderNumber, e.operator, e.id].some((v) => v?.toLowerCase().includes(q))
  })
})
const shown = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
const net = computed(() => filtered.value.reduce((sum, e) => sum + e.delta, 0))
const changeText = (value: number) => (value > 0 ? '+' + value : String(value))
watch([term, type, period], () => {
  page.value = 1
})
function clear() {
  type.value = term.value = ''
  period.value = null
  page.value = 1
}
let revision = 0
async function load() {
  if (!allowed.value) return
  const id = ++revision
  const requested = route.query.member
  loading.value = true
  order.value = undefined
  editing.value = false
  error.value = ''
  try {
    const list = await api.members()
    if (id !== revision) return
    members.value = list
    const selected =
      typeof requested === 'string' && requested
        ? list.find((m) => m.id === requested)
        : (list.find((m) => m.id === member.value?.id) ?? list[0])
    if (!selected) {
      member.value = undefined
      entries.value = []
      if (requested) throw new Error('未找到指定会员，请重新选择')
      return
    }
    const [detail, records] = await Promise.all([api.member(selected.id), api.memberPoints(selected.id)])
    if (id !== revision) return
    if (detail.id !== selected.id) throw new Error('会员信息已更新，请刷新')
    member.value = detail
    entries.value = records
    page.value = 1
  } catch (e) {
    if (id !== revision) return
    member.value = undefined
    entries.value = []
    error.value = failureText(e)
  } finally {
    if (id === revision) loading.value = false
  }
}
watch(
  () => route.query.member,
  () => {
    clear()
    void load()
  },
  { immediate: true },
)
function choose(id: string) {
  if (id === route.query.member) void load()
  else void router.replace({ query: { member: id } })
}
function begin() {
  direction.value = 1
  amount.value = reason.value = formError.value = ''
  stale.value = false
  editing.value = true
}
async function save() {
  const current = member.value
  if (!current?.enabled || saving.value || stale.value || !editing.value) return
  if (!delta.value) formError.value = '积分数量须为 1 至 999999 的整数'
  else if (delta.value < 0 && current.points + delta.value < 0) formError.value = '可用积分不足'
  else if (!reason.value.trim()) formError.value = '请填写调整原因'
  else formError.value = ''
  if (formError.value) return
  saving.value = true
  try {
    const result = await api.adjustPoints(current.id, {
      version: current.version,
      delta: delta.value,
      reason: reason.value.trim(),
    })
    if (result.id !== current.id) throw new Error('请刷新核对最新余额')
    editing.value = false
    ElMessage.success('已调整积分，当前余额 ' + result.points + ' 分')
    clear()
    await load()
  } catch (e) {
    formError.value = failureText(e)
    stale.value = true
  } finally {
    saving.value = false
  }
}
async function openOrder(number: string) {
  if (!viewOrders.value || loading.value || !member.value) return
  const id = revision
  const memberId = member.value.id
  loading.value = true
  try {
    const found = (await api.orders()).find((o) => o.customerId === memberId && o.number === number)
    if (!found) throw new Error('未找到该会员的关联订单')
    const detail = await api.order(found.id)
    if (detail.customerId !== memberId || detail.number !== number)
      throw new Error('关联订单已变更，请刷新')
    if (id === revision) order.value = detail
  } catch (e) {
    ElMessage.error(failureText(e))
  } finally {
    if (id === revision) loading.value = false
  }
}
function exportRecords() {
  if (!member.value || !filtered.value.length) return
  downloadCsv('积分流水.csv', [
    ['会员卡号', '流水编号', '时间', '类型', '积分变动', '变动后余额', '关联订单', '原因', '操作人'],
    ...filtered.value.map((e) => [
      member.value!.cardNumber,
      e.id,
      orderTime(e.at),
      labels[e.type],
      e.delta,
      e.balance,
      e.orderNumber || '',
      e.reason,
      e.operator || '',
    ]),
  ])
}
</script>
<template>
  <el-result v-if="!allowed" icon="warning" title="暂无积分管理权限" />
  <section v-else>
    <header class="page-head">
      <div>
        <h1>积分管理</h1>
        <p>{{ profile.brand }} · 按会员查看品牌积分，签收返分，退款冲回</p>
      </div>
      <div>
        <el-button :icon="RefreshCw" :loading="loading" @click="load">刷新</el-button>
        <el-button
          :icon="Download"
          :disabled="loading || !!error || !filtered.length"
          @click="exportRecords"
          >导出流水</el-button
        >
      </div>
    </header>
    <div v-loading="loading">
      <section class="panel balance">
        <div class="select">
          <label>会员账户</label>
          <el-select
            filterable
            aria-label="选择会员账户"
            :disabled="loading"
            :model-value="member?.id"
            @change="choose"
            placeholder="搜索姓名、手机或卡号"
          >
            <el-option
              v-for="m in members"
              :key="m.id"
              :value="m.id"
              :label="m.name + ' · ' + m.phone + ' · ' + m.cardNumber"
            />
          </el-select>
        </div>
        <template v-if="member">
          <div>
            <label>归属门店</label><b>{{ member.storeName }}</b>
          </div>
          <div>
            <label>会员等级</label><b>{{ member.levelName }}</b>
          </div>
          <div>
            <label>当前余额</label><b class="points">{{ member.points }} 分</b>
          </div>
          <el-button v-if="member.enabled" type="primary" :icon="SlidersHorizontal" @click="begin"
            >调整积分</el-button
          >
          <el-tag v-else type="info">会员已停用</el-tag>
        </template>
      </section>
      <el-alert v-if="error" type="error" :title="error" show-icon :closable="false"
        ><el-button @click="load">重新加载</el-button></el-alert
      >
      <el-empty v-else-if="!loading && !member" description="暂无会员" />
      <section v-if="member && !error" class="panel ledger">
        <h2>积分流水</h2>
        <div class="filters">
          <el-input
            v-model="term"
            clearable
            :prefix-icon="Search"
            aria-label="搜索积分流水"
            placeholder="流水号、订单号、原因或操作人"
          />
          <el-select v-model="type" clearable aria-label="按变动类型筛选" placeholder="全部类型"
            ><el-option v-for="(text, key) of labels" :key="key" :label="text" :value="key"
          /></el-select>
          <el-date-picker
            v-model="period"
            type="daterange"
            value-format="YYYY-MM-DD"
            start-placeholder="变动起始日"
            end-placeholder="结束日"
            range-separator="至"
          />
          <el-button @click="clear">重置</el-button>
        </div>
        <el-table :data="shown" row-key="id" empty-text="没有符合条件的流水">
          <el-table-column label="时间 / 流水号" min-width="155">
            <template #default="{ row }"
              >{{ orderTime(row.at) }}<small :title="row.id">{{ row.id }}</small></template
            >
          </el-table-column>
          <el-table-column label="类型" min-width="104">
            <template #default="{ row }">{{ labels[row.type as PointsEntry['type']] }}</template>
          </el-table-column>
          <el-table-column label="积分变动" align="right" min-width="94"
            ><template #default="{ row }"
              ><b :class="row.delta > 0 ? 'positive' : 'negative'">{{
                changeText(row.delta)
              }}</b></template
            ></el-table-column
          >
          <el-table-column label="变动后余额" align="right" min-width="115" prop="balance" />
          <el-table-column label="关联订单" min-width="174"
            ><template #default="{ row }">
              <el-button
                v-if="
                  row.orderNumber &&
                  ['redeem', 'return'].includes(row.type) &&
                  profile.permissions.includes('redemption:read')
                "
                link
                type="primary"
                @click="router.push({ path: '/redemptions', query: { id: row.orderNumber } })"
                >{{ row.orderNumber }}</el-button
              >
              <el-button
                v-else-if="
                  row.orderNumber && row.type === 'gift' && profile.permissions.includes('gift:read')
                "
                link
                type="primary"
                @click="router.push({ path: '/gifts', query: { id: row.orderNumber } })"
                >{{ row.orderNumber }}</el-button
              >
              <el-button
                v-else-if="
                  row.orderNumber && viewOrders && !['redeem', 'return', 'gift'].includes(row.type)
                "
                link
                type="primary"
                @click="openOrder(row.orderNumber)"
                >{{ row.orderNumber }}</el-button
              >
              <span v-else>{{ row.orderNumber || '—' }}</span>
            </template></el-table-column
          >
          <el-table-column label="原因" prop="reason" min-width="135" show-overflow-tooltip />
          <el-table-column label="操作人" prop="operator" min-width="105" />
        </el-table>
        <footer>
          <span
            >共 {{ filtered.length }} 笔 · 筛选内净变动 <b>{{ changeText(net) }} 分</b></span
          >
          <el-pagination
            v-model:current-page="page"
            :page-size="size"
            :total="filtered.length"
            layout="prev, pager, next"
            :pager-count="5"
          />
        </footer>
      </section>
    </div>
    <OrderDetail v-if="order" :order="order" :actions="[]" :editing="false" @close="order = undefined" />
    <el-dialog
      v-if="editing && member"
      title="调整积分"
      :model-value="true"
      width="455px"
      :close-on-click-modal="false"
      :close-on-press-escape="!saving"
      :show-close="!saving"
      @close="editing = false"
    >
      <p class="preview">
        {{ member.name }} · {{ member.cardNumber }} <br />当前余额 {{ member.points }} 分
        <b v-if="delta">→ 调整后 {{ member.points + delta }} 分</b>
      </p>
      <el-form :disabled="saving || stale" label-position="top" @submit.prevent="save">
        <el-form-item label="调整方向"
          ><el-radio-group v-model="direction"
            ><el-radio-button :value="1">增加积分</el-radio-button
            ><el-radio-button :value="-1">扣减积分</el-radio-button></el-radio-group
          ></el-form-item
        >
        <el-form-item label="积分数量" required
          ><el-input v-model="amount" inputmode="numeric" maxlength="6" placeholder="请输入正整数"
        /></el-form-item>
        <el-form-item label="调整原因" required
          ><el-input
            v-model="reason"
            type="textarea"
            :rows="3"
            maxlength="200"
            show-word-limit
            placeholder="填写内部原因，顾客只看到变动类型与积分"
        /></el-form-item>
      </el-form>
      <el-alert v-if="formError" type="error" :title="formError" show-icon :closable="false" />
      <template #footer>
        <el-button :disabled="saving" @click="editing = false">取消</el-button>
        <el-button v-if="stale" type="primary" @click="load">刷新余额</el-button>
        <el-button v-else type="primary" :loading="saving" @click="save">确认调整</el-button>
      </template>
    </el-dialog>
  </section>
</template>
<style scoped>
.balance,
.filters,
footer {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.balance,
footer {
  justify-content: space-between;
}
.balance {
  padding: 22px;
  margin-bottom: 18px;
}
.balance label {
  display: block;
  margin-bottom: 9px;
  color: #66758b;
  font-size: 13px;
}
.balance .select {
  flex: 0 1 350px;
  min-width: 0;
}
.balance .points {
  font-size: 22px;
  font-weight: 600;
  color: var(--shade);
}
.preview {
  background: var(--soft);
  color: var(--shade);
  padding: 13px 15px;
  border-radius: 10px;
  margin-bottom: 18px;
  line-height: 1.8;
  overflow-wrap: anywhere;
}
.ledger {
  padding: 20px 20px 0;
}
h2 {
  font-size: 17px;
}
.filters,
footer {
  padding: 17px 0;
}
.filters > .el-input {
  width: 262px;
}
.filters > .el-select {
  width: 145px;
}
.filters :deep(.el-date-editor) {
  width: 252px;
  max-width: 100%;
  flex: none;
}
.ledger :deep(.el-table__cell) {
  padding: 12px 0;
}
small,
footer {
  color: #66758b;
  font-size: 13px;
}
small {
  display: block;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
  overflow: hidden;
}
.positive {
  color: #027960;
}
.negative {
  color: #b04d29;
}
</style>
