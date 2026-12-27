<script setup lang="ts">
import { computed, ref } from 'vue'
import { Download, RefreshCw } from '@lucide/vue'
import type { MerchantApi, Order, Profile } from '@weact/api'
import OrderTable from '@weact/ui/OrderTable.vue'
import { allowedActions, downloadOrders, useOrderList } from '@weact/ui/OrderList'

const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const store = ref('')
const visible = () => props.profile.scope === 'admin'
const {
  rows,
  source,
  more,
  serverPage,
  readPage,
  search,
  busy,
  archived,
  error,
  term,
  filters,
  queryError,
  querying,
  period,
  status,
  readable,
  reload,
  update,
  reset,
  counts,
  filtered,
  changeStatus,
} = useOrderList(props, visible, (order) => !store.value || order.storeId === store.value)
const stores = computed(() => Array.from(new Map(rows.value.map((row) => [row.storeId, row.storeName]))))
function actions(row: Order) {
  return allowedActions(row, props.profile, [
    'accept',
    'ship',
    'pickup',
    'price',
    'logistics',
    'address',
    'remark',
    'cancel',
  ])
}
function clear() {
  store.value = ''
  reset()
}
</script>
<template>
  <el-result v-if="!readable || !visible()" icon="warning" title="暂无订单查看权限" />
  <template v-else>
    <div class="page-head">
      <div>
        <h1>全部订单</h1>
        <p>{{ profile.brand }} · 云总店及旗下分店的销售订单</p>
      </div>
      <div>
        <el-button :icon="RefreshCw" :loading="busy" @click="reload">刷新</el-button>
        <el-button
          type="primary"
          :icon="Download"
          :disabled="busy || !!error || !filtered.length"
          @click="downloadOrders('全部订单', filtered)"
          >{{ source.paged ? '导出本页' : '导出订单' }}</el-button
        >
      </div>
    </div>
    <OrderTable
      merchant
      :view-trade="profile.permissions.includes('office:payments')"
      :allow-hide="profile.permissions.includes('order:cancel')"
      v-model:archived="archived"
      v-model:term="term"
      v-model:filters="filters"
      v-model:period="period"
      :api="api"
      :source="source"
      :more="more"
      :server-page="serverPage"
      @page="readPage"
      @search="search"
      :rows="filtered"
      :actions="actions"
      :visible="visible"
      :tabs="['unpaid', 'paid', 'shipped', 'completed', 'refund_pending', 'refunded', 'cancelled']"
      :status="status"
      :counts="counts"
      :loading="busy"
      :querying="querying"
      :query-error="queryError"
      :error="error"
      :batch="!source.paged && profile.permissions.includes('order:write')"
      :filter-key="store"
      @reset="clear"
      @load="reload"
      @updated="update"
      @status="changeStatus"
    >
      <template #filters>
        <el-select v-model="store" clearable aria-label="所属门店" placeholder="全部门店">
          <el-option label="全部门店" value="" />
          <el-option v-for="[id, name] of stores" :key="id" :label="name" :value="id" />
        </el-select>
      </template>
      <template #ownership>
        <el-table-column label="门店 / 下单人" min-width="119">
          <template #default="{ row }"
            >{{ row.storeName }}<small>{{ row.customer }}</small
            ><small v-if="row.customerPhone">{{ row.customerPhone }}</small></template
          >
        </el-table-column>
      </template>
    </OrderTable>
  </template>
</template>
<style scoped>
small {
  display: block;
  color: #65768e;
  font-size: 12px;
  margin-top: 3px;
}
</style>
