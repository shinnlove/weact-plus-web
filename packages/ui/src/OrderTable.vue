<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronDown, Search } from '@lucide/vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { MerchantApi, Order, OrderStatus } from '@weact/api'
import {
  dateShortcuts,
  type ActionType,
  actionLabel,
  failureText,
  orderCurrency,
  orderTime,
  orderState,
  statusText,
  statusTone,
} from './OrderList'
import { acceptanceLabel, reviewLabel, type OrderFilters } from './orderFilters'
import type { OrderSource } from './officeOrders'
import OrderDetail from './OrderDetail.vue'
import OrderEditor from './OrderEditor.vue'

const props = defineProps<{
  api: MerchantApi
  source: OrderSource
  serverPage: number
  more: boolean
  merchant?: boolean
  allowHide?: boolean
  viewTrade?: boolean
  rows: Order[]
  actions: (row: Order) => ActionType[]
  visible: (row: Order) => boolean
  tabs: OrderStatus[]
  status: string
  counts: Record<string, number>
  loading: boolean
  querying: boolean
  queryError: string
  error: string
  batch: boolean
  filterKey: string
}>()
const emit = defineEmits<{
  search: []
  page: [page: number]
  reset: []
  load: []
  updated: [order: Order]
  status: [key: string]
}>()
const demo = !props.source.paged
const archived = defineModel<boolean>('archived', { default: false })
const operation = ref<'accept' | 'mark' | 'hide'>('accept')
const term = defineModel<string>('term', { required: true })
const filters = defineModel<OrderFilters>('filters', { required: true })
const period = defineModel<string[] | null>('period', { required: true })
const page = ref(1)
const pageSize = ref(8)
const detail = ref<Order>()
const pending = ref(false)
const selected = ref<Order[]>([])
const editing = ref<{ order: Order; action: ActionType }>()
const busy = computed(() => props.loading || pending.value)
const shown = computed(() =>
  props.source.paged
    ? props.rows
    : props.rows.slice((page.value - 1) * pageSize.value, page.value * pageSize.value),
)
const canAccept = (row: Order) => props.actions(row).includes('accept')
function selectable(row: Order) {
  if (archived.value) return true
  if (operation.value === 'mark') return props.actions(row).includes('ship')
  return operation.value === 'hide' || canAccept(row)
}
watch([operation, archived], () => {
  selected.value = []
  page.value = 1
})
async function changeList() {
  if (__WEACT_BACKEND__ === 'api' || busy.value || !selected.value.length) return
  const command = archived.value ? 'restore' : operation.value
  if (command === 'accept') return
  const rows = selected.value
    .filter((o) => props.visible(o) && selectable(o))
    .map(({ id, version }) => ({ id, version }))
  if (rows.length !== selected.value.length) return
  if (command === 'mark' && rows.length > 10) return ElMessage.warning('一次最多标注 10 笔发货订单')
  const scope = props.merchant ? 'admin' : 'subbranch'
  const tip =
    command === 'mark'
      ? '已核实这些快递订单发出？标注后可通过修改物流补录快递单号。'
      : command === 'hide'
        ? '请确认已与顾客协商。此操作只从当前后台列表隐藏订单，不取消交易、不退款，也不影响库存。'
        : '恢复显示所选订单？'
  pending.value = true
  try {
    try {
      await ElMessageBox.confirm(tip, '已选择 ' + rows.length + ' 笔订单', {
        confirmButtonText: '确认操作',
        cancelButtonText: '取消',
      })
    } catch {
      return
    }
    if (command === 'hide' && props.merchant)
      await props.api.postage.orders.negotiate(rows.map((row) => row.id).join(','))
    else {
      const { orderDesk } = await import('../../mocks/src/orderDesk')
      await orderDesk(
        localStorage,
        scope,
        sessionStorage.getItem('weact:' + scope + ':token') ?? '',
        command,
        rows,
      )
    }
    selected.value = []
    emit('load')
    ElMessage.success(
      command === 'mark' ? '已标注发货' : command === 'hide' ? '已从当前列表隐藏' : '已恢复显示',
    )
  } catch (e) {
    ElMessage.error(failureText(e))
    emit('load')
  } finally {
    pending.value = false
  }
}
const quantity = (row: Order) => row.items.reduce((n, item) => n + item.quantity, 0)

watch(
  [pageSize, term, period, filters, () => props.status, () => props.filterKey],
  () => {
    page.value = 1
  },
  { deep: true },
)
watch(
  () => props.rows,
  (rows) => {
    page.value = Math.max(1, Math.min(page.value, Math.ceil(rows.length / pageSize.value)))
  },
)

