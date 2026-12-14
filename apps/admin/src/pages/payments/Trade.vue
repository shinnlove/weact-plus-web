<script setup lang="ts">
import { computed, ref, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { RefreshCw } from '@lucide/vue'
import type { MerchantApi, MerchantEvent, Order, Profile } from '@weact/api'
import { orderCurrency as money, orderState, orderTime, failureText } from '@weact/ui/OrderList'
import OrderDetail from '@weact/ui/OrderDetail.vue'
const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const orders = ref<Order[]>([]),
  events = ref<MerchantEvent[]>([]),
  total = ref(0),
  page = ref(1),
  size = ref(10),
  term = ref(String(useRoute().query.oid ?? '')),
  store = ref(''),
  selected = ref(''),
  busy = ref(false),
  loading = ref(false),
  error = ref(''),
  issue = ref(''),
  show = ref(false)
const stores = computed(() => Array.from(new Map(orders.value.map((o) => [o.storeId, o.storeName]))))
const filtered = computed(() =>
  orders.value.filter(
    (o) =>
      (!store.value || store.value === o.storeId) &&
      [o.number, o.id, o.phone, o.customerId, o.customer].some((t) =>
        t?.toLowerCase().includes(term.value.trim().toLowerCase()),
      ),
  ),
)
const current = computed(() => filtered.value.find((o) => o.id === selected.value))
let last = 0
async function history() {
  const epoch = ++last
  loading.value = true
  issue.value = ''
  events.value = []
  try {
    if (!current.value) {
      total.value = 0
      return
    }
    const result = await props.api.postage.orders.events(current.value.id, page.value, size.value)
    if (epoch !== last) return
    if (result.rows.some((event) => event.order_id !== current.value?.id))
      throw new Error('流水与订单不符，请刷新核对')
    events.value = result.rows
    total.value = result.total
  } catch (e) {
    if (epoch === last) {
      issue.value = failureText(e)
      total.value = 0
    }
  } finally {
    if (epoch === last) loading.value = false
  }
}
async function refresh() {
  if (busy.value || props.profile.scope !== 'admin' || !props.profile.permissions.includes('order:read'))
    return
  busy.value = true
  error.value = ''
  try {
    orders.value = await props.api.orders()
  } catch (e) {
    error.value = failureText(e)
    orders.value = []
  } finally {
    busy.value = false
  }
}
watch(filtered, (rows) => {
  selected.value = rows.find((o) => o.id === selected.value)?.id ?? rows[0]?.id ?? ''
})
watch([current, size], () => {
  page.value = 1
})
watch([current, size, page], history)
onMounted(refresh)
</script>
<template>
  <div class="page-head">
    <div>
      <h1>交易流水</h1>
      <p>查看云总店和各分店的订单状态变更，记录按时间倒序排列。</p>
    </div>
    <el-button :loading="busy" :icon="RefreshCw" @click="refresh">刷新</el-button>
  </div>
  <el-alert v-if="error" type="error" :title="error" :closable="false" />
  <div class="ledger">
    <section v-loading="busy">
      <el-select v-model="store" clearable placeholder="全部门店" aria-label="订单门店"
        ><el-option v-for="[id, name] of stores" :key="id" :value="id" :label="name"
      /></el-select>
      <el-input clearable v-model="term" placeholder="订单号、姓名、会员号或手机号" />
      <div class="scroll">
        <button
          v-for="o in filtered"
          :key="o.id"
          :class="{ current: o.id === selected }"
          @click="selected = o.id"
        >
          <strong>{{ o.number }}</strong><span>{{ orderState(o) }}</span>
          <small>{{ o.storeName }} · {{ o.customer }}</small
          ><small>{{ money(o.payable) }}</small>
        </button>
        <el-empty v-if="!filtered.length" description="未找到订单" :image-size="60" />
      </div>
    </section>
    <section v-if="current" v-loading="loading">
      <header>
        <div>
          <strong>{{ current.number }}</strong><small
            >{{ current.storeName }} · 下单于 {{ orderTime(current.createdAt) }}</small
          >
        </div>
        <el-button @click="show = true">订单详情</el-button>
      </header>
      <el-alert type="error" v-if="issue" :title="issue" :closable="false" />
      <el-table :data="events" empty-text="暂无记录">
        <el-table-column prop="add_time" label="操作时间" min-width="164" />
        <el-table-column label="流水类别" width="91"
          ><template #default="{ row }"
            ><el-tag :type="row.status_flag === 1 ? 'warning' : 'info'">{{
              row.status_flag === 1 ? '售后' : '交易'
            }}</el-tag></template
          ></el-table-column
        >
        <el-table-column prop="status_text" label="变更后状态" min-width="142" />
        <el-table-column prop="remark" label="流水备注" min-width="175" />
      </el-table>
      <el-pagination
        v-model:current-page="page"
        v-model:page-size="size"
        layout="total,sizes,prev,pager,next"
        :page-sizes="[5, 10, 15]"
        :total="total"
      />
    </section>
  </div>
  <OrderDetail
    v-if="current && show"
    :order="current"
    :actions="[]"
    :editing="false"
    @close="show = false"
  />
</template>
<style scoped>
.ledger {
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}
section {
  min-width: 0;
  background: white;
  padding: 18px;
  border-radius: 14px;
  border: 1px solid var(--el-border-color-lighter);
}
.el-input {
  margin: 12px 0;
}
.scroll {
  max-height: 55vh;
  overflow: auto;
}
.scroll button {
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 6px;
  width: 100%;
  text-align: left;
  padding: 14px 10px;
  border: none;
  border-radius: 8px;
}
.scroll button:hover,
.scroll button.current {
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}
small {
  display: block;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  line-height: 1.9;
  margin-bottom: 14px;
}
.el-pagination {
  margin-top: 18px;
  flex-wrap: wrap;
  row-gap: 8px;
  justify-content: flex-end;
}
@media (max-width: 1060px) {
  .ledger {
    grid-template-columns: minmax(0, 1fr);
  }
  .scroll {
    max-height: 220px;
  }
}
</style>
