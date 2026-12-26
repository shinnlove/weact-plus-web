<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute } from 'vue-router'
import { Check, ChevronRight, MapPin, Package, RefreshCw, RotateCcw, Store, Truck, X } from '@lucide/vue'
import { Popup as VanPopup, showConfirmDialog, showToast } from 'vant'
import type { Redemption, RedemptionStatus } from '@weact/api'
import { api, demo, useShop } from './shop'
import { errorText, time } from './format'
import RedemptionItem from './RedemptionItem.vue'
import Notice from './Notice.vue'
import PageHeader from './PageHeader.vue'

const route = useRoute()
const shop = useShop()
const id = computed(() => (typeof route.query.id === 'string' ? route.query.id : ''))
const orders = ref<Redemption[]>([])
const current = computed(() => orders.value.find((item) => item.id === id.value))
const filters: Record<RedemptionStatus, string> = {
  pending: '待履约',
  delivered: '待收货',
  completed: '已完成',
  cancelled: '已取消',
}
const filter = ref<RedemptionStatus | ''>('')
const shown = computed(() =>
  orders.value.filter((item) => !filter.value || item.status === filter.value),
)
const loading = ref(false)
const saving = ref(false)
const failure = ref('')
const cancelling = ref(false)
const reason = ref('')
const error = ref('')
function title(item: Redemption) {
  if (item.status === 'pending')
    return item.deliveryMethod === 'pickup' ? (item.storeId === 'cloud' ? '待备货' : '待自提') : '待发货'
  if (item.status === 'delivered' && item.deliveryMethod === 'pickup')
    return item.storeId === 'cloud' ? '可到店自提' : '已交付 · 待确认'
  return filters[item.status]
}
async function load() {
  if (loading.value) return
  loading.value = true
  failure.value = ''
  try {
    orders.value = await api.redemptions()
  } catch (e) {
    failure.value = errorText(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)
onBeforeRouteUpdate(() => !saving.value)
onBeforeRouteLeave(() => !saving.value)
watch(id, () => {
  cancelling.value = false
  error.value = ''
  if (id.value) {
    window.scrollTo(0, 0)
    void load()
  }
})
function refresh() {
  error.value = ''
  void load()
}
function beginCancel() {
  error.value = reason.value = ''
  cancelling.value = true
}
async function act(action: 'cancel' | 'receive') {
  const order = current.value
  if (saving.value || loading.value || !order) return
  const cancel = action === 'cancel'
  if (cancel && !reason.value.trim()) {
    error.value = '请填写取消原因'
    return
  }
  saving.value = true
  error.value = ''
  try {
    if (!cancel) {
      try {
        await showConfirmDialog({
          title: '确认收货',
          message: '请确认已收到「' + order.productName + '」，签收后兑换单将完成。',
          confirmButtonText: '确认签收',
        })
      } catch {
        return
      }
    }
    if (cancel && !demo) {
      if ((await api.score.cancel(order.id, reason.value.trim())) !== true)
        throw new Error('取消结果待确认，请刷新兑换记录')
      cancelling.value = false
      await load()
      if (failure.value || current.value?.status !== 'cancelled')
        throw new Error('取消结果待确认，请刷新兑换记录')
      showToast('已取消并退回 ' + order.points + ' 积分')
      return
    }
    if (!cancel && order.storeId === 'cloud') {
      if ((await api.score.sign(order.id)) !== true) throw new Error('签收结果待确认，请刷新兑换记录')
      await load()
      if (failure.value || current.value?.status !== 'completed')
        throw new Error('签收结果待确认，请刷新兑换记录')
      showToast('已确认收货')
      return
    }
    const saved = await api.actOnRedemption(
      order.id,
      cancel
        ? { type: 'cancel', version: order.version, reason: reason.value.trim() }
        : { type: 'receive', version: order.version },
    )
    orders.value = orders.value.map((item) => (item.id === saved.id ? saved : item))
    cancelling.value = false
    showToast(cancel ? '已取消并退回 ' + order.points + ' 积分' : '已确认收货')
    if (cancel && order.storeId === shop.storeId)
      void shop.refresh().catch(() => showToast('库存暂未刷新'))
  } catch (e) {
    error.value = errorText(e)
    if ((e as { status?: number })?.status !== 400) {
      cancelling.value = false
      await load()
    }
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <main class="screen narrow">
    <PageHeader
      :title="id ? '兑换单详情' : '积分兑换单'"
      :can-go-back="!id"
      :fallback="id ? '/redemptions' : '/me'"
    >
      <button class="icon" aria-label="刷新兑换单" :disabled="saving || loading" @click="refresh">
        <RefreshCw :size="18" />
      </button>
    </PageHeader>
    <Notice v-if="loading || failure" :busy="loading" title="兑换单加载失败" :hint="failure">
      <button class="button outline" @click="load">重新加载</button>
    </Notice>
    <template v-else-if="!id">
      <div class="strip">
        <button :class="{ active: !filter }" :aria-pressed="!filter" @click="filter = ''">全部</button>
        <button
          v-for="(text, key) in filters"
          :key="key"
          :class="{ active: filter === key }"
          :aria-pressed="filter === key"
          @click="filter = key"
        >
          {{ text }}
        </button>
      </div>
      <div class="split summary">
        <span class="muted">积分商城 · {{ shown.length }} 笔</span>
        <RouterLink class="link" to="/points?tab=offers">积分换购<ChevronRight :size="14" /></RouterLink>
      </div>
      <Notice v-if="!shown.length" title="暂无相关兑换单">
        <RouterLink class="button" to="/points?tab=offers">去看看换购商品</RouterLink>
      </Notice>
      <RouterLink
        v-for="item in shown"
        :key="item.id"
        class="panel card"
        replace
        :to="{ path: '/redemptions', query: { id: item.id } }"
      >
        <div class="split">
          <span class="row"><Store :size="16" />{{ item.storeName }}</span
          ><span class="accent">{{ title(item) }}</span>
        </div>
        <span class="muted">{{ item.visualNumber || item.id }}</span>
        <RedemptionItem :order="item" />
        <div class="split">
          <span class="muted">{{ time(item.createdAt) }}</span><span class="row"
            >查看详情<ChevronRight :size="14"
          /></span>
        </div>
      </RouterLink>
    </template>
    <template v-else-if="current">
      <section class="summary">
        <div class="split">
          <div class="row">
            <component
              :is="
                current.status === 'completed'
                  ? Check
                  : current.status === 'cancelled'
                    ? RotateCcw
                    : Package
              "
              :size="22"
            />
            <h2 class="display">{{ title(current) }}</h2>
          </div>
          <button
            v-if="current.status === 'pending' && (demo || current.canCancel !== false)"
            class="button small outline"
            :disabled="saving"
            @click="beginCancel"
          >
            取消兑换
          </button>
          <button
            v-else-if="current.status === 'delivered'"
            class="button small"
            :disabled="saving"
            @click="act('receive')"
          >
            确认收货
          </button>
        </div>
        <p v-if="current.status === 'cancelled'" class="reason">
          <template v-if="current.reason"
            >已退回 {{ current.points }} 积分 · {{ current.reason }}</template
          >
          <template v-else>请在积分明细中核对退回记录。</template>
        </p>
        <p
          v-else-if="!demo && current.status === 'pending' && current.canCancel === false"
          class="reason"
        >
          此兑换单暂不支持在线取消，请联系商家核对。
        </p>
        <p v-else-if="current.status === 'pending'" class="reason">
          已扣除 {{ current.points }} 积分。{{
            current.deliveryMethod === 'express'
              ? '发货'
              : current.storeId === 'cloud'
                ? '备货'
                : '交付'
          }}前可取消。
        </p>
        <p v-if="error && !cancelling" class="failure" role="alert">{{ error }}</p>
      </section>
      <section class="panel stack">
        <strong class="row"><Store :size="17" />{{ current.storeName }}</strong>
        <RedemptionItem :order="current" />
        <div class="split muted" v-if="current.code && (current.scoreLines?.length ?? 1) === 1">
          <span>{{ demo ? '货号' : '商品编号' }}</span><span>{{ current.code }}</span>
        </div>
        <div class="split muted" v-if="current.levelName">
          <span>兑换时等级</span><span>{{ current.levelName }}</span>
        </div>
      </section>
      <section class="panel stack">
        <strong class="row" v-if="current.deliveryMethod === 'express'"
          ><Truck :size="17" />快递配送 · 免运费</strong
        >
        <strong class="row" v-else><MapPin :size="17" />到店自提 · {{ current.storeName }}</strong>
        <p>{{ current.receiver }}　{{ current.phone }}</p>
        <p class="muted" v-if="current.deliveryMethod === 'express'">{{ current.address }}</p>
        <p v-if="current.trackingNo">{{ current.carrier || '运单号' }} · {{ current.trackingNo }}</p>
      </section>
      <section class="panel stack">
        <div class="split">
          <span>兑换单号</span><span>{{ current.visualNumber || current.id }}</span>
        </div>
        <div v-if="current.visualNumber && current.visualNumber !== current.id" class="split muted">
          <span>兑换编号</span><span>{{ current.id }}</span>
        </div>
        <div class="split muted">
          <span>兑换时间</span><time>{{ time(current.createdAt) }}</time>
        </div>
        <div class="split muted" v-if="current.deliveredAt">
          <span>{{
            current.deliveryMethod === 'pickup'
              ? current.storeId === 'cloud'
                ? '备货时间'
                : '交付时间'
              : '发货时间'
          }}</span><time>{{ time(current.deliveredAt) }}</time>
        </div>
        <div class="split muted" v-if="current.completedAt">
          <span>签收时间</span><time>{{ time(current.completedAt) }}</time>
        </div>
        <div class="split muted" v-if="current.cancelledAt">
          <span>取消时间</span><time>{{ time(current.cancelledAt) }}</time>
        </div>
      </section>
      <div class="split shortcuts">
        <RouterLink class="link" to="/points">积分明细<ChevronRight :size="14" /></RouterLink>
        <RouterLink class="link" replace to="/redemptions" @click="filter = ''"
          >全部兑换单<ChevronRight :size="14"
        /></RouterLink>
      </div>
      <VanPopup
        v-model:show="cancelling"
        position="bottom"
        class="sheet"
        :close-on-click-overlay="!saving"
      >
        <div class="sheet-head split">
          <h2>取消兑换</h2>
          <button class="icon" aria-label="关闭" :disabled="saving" @click="cancelling = false">
            <X :size="20" />
          </button>
        </div>
        <form class="account-form" @submit.prevent="act('cancel')">
          <p>确认后将退回 {{ current.points }} 积分，原兑换单无法恢复。</p>
          <label class="field"
            >取消原因<textarea
              v-model="reason"
              :disabled="saving"
              maxlength="120"
              rows="3"
              placeholder="请填写取消原因，最多 120 字"
            />
          </label>
          <p v-if="error" role="alert" class="failure">{{ error }}</p>
          <div class="pair">
            <button class="button outline" type="button" :disabled="saving" @click="cancelling = false">
              保留兑换
            </button>
            <button class="button" type="submit" :disabled="saving">确认取消</button>
          </div>
        </form>
      </VanPopup>
    </template>
    <Notice v-else title="未找到这笔兑换单">
      <RouterLink class="button" replace to="/redemptions">查看全部兑换单</RouterLink>
    </Notice>
  </main>
</template>
<style scoped>
main {
  overflow-wrap: anywhere;
}
.summary,
.shortcuts {
  padding: 12px var(--edge);
}
.summary {
  background: linear-gradient(110deg, #eee6d9, #faf5ed);
  color: #553f2c;
}
section.summary {
  padding-block: 24px;
}
.reason {
  margin-top: 12px;
  line-height: 1.65;
  font-size: 13px;
}
.card {
  display: grid;
  gap: 8px;
}
.card > .split:last-child {
  border-top: 1px solid var(--rule);
  padding-top: 14px;
}
.stack {
  display: grid;
  gap: 10px;
}
.stack > .split > span:first-child {
  flex: none;
}
.strip {
  justify-content: space-around;
  gap: 16px;
}
</style>
