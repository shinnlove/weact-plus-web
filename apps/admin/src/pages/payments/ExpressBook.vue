<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { MerchantApi, Profile, Order } from '@weact/api'
import { useOffice } from '@weact/ui/useOffice'
import { failureText, orderCurrency as money } from '@weact/ui/OrderList'
const props = defineProps<{ api: MerchantApi; profile: Profile; kind: 'slip' | 'fee' }>()
type Entry = {
  id: string
  kind: 'slip' | 'fee'
  orderId: string
  number: string
  company: string
  time: string
  fee: number
  address: string
  remark: string
}
const { ready, data, save, busy, error, reload } = useOffice(
  props.api,
  props.profile,
  'express',
  () => ({ list: [] as Entry[] }),
)
const draft = ref<Entry>(),
  orders = ref<Order[]>([]),
  issue = ref(''),
  search = ref('')
const slip = computed(() => props.kind === 'slip')
const rows = computed(() =>
  data.value.list.filter(
    (row) =>
      row.kind === props.kind &&
      [row.company, row.number, row.remark, orderNumber(row.orderId)].some((t) =>
        t.includes(search.value.trim()),
      ),
  ),
)
const orderNumber = (id: string) => orders.value.find((o) => o.id === id)?.number ?? ''
function open(entry?: Entry) {
  issue.value = ''
  draft.value = entry
    ? { ...entry }
    : {
        id: '',
        kind: props.kind,
        orderId: '',
        number: '',
        company: '',
        time: '',
        fee: 0,
        address: '',
        remark: '',
      }
}
function assign(id: string) {
  if (!draft.value) return
  const order = orders.value.find((o) => o.id === id)
  if (!order) return
  draft.value.fee = order.freight
  draft.value.company = order.logistics?.carrier ?? ''
  draft.value.number = order.logistics?.trackingNo ?? ''
  draft.value.address = order.logistics?.senderAddress ?? ''
}
watch(
  () => props.kind,
  () => {
    draft.value = undefined
    search.value = ''
    issue.value = ''
  },
)
async function load() {
  try {
    orders.value = (await props.api.orders()).filter((o) => o.deliveryMethod === 'express')
  } catch (e) {
    issue.value = failureText(e)
  }
}
onMounted(load)
async function commit() {
  const row = draft.value
  if (!row || !ready.value || busy.value) return
  const entry = {
    ...row,
    company: row.company.trim(),
    number: row.number.trim(),
    address: row.address.trim(),
    remark: row.remark.trim(),
  }
  issue.value = ''
  if (entry.kind === 'slip' && !orders.value.some((o) => o.id === entry.orderId)) {
    issue.value = '请选择本企业的快递订单'
    return
  }
  if (
    await save((db) => {
      if (
        entry.kind === 'slip' &&
        (!entry.orderId || !entry.number || !entry.address || entry.remark.length > 150)
      )
        throw Error('请填写快递编号、邮寄地址，备注最多 150 字')
      if (!entry.company) throw Error(entry.kind === 'slip' ? '请填写快递公司' : '请填写快递类型')
      if (
        !Number.isFinite(entry.fee) ||
        entry.fee < 0 ||
        Math.round(entry.fee * 100) / 100 !== entry.fee
      )
        throw Error('请填写非负邮费，最多两位小数')
      if (!entry.id) db.list.unshift({ ...entry, id: crypto.randomUUID() })
      else {
        const pos = db.list.findIndex((e) => e.id === entry.id && e.kind === entry.kind)
        if (pos < 0) throw Error('记录已变更，请刷新')
        if (JSON.stringify(entry) === JSON.stringify(db.list[pos])) throw Error('资料未发生改变')
        db.list[pos] = entry
      }
    })
  ) {
    draft.value = undefined
    ElMessage.success('已保存演示记录')
  }
}
async function remove(row: Entry) {
  if (
    row.kind !== 'fee' ||
    !(await ElMessageBox.confirm(
      '确认删除快递类型「' + row.company + '」？已成交的订单不受影响。',
      '删除快递类型',
      { type: 'warning' },
    ).then(
      () => true,
      () => false,
    ))
  )
    return
  await save((db) => {
    db.list = db.list.filter((e) => e.id !== row.id || e.kind !== 'fee')
  })
}
async function refresh() {
  issue.value = ''
  draft.value = undefined
  await Promise.all([load(), reload()])
}
</script>
<template>
  <section class="panel">
    <div class="page-head">
      <div>
        <h1>{{ slip ? '快递登记' : '快递类型与邮费' }}</h1>
        <p>
          {{
            slip
              ? '登记订单对应的快递单据。不会发货或修改订单。'
              : '维护快递类型的参考邮费。商城结算仍采用邮费模板。'
          }}仅供离线演练。
        </p>
      </div>
      <div>
        <el-button :disabled="busy" @click="refresh">刷新</el-button
        ><el-button type="primary" :disabled="!ready || busy" @click="open()">{{
          slip ? '登记快递' : '增加快递类型'
        }}</el-button>
      </div>
    </div>
    <el-alert v-if="!draft && (issue || error)" :title="issue || error" type="error" :closable="false" />
    <el-input
      v-model="search"
      style="max-width: 300px; margin-bottom: 16px"
      clearable
      :placeholder="slip ? '订单号、快递编号或公司' : '快递类型或备注'"
    />
    <el-table :data="rows" v-loading="busy" empty-text="尚无匹配记录">
      <el-table-column v-if="slip" label="订单号" min-width="160"
        ><template #default="{ row }">{{ orderNumber(row.orderId) }}</template></el-table-column
      >
      <el-table-column v-if="slip" label="快递编号" prop="number" min-width="140" />
      <el-table-column :label="slip ? '快递公司' : '快递类型'" prop="company" min-width="120" />
      <el-table-column v-if="slip" label="投递时间" prop="time" min-width="168" />
      <el-table-column label="邮费"
        ><template #default="{ row }">{{ money(row.fee) }}</template></el-table-column
      >
      <el-table-column v-if="slip" label="邮寄地址" prop="address" min-width="135" />
      <el-table-column label="备注" prop="remark" min-width="110" />
      <el-table-column label="操作" fixed="right" width="112"
        ><template #default="{ row }"
          ><el-button link type="primary" @click="open(row)">编辑</el-button
          ><el-button v-if="!slip" link type="danger" @click="remove(row)">删除</el-button></template
        ></el-table-column
      >
    </el-table>
    <el-dialog
      v-if="draft"
      :model-value="true"
      :title="(draft.id ? '编辑' : '新增') + (slip ? '快递登记' : '快递类型')"
      width="min(520px,95vw)"
      :close-on-click-modal="false"
      @close="draft = undefined"
    >
      <el-form :disabled="busy" label-position="top">
        <el-form-item v-if="slip" label="关联订单" required
          ><el-select
            v-model="draft.orderId"
            filterable
            placeholder="输入订单编号"
            :disabled="!!draft.id"
            @change="assign"
            ><el-option
              v-for="o in orders"
              :key="o.id"
              :value="o.id"
              :label="o.number + ' · ' + o.storeName" /></el-select
        ></el-form-item>
        <el-form-item v-if="slip" label="快递编号" required
          ><el-input v-model="draft.number"
        /></el-form-item>
        <el-form-item :label="slip ? '快递公司' : '快递类型'" required
          ><el-input v-model="draft.company"
        /></el-form-item>
        <el-form-item v-if="slip" label="投递时间"
          ><el-date-picker v-model="draft.time" type="datetime" value-format="YYYY-MM-DD HH:mm:ss"
        /></el-form-item>
        <el-form-item label="邮费（元）" required
          ><el-input-number v-model="draft.fee" :min="0" :precision="2"
        /></el-form-item>
        <el-form-item v-if="slip" label="邮寄地址" required
          ><el-input v-model="draft.address"
        /></el-form-item>
        <el-form-item label="备注"
          ><el-input v-model="draft.remark" type="textarea" :maxlength="slip ? 150 : undefined"
        /></el-form-item>
      </el-form>
      <el-alert v-if="issue || error" :title="issue || error" type="error" :closable="false" />
      <template #footer
        ><el-button @click="draft = undefined">取消</el-button
        ><el-button type="primary" :loading="busy" @click="commit">保存记录</el-button></template
      >
    </el-dialog>
  </section>
</template>
<style scoped>
.panel {
  padding: 22px;
  border-radius: 12px;
  background: white;
}
</style>
