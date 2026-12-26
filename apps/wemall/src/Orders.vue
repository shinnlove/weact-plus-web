<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Check, ChevronRight, RefreshCw, Store, Truck, Package } from '@lucide/vue'
import { showConfirmDialog, showToast } from 'vant'
import type { MallOrder } from '@weact/api'
import { javaPage } from './live/context'
import { api, demo, orderPath, useShop } from './shop'
import { errorText, money, time } from './format'
import PageHeader from './PageHeader.vue'
import OrderLines from './OrderLines.vue'
import Notice from './Notice.vue'
import RefundPanel from './RefundPanel.vue'

const shop = useShop()
const route = useRoute()
const router = useRouter()
const id = typeof route.params.id === 'string' ? route.params.id : ''
const orders = ref<MallOrder[]>([])
const order = ref<MallOrder>()
const online = computed(() => !!order.value && ['online', 'cloud'].includes(order.value.storeId))
const seller = computed(() => (online.value ? '云总店' : '门店'))
const tabs = ref<HTMLElement>()
const loading = ref(false)
const saving = ref(false)
const failure = ref('')
const titles = {
  unpaid: '待付款',
  paid: '待发货',
  shipped: '待收货',
  completed: '已完成',
  awaiting_review: '待评价',
  reviewed: '已评价',
  refund_pending: '退款审核中',
  refunded: '已退款',
  cancelled: '已关闭',
}
const status = computed(() =>
  typeof route.query.status === 'string' && Object.hasOwn(titles, route.query.status)
    ? route.query.status
    : '',
)
// 通过“已评价订单”等链接进入时，保持选中的筛选项在手机可视范围内。
watch(
  [tabs, status],
  () => {
    tabs.value?.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  },
  { flush: 'post' },
)
const shown = computed(() =>
  orders.value.filter((o) => {
    if (status.value === 'reviewed') return o.reviewed
    if (status.value === 'awaiting_review') return o.status === 'completed' && !o.reviewed
    return !status.value || o.status === status.value
  }),
)
function title(o: MallOrder) {
  if (o.deliveryMethod === 'pickup') {
    if (o.status === 'paid') return '待自提'
    if (o.status === 'shipped') return '已交付 · 待确认'
  }
  return titles[o.status]
}
async function load() {
  if (loading.value) return
  loading.value = true
  failure.value = ''
  try {
    if (id) {
      const current = await api.order(id)
      if (!demo) {
        current.storeName = shop.stores.find((s) => s.id === current.storeId)?.name || current.storeName
        current.guideName = shop.guides.find((g) => g.id === current.guideId)?.name || current.guideName
        for (const item of current.items) item.image = shop.catalog.get(item.productId)?.image || ''
      }
      order.value = current
    } else {
      const list = await api.orders()
      if (!demo)
        for (const current of list)
          current.storeName =
            shop.stores.find((s) => s.id === current.storeId)?.name || current.storeName
      orders.value = list
    }
  } catch (e) {
    failure.value = errorText(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)
async function act(action: 'pay' | 'receive' | 'cancel') {
  const pay = action === 'pay'
  const cancel = action === 'cancel'
  const item = order.value
  if (!item || saving.value || loading.value || (pay && !demo)) return
  saving.value = true
  try {
    try {
      await showConfirmDialog(
        cancel
          ? {
              title: '取消订单',
              message:
                '确认关闭这笔待付款订单？将释放预留库存' +
                (item.coupon ? '和锁定的优惠券' : '') +
                '。此操作无法撤销。',
              confirmButtonText: '确认取消订单',
              cancelButtonText: '保留订单',
            }
          : pay
            ? {
                title: '模拟支付',
                message: '确认模拟支付 ' + money(item.payable) + '？演示环境不会实际扣款。',
                confirmButtonText: '确认支付',
              }
            : {
                title: '确认收货',
                message: '请确认已收到全部商品，签收后订单将完成。',
                confirmButtonText: '确认签收',
              },
      )
    } catch {
      return
    }
    if (cancel) {
      order.value = await api.cancelOrder(id, item.version)
      void shop.refresh().catch(() => showToast('库存暂未刷新'))
      showToast('订单已取消')
      return
    }
    order.value = pay ? await api.mockPay(id, item.version) : await api.receive(id, item.version)
    showToast(pay ? '模拟支付成功' : '已确认收货')
  } catch (e) {
    showToast(errorText(e))
    await load()
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <main class="screen narrow">
    <PageHeader
      :title="id ? '订单详情' : '我的订单'"
      :fallback="id ? '/orders' : '/me'"
      :can-go-back="!id"
    >
      <button class="icon" aria-label="刷新订单" :disabled="loading || saving" @click="load">
        <RefreshCw :size="18" />
      </button>
    </PageHeader>
    <Notice v-if="loading || failure" :busy="loading" title="订单加载失败" :hint="failure">
      <button class="button outline" @click="load">再试一次</button>
    </Notice>
    <template v-else-if="!id">
      <div class="strip" ref="tabs">
        <button :class="{ active: !status }" @click="router.replace('/orders')">全部</button>
        <button
          v-for="(value, key) in titles"
          :key="key"
          :class="{ active: status === key }"
          @click="router.replace({ query: { status: key } })"
        >
          {{ value }}
        </button>
      </div>
      <Notice v-if="!shown.length" title="暂无相关订单">
        <RouterLink class="button" to="/">去逛逛</RouterLink>
      </Notice>
      <RouterLink v-for="o in shown" :key="o.id" :to="orderPath(o.id)" class="panel card">
        <div class="split">
          <span class="row"><Store :size="17" />{{ o.storeName }}</span
          ><span class="accent">{{ title(o) }}</span>
        </div>
        <p class="muted">
          {{ o.number }}
          <span v-if="o.reviewed"> · 已评价</span>
          <span v-else-if="o.status === 'completed'"> · 待评价</span>
          <span v-if="o.refund?.status === 'rejected'"> · 退款申请未通过</span>
        </p>
        <OrderLines v-if="o.items.length" :items="o.items" />
        <div class="split card-bottom">
          <span class="muted">{{ time(o.createdAt) }}</span><b class="row"
            >{{ o.status === 'unpaid' ? '应付' : '实付' }}
            {{ money(o.status === 'unpaid' ? o.payable : o.paidAmount) }}<ChevronRight :size="15"
          /></b>
        </div>
      </RouterLink>
    </template>
    <template v-else-if="order">
      <section class="summary">
        <div class="row">
          <component :is="order.status === 'completed' ? Check : Package" :size="24" />
          <h2 class="display stretch">{{ title(order) }}</h2>
          <button
            v-if="order.status === 'unpaid'"
            class="button outline small"
            :disabled="saving"
            @click="act('cancel')"
          >
            取消订单
          </button>
        </div>
        <p v-if="order.status === 'paid'">
          {{ order.accepted ? seller + '已接单' : '等待' + seller + '接单' }} ·
          {{ order.deliveryMethod === 'pickup' ? '到店自提' : '快递配送' }}
        </p>
        <p v-if="order.status === 'unpaid'">
          {{
            demo
              ? '此订单可模拟支付，不会实际扣款。'
              : '进入收银台选择支付渠道。若已扣款，请先查询支付结果。'
          }}
        </p>
      </section>
      <RefundPanel
        :order="order"
        :busy="saving"
        @saving="saving = $event"
        @saved="order = $event"
        @refresh="load"
      />
      <section class="panel stack">
        <div class="row" v-if="order.logistics">
          <Truck :size="18" />{{ order.logistics.carrier }}　{{ order.logistics.trackingNo }}
        </div>
        <span v-if="order.logistics?.shippedAt" class="muted"
          >发货时间　{{ time(order.logistics.shippedAt) }}</span
        >
        <strong>{{ order.receiver }}　{{ order.phone }}</strong>
        <p class="muted">
          {{ order.deliveryMethod === 'pickup' ? '自提门店　' + order.storeName : order.address }}
        </p>
      </section>
      <section class="panel stack">
        <div class="split">
          <strong>{{ order.storeName }}</strong><span
            v-if="!online && order.guideId && order.guideId !== '-1' && order.guideName"
            class="muted"
            >导购　{{ order.guideName }}</span
          >
        </div>
        <OrderLines :items="order.items" />
        <div class="split muted">
          商品金额<span>{{ money(order.subtotal) }}</span>
        </div>
        <div class="split muted">
          运费<span>{{ money(order.freight) }}</span>
        </div>
        <div v-if="order.coupon" class="split accent">
          <span>优惠券 · {{ order.coupon.name }}</span
          ><span class="price">−{{ money(order.coupon.amount) }}</span>
        </div>
        <div v-if="order.adjustment" class="split muted">
          价格调整<span>{{ money(order.adjustment) }}</span>
        </div>
        <div class="split">
          应付<strong>{{ money(order.payable) }}</strong>
        </div>
        <div v-if="order.paidAmount" class="split accent">
          实付<strong>{{ money(order.paidAmount) }}</strong>
        </div>
        <div
          v-if="order.rewardPoints && ['unpaid', 'paid', 'shipped', 'completed'].includes(order.status)"
          class="split muted"
        >
          {{ order.status === 'completed' ? '已获得积分' : '预计获得积分'
          }}<span>+{{ order.rewardPoints }}</span>
        </div>
      </section>
      <section class="panel stack muted">
        <div class="split">
          订单编号<span>{{ order.number }}</span>
        </div>
        <div class="split">
          下单时间<span>{{ time(order.createdAt) }}</span>
        </div>
        <div class="split">
          配送方式<span>{{ order.deliveryMethod === 'pickup' ? '到店自提' : '快递配送' }}</span>
        </div>
        <div v-if="order.paymentMethod" class="split">
          支付方式<span>{{ order.paymentMethod }}</span>
        </div>
        <p v-if="order.buyerNote">买家留言　{{ order.buyerNote }}</p>
      </section>
      <footer class="fixed-bar row">
        <RouterLink to="/orders" class="button outline">我的订单</RouterLink>
        <button
          v-if="demo && order.status === 'unpaid'"
          :disabled="saving"
          class="button stretch"
          @click="act('pay')"
        >
          模拟支付
        </button>
        <a
          v-else-if="!demo && order.status === 'unpaid'"
          class="button stretch"
          :href="javaPage('Order/orderInfo', { oid: order.id, sid: online ? '' : order.storeId })"
          >进入收银台</a
        >
        <button
          v-else-if="order.status === 'shipped'"
          :disabled="saving"
          class="button stretch"
          @click="act('receive')"
        >
          确认收货
        </button>
        <RouterLink
          v-else-if="order.reviewed || order.status === 'completed'"
          :to="'/reviews/' + encodeURIComponent(order.id)"
          class="button stretch"
        >
          {{ order.reviewed ? '查看评价' : '去评价' }}
        </RouterLink>
        <RouterLink v-else to="/" class="button stretch">继续购物</RouterLink>
      </footer>
    </template>
  </main>
</template>
<style scoped>
.strip {
  border-bottom: 1px solid var(--rule);
  padding-block: 3px;
}
.card {
  display: block;
}
.card .muted {
  margin: 6px 0 15px;
}
.card-bottom {
  margin-top: 16px;
}
.card-bottom .muted {
  margin: 0;
}
.summary {
  background: var(--oat);
  padding: 23px var(--edge);
}
.summary p {
  color: var(--muted);
  margin-top: 8px;
  font-size: 13px;
}
.stack {
  overflow-wrap: anywhere;
}
</style>
