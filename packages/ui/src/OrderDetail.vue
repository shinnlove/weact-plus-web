<script setup lang="ts">
import { computed } from 'vue'
import { acceptanceLabel, reviewLabel } from './orderFilters'
import type { DeskOrder } from './officeOrders'
import {
  type ActionType,
  actionLabel,
  orderCurrency as money,
  orderTime,
  orderState,
  statusTone,
} from './OrderList'
const props = defineProps<{ order: DeskOrder; actions: ActionType[]; editing: boolean }>()
defineEmits<{ close: []; edit: [action: ActionType] }>()
const physical = computed(() => !['online', 'cloud'].includes(props.order.storeId))
const guided = computed(() => physical.value && !!props.order.guideId && props.order.guideId !== '-1')
const demo = !props.order.summary
</script>
<template>
  <el-drawer
    title="订单详情"
    :model-value="true"
    size="min(690px, 100vw)"
    :close-on-press-escape="!editing"
    :close-on-click-modal="!editing"
    @close="$emit('close')"
  >
    <section class="summary">
      <div>
        <strong>{{ order.number }}</strong>
        <p>{{ order.storeName }}　·　{{ orderTime(order.createdAt) }}</p>
      </div>
      <el-tag :type="statusTone[order.status]">{{ orderState(order) }}</el-tag>
    </section>
    <template v-if="order.refund">
      <h3>退款记录</h3>
      <dl class="mall">
        <dt>发起申请</dt>
        <dd>
          {{ order.summary ? '' : order.refund.source === 'customer' ? '顾客' : '商家' }}　{{
            orderTime(order.refund.appliedAt)
          }}
          <small>申请时订单{{ orderState({ ...order, status: order.refund.previousStatus }) }}</small>
        </dd>
        <dt>申请原因</dt>
        <dd>{{ order.refund.reason }}</dd>
        <dt>处理结果</dt>
        <dd v-if="order.refund.status === 'pending'">
          待审核
          <small v-if="order.refund.claimableAt">
            若商家未处理，顾客可于 {{ orderTime(order.refund.claimableAt) }} 起申领退款。
          </small>
        </dd>
        <dd v-else>
          <template v-if="order.difference"
            >已退差价 · {{ order.refund.rejectionReason }}
            {{ money(order.refund.amount ?? NaN) }}</template
          >
          <template v-else-if="order.refund.status === 'rejected'"
            >已驳回 · {{ order.refund.rejectionReason }}</template
          >
          <template v-else>
            {{ order.refund.resolution === 'timeout' ? '顾客超时申领' : '商家同意' }}
            · {{ demo ? '模拟退款' : '退款' }} {{ money(order.refund.amount ?? order.paidAmount) }}
            <small v-if="order.refund.restocked != null">{{
              order.refund.restocked ? '库存已回补' : '未回补库存，请核对退回商品'
            }}</small>
          </template>
          <small v-if="order.refund.resolvedAt">{{ orderTime(order.refund.resolvedAt) }}</small>
        </dd>
      </dl>
    </template>
    <h3 v-if="order.items.length">商品明细</h3>
    <div v-for="item in order.items" :key="item.skuId" class="line">
      <img v-if="item.image" :src="item.image" alt="" />
      <div class="name">
        <b>{{ item.name }}</b><small>{{ item.code }}　·　{{ item.color }} / {{ item.size }}</small>
        <small v-if="item.rewardPoints != null || (guided && item.commission != null)">
          <template v-if="guided && item.commission != null"
            >预计提成 {{ money(item.commission) }}　·　</template
          >购买返 {{ item.rewardPoints ?? 0 }} 分
        </small>
      </div>
      <span>{{ money(item.unitPrice) }} × {{ item.quantity }}</span>
      <b>{{ money((Math.round(item.unitPrice * 100) * item.quantity) / 100) }}</b>
    </div>
    <div class="totals">
      <span v-if="Number.isFinite(order.subtotal)">商品额 {{ money(order.subtotal) }}</span>
      <span v-if="Number.isFinite(order.freight)">运费 {{ money(order.freight) }}</span>
      <span v-if="order.coupon">优惠券 · {{ order.coupon.name }} −{{ money(order.coupon.amount) }}</span>
      <span v-if="Number.isFinite(order.adjustment)">调价 {{ money(order.adjustment) }}</span>
      <b>应付 {{ money(order.payable) }}</b>
    </div>
    <div class="payment">
      实付 <b>{{ money(order.paidAmount) }}</b>
      <span v-if="order.paymentMethod"> · {{ order.paymentMethod }}</span>
    </div>
    <template v-if="order.customerId">
      <h3>{{ physical ? 'WeMall 门店订单' : 'WeMall 线上云总店订单' }}</h3>
      <dl class="mall">
        <dt v-if="physical">接待导购</dt>
        <dd v-if="physical">{{ guided ? order.guideName : '未选择' }}</dd>
        <dt>下单快照</dt>
        <dd>
          <template v-if="guided">提成 {{ money(order.commission ?? 0) }}　·　</template>返
          {{ order.rewardPoints ?? 0 }} 分
          <small>按下单时的商品规则计算，改价后保留原记录。签收后返分，整单退款后按原流水冲回。</small>
        </dd>
        <dt>买家留言</dt>
        <dd>{{ order.buyerNote || '无' }}</dd>
      </dl>
    </template>
    <h3>收件与配送</h3>
    <dl>
      <dt>下单人</dt>
      <dd>
        {{ order.customer }}　{{ order.customerPhone || '电话未记录' }}　·　{{ acceptanceLabel(order) }}
      </dd>
      <template v-if="order.status === 'completed'">
        <dt>评价状态</dt>
        <dd>{{ reviewLabel(order) }}</dd>
      </template>
      <dt>收货人</dt>
      <dd>{{ order.receiver || order.phone ? order.receiver : '—' }}　{{ order.phone }}</dd>
      <template v-if="order.deliveryMethod === 'pickup'">
        <dt>到店自提</dt>
        <dd>{{ order.storeName }}</dd>
      </template>
      <template v-else>
        <dt>收货地址</dt>
        <dd>{{ order.address || '—' }}</dd>
        <dt>物流信息</dt>
        <dd v-if="order.logistics">
          {{ order.logistics.carrier }}　{{ order.logistics.trackingNo }}
          <small v-if="order.logistics.carrierCode">快递代码　{{ order.logistics.carrierCode }}</small>
          <small v-if="order.logistics.senderAddress"
            >发货地址　{{ order.logistics.senderAddress }}</small
          >
          <small v-if="order.logistics.shippingNote">快递备注　{{ order.logistics.shippingNote }}</small>
          <small>发货时间　{{ orderTime(order.logistics.shippedAt) }}</small>
        </dd>
        <dd v-else>暂无物流信息</dd>
      </template>
      <dt>商家备注</dt>
      <dd>{{ order.remark || '无' }}</dd>
      <template v-if="order.cancelReason"
        ><dt>操作原因</dt>
        <dd>{{ order.cancelReason }}</dd></template
      >
    </dl>
    <h3 v-if="order.history.length">订单记录</h3>
    <ol>
      <li v-for="(entry, index) in order.history" :key="index">
        {{ entry.message }}
        <small>{{ orderTime(entry.at) }}　{{ entry.operator }}</small>
      </li>
    </ol>
    <template #footer>
      <div class="actions">
        <el-button
          v-for="(action, index) in actions"
          :key="action"
          :type="action === 'cancel' ? 'danger' : index === 0 ? 'primary' : 'default'"
          :plain="action === 'cancel'"
          @click="$emit('edit', action)"
          >{{ actionLabel(action, order) }}</el-button
        >
        <slot name="review" />
        <el-button @click="$emit('close')">关闭</el-button>
      </div>
    </template>
  </el-drawer>