async function open(row: Order) {
  if (busy.value || !props.visible(row)) return
  pending.value = true
  try {
    const found = await props.source.detail(row)
    if (found.id !== row.id || !props.visible(found)) throw new Error('未找到权限范围内的订单')
    detail.value = found
    if (found.version !== row.version || props.source.paged) emit('updated', found)
  } catch (e) {
    ElMessage.error(failureText(e))
  } finally {
    pending.value = false
  }
}
function edit(row: Order, action: ActionType) {
  if (!busy.value && props.visible(row) && props.actions(row).includes(action))
    editing.value = { order: row, action }
}
function editDetail(action: ActionType) {
  if (detail.value) edit(detail.value, action)
}
function clearFilters() {
  page.value = 1
  emit('reset')
}
function refresh() {
  editing.value = undefined
  detail.value = undefined
  emit('load')
}
function saved(order: Order) {
  if (!props.visible(order) || editing.value?.order.id !== order.id) {
    refresh()
    return
  }
  editing.value = undefined
  if (detail.value) detail.value = order
  emit('updated', order)
  ElMessage.success(order.status === 'refund_pending' ? '订单已更新，等待退款审核' : '订单已更新')
}
async function acceptSelected() {
  const orders = selected.value.filter((row) => props.visible(row) && canAccept(row))
  if (busy.value || !orders.length) return
  if (orders.length > 10) return ElMessage.warning('每次最多接收 10 笔订单')
  pending.value = true
  try {
    try {
      await ElMessageBox.confirm('确认接收所选的 ' + orders.length + ' 笔订单并开始备货？', '批量接单', {
        confirmButtonText: '确认接单',
        cancelButtonText: '取消',
      })
    } catch {
      return
    }
    const updated = await props.api.acceptOrders(orders.map(({ id, version }) => ({ id, version })))
    if (
      updated.length !== orders.length ||
      updated.some((o) => !props.visible(o) || !orders.some((row) => row.id === o.id))
    )
      throw new Error('请核对最新接单状态')
    updated.forEach((o) => emit('updated', o))
    ElMessage.success('已接收 ' + orders.length + ' 笔订单')
  } catch (e) {
    emit('load')
    ElMessage.error(failureText(e))
  } finally {
    pending.value = false
  }
}
</script>
<template>
  <div class="panel orders" v-loading="busy">
    <el-alert v-if="error" type="error" :title="error" show-icon :closable="false">
      <el-button size="small" @click="emit('load')">重新加载</el-button>
    </el-alert>
    <template v-else>
      <el-tabs :model-value="status" @update:model-value="emit('status', String($event))">
        <el-tab-pane v-for="key in ['all', ...tabs]" :key="key" :name="key">
          <template #label
            >{{ key === 'all' ? '全部' : statusText[key as OrderStatus] }}
            <span class="count">{{ counts[key] || 0 }}</span>
          </template>
        </el-tab-pane>
      </el-tabs>
      <div class="order-facets">
        <el-select v-model="filters.acceptance" aria-label="接单状态" placeholder="全部接单状态">
          <el-option label="全部接单状态" value="" />
          <el-option label="未接单" value="waiting" />
          <el-option label="已接单" value="accepted" />
        </el-select>
        <el-select v-model="filters.review" aria-label="评价状态" placeholder="全部评价状态">
          <el-option label="全部评价状态" value="" />
          <el-option label="待评价" value="pending" />
          <el-option label="已评价" value="reviewed" />
        </el-select>
        <el-input
          v-model="filters.customerPhone"
          type="tel"
          clearable
          aria-label="下单人电话"
          :placeholder="source.paged ? '下单人电话' : '电话'"
        >
          <template #prefix><span class="phone-label">下单人</span></template>
        </el-input>
        <el-input
          v-model="filters.receiverPhone"
          type="tel"
          clearable
          aria-label="收货人电话"
          :placeholder="source.paged ? '收件人电话' : '电话'"
        >
          <template #prefix><span class="phone-label">收货人</span></template>
        </el-input>
        <el-date-picker
          v-model="period"
          type="daterange"
          :shortcuts="dateShortcuts"
          value-format="YYYY-MM-DD"
          start-placeholder="下单起始日"
          end-placeholder="结束日"
          range-separator="至"
        />
      </div>
      <div class="filters">
        <el-input
          v-model="term"
          :prefix-icon="Search"
          clearable
          aria-label="搜索订单"
          :placeholder="source.paged ? '订单编号' : '订单号、姓名、电话、商品或快递单号'"
          @keyup.enter="source.paged && emit('search')"
        />
        <slot name="filters" />
        <el-button v-if="source.paged" type="primary" :disabled="busy" @click="emit('search')"
          >查询</el-button
        >
        <el-button @click="clearFilters">重置</el-button>
        <template v-if="batch && demo && allowHide">
          <el-checkbox v-model="archived">查看已隐藏</el-checkbox>
          <el-radio-group v-if="!archived" v-model="operation" aria-label="选择批量操作">
            <el-radio-button value="accept">接单</el-radio-button>
            <el-radio-button v-if="!merchant" value="mark">标注发货</el-radio-button>
            <el-radio-button value="hide">协商隐藏</el-radio-button>
          </el-radio-group>
        </template>
        <el-button
          v-if="batch && (archived || operation !== 'accept')"
          :disabled="busy || !selected.length"
          type="primary"
          plain
          @click="changeList"
          >{{ archived ? '恢复选中' : operation === 'mark' ? '批量标注发货' : '隐藏选中' }}</el-button
        >
        <el-button
          v-else-if="batch"
          :disabled="!selected.length"
          type="primary"
          plain
          @click="acceptSelected"
          >批量接单{{ selected.length ? ' (' + selected.length + ')' : '' }}</el-button
        >
      </div>
      <small v-if="source.paged" class="review-help"
        >按编号、完整电话、接单与评价状态查询全部订单。日期、门店、任务及状态标签筛选本页。</small
      >
      <small v-if="filters.review && status !== 'all' && status !== 'completed'" class="review-help">
        评价状态仅适用于已完成订单。
        <el-button link type="primary" @click="emit('status', 'completed')">查看已完成</el-button>
      </small>
      <el-alert v-if="queryError" type="error" :title="queryError" :closable="false">
        <el-button size="small" @click="emit('load')">重新查询</el-button>
      </el-alert>
      <el-table
        v-loading="querying"
        :key="operation + String(archived)"
        :data="shown"
        row-key="id"
        :empty-text="querying ? '正在查询订单' : queryError ? '查询未完成' : '没有符合条件的订单'"
        @selection-change="selected = $event"
      >
        <el-table-column v-if="batch" type="selection" width="38" :selectable="selectable" />
        <el-table-column label="订单编号 / 下单时间" min-width="151">
          <template #default="{ row }">
            <el-button link type="primary" @click="open(row)">{{ row.number }}</el-button>
            <small>{{ orderTime(row.createdAt) }}</small>
          </template>
        </el-table-column>
        <el-table-column v-if="!source.paged" label="商品 / 规格" min-width="164">
          <template #default="{ row }">
            <div v-if="row.items.length" class="item">
              <img :src="row.items[0].image" alt="" />
              <div>
                <b>{{ row.items[0].name }}</b>
                <small
                  >{{
                    row.items.length > 1
                      ? row.items.length + ' 个规格'
                      : row.items[0].color + ' / ' + row.items[0].size
                  }}
                  · {{ quantity(row) }} 件</small
                >
              </div>
            </div>
          </template>
        </el-table-column>
        <slot name="ownership" />
        <el-table-column v-if="!source.paged" label="收货人 / 电话" min-width="111">
          <template #default="{ row }"
            >{{ row.receiver }}<small>{{ row.phone }}</small></template
          >
        </el-table-column>
        <el-table-column v-if="source.paged" label="配送 / 运单号" min-width="134">
          <template #default="{ row }">
            {{ row.deliveryMethod === 'pickup' ? '到店自提' : '快递配送'
            }}<small>{{ row.logistics?.trackingNo || '—' }}</small>
          </template>
        </el-table-column>
        <el-table-column label="应付 / 实付" min-width="101">
          <template #default="{ row }"
            ><b>{{ orderCurrency(row.payable) }}</b
            ><small>{{ orderCurrency(row.paidAmount) }}</small></template
          >
        </el-table-column>
        <el-table-column label="订单状态" min-width="98">
          <template #default="{ row }">
            <el-tag size="small" :type="statusTone[row.status as OrderStatus]">{{
              orderState(row)
            }}</el-tag>
            <small>{{ acceptanceLabel(row) }}</small>
            <small v-if="row.status === 'completed'">{{ reviewLabel(row) }}</small>
            <small v-else-if="row.logistics">{{ row.logistics.carrier }}</small>
          </template>
        </el-table-column>
        <el-table-column label="操作" fixed="right" :width="viewTrade ? 219 : 171">
          <template #default="{ row }">
            <div class="controls">
              <el-button link type="primary" @click="open(row)">详情</el-button>
              <router-link v-if="row.hasAftercare" :to="{ path: '/refunds', query: { oid: row.id } }"
                >查看售后</router-link
              >
              <el-button
                v-if="viewTrade"
                link
                type="primary"
                @click="$router.push({ path: '/trade', query: { oid: row.id } })"
                >流水</el-button
              >
              <el-button
                v-if="actions(row).length"
                link
                type="primary"
                @click="edit(row, actions(row)[0])"
                >{{ actionLabel(actions(row)[0], row) }}</el-button
              >
              <el-dropdown
                v-if="actions(row).length > 1"
                trigger="click"
                @command="(type: ActionType) => edit(row, type)"
              >
                <el-button link type="primary">更多<ChevronDown :size="13" /></el-button>
                <template #dropdown
                  ><el-dropdown-menu>
                    <el-dropdown-item
                      v-for="action in actions(row).slice(1)"
                      :key="action"
                      :command="action"
                      :divided="action === 'cancel'"
                      ><span :class="{ danger: action === 'cancel' }">{{
                        actionLabel(action, row)
                      }}</span></el-dropdown-item
                    >
                  </el-dropdown-menu></template
                >
              </el-dropdown>
            </div>
          </template>
        </el-table-column>
      </el-table>
      <footer>
        <span>{{ source.paged ? '本页' : '共' }} {{ rows.length }} 笔订单</span>
        <div v-if="source.paged">
          <el-button :disabled="busy || serverPage <= 1" @click="emit('page', serverPage - 1)"
            >上一页</el-button
          >
          第 {{ serverPage }} 页
          <el-button :disabled="busy || !more" @click="emit('page', serverPage + 1)">下一页</el-button>
        </div>
        <el-pagination
          v-else
          v-model:current-page="page"
          v-model:page-size="pageSize"
          :total="rows.length"
          :page-sizes="[8, 16, 32]"
          layout="sizes, prev, pager, next"
          :pager-count="5"
        />
      </footer>
    </template>
  </div>
  <OrderDetail
    v-if="detail"
    :order="detail"
    :actions="actions(detail)"
    :editing="!!editing"
    @close="detail = undefined"
    @edit="editDetail"
  />
  <OrderEditor
    :merchant="merchant"
    :source="source"
    v-if="editing"
    :api="api"
    :order="editing.order"
    :action="editing.action"
    @close="editing = undefined"
    @refresh="refresh"
    @saved="saved"
  />
