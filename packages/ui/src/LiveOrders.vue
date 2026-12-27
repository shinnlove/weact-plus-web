<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { Profile } from '@weact/api'
import { officeRequest } from './liveOffice'

type Order = {
  id: string
  number: string
  store: string
  placedAt: number
  amount: number
  paid: number
  accepted: number
  pickup: number
  stage: number
  disputed: number
  refund: number
  reviewed: number
  tracking: string
}

const { profile } = defineProps<{ profile: Profile }>()
const admin = profile.scope === 'admin'
const prefix = admin ? '/Admin/OrderManageRequest/' : '/Subbranch/ProOrder/'
const root = admin ? '/Admin/Console/orders' : '/Subbranch/Console/orders'
const filters = reactive({ number: '', buyer: '', receiver: '', accepted: '', reviewed: '' })
const rows = ref<Order[]>([])
const busy = ref(false)
const failure = ref('')
const page = ref(1)
const hasNext = ref(false)
const query = ref('')
const can = (key: string) => profile.permissions.includes(key)
const operable = (r: Order) => r.paid === 1 && r.stage === 1 && r.disputed === 0
function label(r: Order) {
  if (r.disputed === 1) return r.refund === 2 ? '退款完成' : '售后处理中'
  if (r.stage === -1) return '已取消'
  if (r.paid !== 1) return '待付款'
  if (r.stage === 1) return r.accepted === 1 ? (r.pickup === 1 ? '待自提' : '待发货') : '待接单'
  if (r.stage === 2) return '待签收'
  if (r.stage === 3 || r.stage === 4) return r.reviewed === 1 ? '已评价' : '已签收'
  return '待核对'
}
async function load(target = 1, fresh = true) {
  if (busy.value) return
  failure.value = ''
  busy.value = true
  try {
    const qs = fresh
      ? new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== ''))
      : new URLSearchParams(query.value)
    query.value = qs.toString()
    qs.set('page', String(target))
    const data = await officeRequest<Order[]>(root + '?' + qs)
    if (!Array.isArray(data)) throw new Error('订单查询结果异常')
    rows.value = data.slice(0, 20)
    page.value = target
    hasNext.value = data.length > 20
  } catch (e) {
    rows.value = []
    hasNext.value = false
    failure.value = e instanceof Error ? e.message : '查询失败'
  } finally {
    busy.value = false
  }
}
function reset() {
  Object.assign(filters, { number: '', buyer: '', receiver: '', accepted: '', reviewed: '' })
  void load()
}
async function fulfil(r: Order, action: 'receiveOrder' | 'deliverConfirm' | 'markSend') {
  if (busy.value) return
  const form = new URLSearchParams({ oid: r.id })
  const desc =
    action === 'receiveOrder' ? '确认接单' : action === 'markSend' ? '确认已到店自提' : r.stage === 2 ? '补录运单' : '确认发货'
  try {
    if (action === 'deliverConfirm') {
      const result = await ElMessageBox.prompt('订单 ' + (r.number || r.id) + ' · 快递单号', desc, {
        inputPattern: /^\S{1,64}$/,
        inputErrorMessage: '请输入不超过 64 位的运单号',
      })
      form.set('trackingNumber', result.value.trim())
    } else
      await ElMessageBox.confirm('订单 ' + (r.number || r.id) + ' · ' + r.store, desc, {
        confirmButtonText: desc,
      })
  } catch {
    return
  }
  busy.value = true
  try {
    const saved = await officeRequest<{ data: string }>(prefix + action, form)
    if (saved.data !== r.id) throw new Error('订单回执不匹配，请先刷新核对')
    ElMessage.success(desc + '成功')
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : '请刷新订单核对状态')
  } finally {
    busy.value = false
    await load(page.value, false)
  }
}
onMounted(() => load())
</script>
<template>
  <section class="live-orders">
    <header>
      <h2>商品订单</h2>
      <span>{{ admin ? '全部门店及云总店' : profile.storeName }}</span>
    </header>
    <form @submit.prevent="load()">
      <el-input v-model.trim="filters.number" clearable placeholder="订单编号" maxlength="64" />
      <el-input v-model.trim="filters.buyer" clearable placeholder="下单人电话" maxlength="32" />
      <el-input v-model.trim="filters.receiver" clearable placeholder="收件人电话" maxlength="32" />
      <el-select v-model="filters.accepted" clearable placeholder="接单状态">
        <el-option label="待接单" value="0" /><el-option label="已接单" value="1" />
      </el-select>
      <el-select v-model="filters.reviewed" clearable placeholder="签收后评价">
        <el-option label="待评价" value="0" /><el-option label="已评价" value="1" />
      </el-select>
      <el-button type="primary" native-type="submit" :disabled="busy">查询</el-button>
      <el-button @click="reset" :disabled="busy">重置</el-button>
    </form>
    <p v-if="failure" role="alert">{{ failure }}</p>
    <el-table :data="rows" row-key="id" :empty-text="busy ? '正在读取订单…' : '没有符合条件的订单'">
      <el-table-column label="订单 / 下单时间" min-width="195">
        <template #default="{ row }"
          ><strong>{{ row.number || row.id }}</strong
          ><br />
          {{
            row.placedAt
              ? new Date(row.placedAt * 1000).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })
              : '—'
          }}</template
        >
      </el-table-column>
      <el-table-column label="所属店铺" prop="store" min-width="120" />
      <el-table-column label="实收" min-width="96"
        ><template #default="{ row }">{{
          row.paid === 1 && row.amount != null ? '¥' + Number(row.amount).toFixed(2) : '—'
        }}</template></el-table-column
      >
      <el-table-column label="进度" min-width="125"
        ><template #default="{ row }"
          >{{ label(row) }}<br />{{ row.pickup === 1 ? '到店自提' : '快递配送' }}</template
        ></el-table-column
      >
      <el-table-column label="物流单号" prop="tracking" min-width="125" />
      <el-table-column label="操作" min-width="132">
        <template #default="{ row }">
          <template v-if="operable(row)">
            <el-button
              v-if="row.accepted !== 1 && can('receive')"
              link
              type="primary"
              :disabled="busy"
              @click="fulfil(row, 'receiveOrder')"
              >接单</el-button
            >
            <el-button
              v-else-if="row.accepted === 1 && row.pickup === 1 && can('pickup')"
              link
              type="primary"
              :disabled="busy"
              @click="fulfil(row, 'markSend')"
              >确认自提</el-button
            >
            <el-button
              v-else-if="row.accepted === 1 && row.pickup !== 1 && can('deliver')"
              link
              type="primary"
              :disabled="busy"
              @click="fulfil(row, 'deliverConfirm')"
              >录入运单</el-button
            >
          </template>
          <el-button
            v-else-if="row.paid === 1 && row.stage === 2 && row.disputed === 0 && row.pickup !== 1 && !row.tracking && can('deliver')"
            link type="primary" :disabled="busy" @click="fulfil(row, 'deliverConfirm')"
          >补录运单</el-button>
          <router-link
            v-if="row.disputed && can('refunds')"
            :to="{ path: '/refunds', query: { oid: row.id } }"
            >查看售后</router-link
          >
        </template>
      </el-table-column>
    </el-table>
    <footer>
      <el-button :disabled="busy || page <= 1" @click="load(page - 1, false)">上一页</el-button> 第
      {{ page }} 页
      <el-button :disabled="busy || !hasNext" @click="load(page + 1, false)">下一页</el-button>
    </footer>
  </section>
</template>
<style scoped>
.live-orders {
  padding: 22px;
  background: white;
  border: 1px solid #e4eae9;
  border-radius: 12px;
}
header,
form,
footer {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
h2 {
  margin: 0;
  font-size: 21px;
}
header span {
  color: #526964;
}
form {
  margin: 20px 0;
}
form :is(.el-input, .el-select) {
  width: 155px;
  max-width: 100%;
}
footer {
  margin-top: 20px;
  justify-content: flex-end;
}
a {
  color: #087262;
}
p {
  color: #a53528;
}
</style>