</template>
<style scoped>
.summary,
.line,
.totals,
.actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.summary {
  border-radius: 10px;
  background: var(--soft);
  padding: 17px;
  justify-content: space-between;
}
strong {
  font-size: 17px;
  color: var(--shade);
}
small,
.summary p {
  color: #657790;
  font-size: 13px;
  margin-top: 5px;
  display: block;
}
h3 {
  font-size: 15px;
  margin: 23px 0 14px;
}
.line {
  padding: 13px 0;
  border-bottom: 1px solid #e5eaf2;
}
.line img {
  width: 44px;
  height: 44px;
  object-fit: cover;
  border-radius: 7px;
}
.name {
  flex: 1;
  min-width: 145px;
}
.line > b {
  min-width: 87px;
  text-align: right;
}
.totals,
.payment {
  color: #586c86;
  font-size: 13px;
  margin-top: 12px;
  justify-content: end;
  text-align: right;
}
.payment b {
  font-size: 18px;
  color: var(--accent);
}
dl {
  display: grid;
  grid-template-columns: 80px 1fr;
  margin: 0;
  gap: 9px;
  font-size: 14px;
  line-height: 1.6;
}
.mall {
  background: var(--soft);
  padding: 14px 16px;
  border-radius: 10px;
}
dt {
  color: #657790;
}
dd,
li {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
ol {
  list-style: none;
  margin: 0 0 0 5px;
  padding: 0;
}
li {
  padding: 0 0 18px 20px;
  border-left: 1px solid #e0e6ef;
  position: relative;
  line-height: 1.5;
}
li:last-child {
  border-left-color: transparent;
}
li::before {
  content: '';
  position: absolute;
  left: -5px;
  top: 6px;
  width: 9px;
  height: 9px;
  background: var(--accent);
  box-shadow: 0 0 0 4px var(--soft);
  border-radius: 50%;
}
.actions {
  justify-content: end;
  gap: 8px;
}
.actions .el-button {
  margin: 0;
}
</style>