</template>
<style scoped>
.orders {
  padding: 0 20px;
  min-height: 170px;
}
.orders :deep(.el-tabs__header) {
  margin: 0;
}
.orders :deep(.el-tabs__item) {
  height: 51px;
  padding-inline: 16px;
}
.orders :deep(.el-tabs__nav-wrap::after) {
  height: 1px;
}
.orders :deep(.el-table__cell) {
  padding: 11px 0;
}
.orders :deep(.el-table .cell) {
  padding-inline: 8px;
}
.count {
  margin-left: 7px;
  font-size: 12px;
  opacity: 0.85;
}
.order-facets {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 15px 0 0;
}
.order-facets :deep(.el-select) {
  width: 146px;
}
.order-facets > .el-input {
  width: 207px;
}
.phone-label {
  color: #546680;
  font-size: 13px;
}
.filters,
.controls,
footer,
.item {
  display: flex;
  align-items: center;
  gap: 10px;
}
.filters,
footer {
  flex-wrap: wrap;
  padding: 17px 0;
}
.filters :deep(.el-checkbox) {
  margin-left: auto;
}
.filters > .el-input {
  width: 286px;
  max-width: 100%;
}
.filters :deep(.el-select) {
  width: 146px;
}
.order-facets :deep(.el-date-editor) {
  width: 253px;
  max-width: 100%;
  flex: none;
}
.review-help {
  margin: 0 0 12px;
}
.controls .el-button,
.filters .el-button {
  margin: 0;
}
.item img {
  width: 42px;
  height: 42px;
  object-fit: cover;
  border-radius: 7px;
  flex: none;
}
.item b {
  font-weight: 600;
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.item div {
  min-width: 0;
}
small {
  display: block;
  color: #65768e;
  font-size: 12px;
  margin-top: 3px;
  line-height: 1.4;
}
.danger {
  color: var(--el-color-danger);
}
footer {
  justify-content: space-between;
  overflow: auto;
  color: #687991;
  font-size: 13px;
}
@media (max-width: 660px) {
  .orders {
    padding: 0 10px;
  }
  .order-facets > * {
    flex: 1 1 134px;
    min-width: 0;
  }
  .filters > .el-input {
    width: 100%;
  }
}
</style>
