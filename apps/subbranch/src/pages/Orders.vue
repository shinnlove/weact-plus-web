<script setup lang="ts">
import { ref } from 'vue'
import { Download, RefreshCw } from '@lucide/vue'
import type { MerchantApi, Order, Profile } from '@weact/api'
import type { DeskOrder } from '@weact/ui/officeOrders'
import OrderTable from '@weact/ui/OrderTable.vue'
import { allowedActions, downloadOrders, useOrderList } from '@weact/ui/OrderList'

const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const fulfillment = ref('')
const visible = (order: Order) =>
  props.profile.scope === 'subbranch' && order.storeId === props.profile.storeId
const {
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
} = useOrderList(props, visible, (order: DeskOrder) => {
  if (!fulfillment.value) return true
  if (fulfillment.value === 'pickup') return order.deliveryMethod === 'pickup'
  return (
    !order.unverifiedStage &&
    order.status === 'paid' &&
    (fulfillment.value === 'waiting'
      ? order.accepted === false
      : order.accepted && order.deliveryMethod === 'express')
  )
})
function actions(row: Order) {
  return allowedActions(row, props.profile, [
    'accept',
    'ship',
    'logistics',
    'price',
    'remark',
    'address',
  ])
}
function clear() {
  fulfillment.value = ''
  reset()
}
</script>
<template>
  <el-result v-if="!readable || profile.scope !== 'subbranch'" icon="warning" title="暂无订单查看权限" />
  <template v-else>
    <div class="page-head">
      <div>
        <h1>本店订单</h1>
        <p>
          {{ profile.storeName }} · 接单备货与快递发货{{
            profile.permissions.includes('pickup') ? '、自提确认' : '，到店自提由云总店确认'
          }}
        </p>
      </div>
      <div>
        <el-button :icon="RefreshCw" :loading="busy" @click="reload">刷新</el-button>
        <el-button
          type="primary"
          :icon="Download"
          :disabled="busy || !!error || !filtered.length"
          @click="downloadOrders(profile.storeName + '订单', filtered)"
          >{{ source.paged ? '导出本页' : '导出订单' }}</el-button
        >
      </div>
    </div>
    <OrderTable
      allow-hide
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
      :tabs="['paid', 'shipped', 'unpaid', 'completed', 'refund_pending', 'refunded', 'cancelled']"
      :status="status"
      :counts="counts"
      :loading="busy"
      :querying="querying"
      :query-error="queryError"
      :error="error"
      :batch="!source.paged && profile.permissions.includes('order:write')"
      :filter-key="fulfillment"
      @reset="clear"
      @load="reload"
      @updated="update"
      @status="changeStatus"
    >
      <template #filters>
        <el-select v-model="fulfillment" clearable aria-label="备货与配送" placeholder="全部任务">
          <el-option label="全部任务" value="" />
          <el-option label="待接单" value="waiting" />
          <el-option label="已接单待寄出" value="packing" />
          <el-option label="到店自提" value="pickup" />
        </el-select>
      </template>
      <template #ownership>
        <el-table-column label="下单人 / 备注" min-width="108" show-overflow-tooltip>
          <template #default="{ row }"
            >{{ row.customer }}<small v-if="row.customerPhone">{{ row.customerPhone }}</small
            ><small>{{ row.remark || '无备注' }}</small></template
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
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
