<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronDown, MapPin, RefreshCw, TicketPercent, X } from '@lucide/vue'
import { Popup as VanPopup, showToast } from 'vant'
import type { CouponTicket } from '@weact/api'
import { orderPath, productPath, useShop } from './shop'
import { useWallet } from './useWallet'
import CouponCard from './CouponCard.vue'
import PageHeader from './PageHeader.vue'
import Notice from './Notice.vue'

const shop = useShop()
const route = useRoute()
const router = useRouter()
const { wallet, loading, claiming, failure, refresh, claim } = useWallet()
const available = computed(() =>
  wallet.value.campaigns.filter((c) => !route.query.campaign || route.query.campaign === c.id),
)
const mine = computed(() => route.query.tab === 'mine')
const states = { available: '待使用', locked: '已锁定', used: '已使用', expired: '已过期' }
const filter = ref<CouponTicket['status']>('available')
const tickets = computed(() => wallet.value.tickets.filter((t) => t.status === filter.value))
const credential = ref<CouponTicket>()

function tab(owned: boolean) {
  filter.value = 'available'
  router.replace({ path: '/coupons', query: owned ? { tab: 'mine' } : {} })
}
function inStore({ campaign, storeId }: CouponTicket) {
  return campaign.ownStoreOnly
    ? storeId === shop.storeId
    : !campaign.storeIds.length || campaign.storeIds.includes(shop.storeId)
}
function shopPath({ campaign }: CouponTicket) {
  const id = campaign.productIds[0]
  return campaign.productIds.length === 1 && shop.catalog.has(id) ? productPath(id) : '/category'
}
async function collect(id: string) {
  if (await claim(id)) showToast('领取成功，已放入我的优惠券')
}
async function showCode(id: string) {
  // 订单可能已在另一个页面锁券，出示前重新校验。券码和密码不写入 URL 或本地草稿。
  const current = await refresh()
  if (!current || document.hidden) return
  const ticket = current.tickets.find((t) => t.id === id)
  if (!ticket?.code || !ticket.pin || ticket.status !== 'available' || !inStore(ticket)) {
    showToast('该券已不可用，请查看最新状态')
    return
  }
  credential.value = ticket
}
function done() {
  credential.value = undefined
  void refresh()
}
function visibility() {
  if (document.hidden) credential.value = undefined
  else if (!claiming.value) void refresh()
}
onMounted(() => document.addEventListener('visibilitychange', visibility))
onUnmounted(() => document.removeEventListener('visibilitychange', visibility))
</script>
<template>
  <main class="screen narrow">
    <PageHeader title="优惠券" :fallback="mine ? '/me' : '/'">
      <button class="icon" aria-label="刷新优惠券" :disabled="loading || !!claiming" @click="refresh">
        <RefreshCw :size="18" />
      </button>
    </PageHeader>
    <header>
      <div class="split">
        <span class="kicker">SUCHUAN</span>
        <button class="link" aria-label="切换门店" @click="shop.sheet = 'store'" :disabled="!!claiming">
          <MapPin :size="15" />{{ shop.store?.name }}<ChevronDown :size="14" />
        </button>
      </div>
      <div class="strip">
        <button :class="{ active: !mine }" :aria-pressed="!mine" @click="tab(false)">领券中心</button>
        <button :class="{ active: mine }" :aria-pressed="mine" @click="tab(true)">我的优惠券</button>
      </div>
    </header>
    <div v-if="mine" class="strip filters">
      <button
        v-for="(title, key) in states"
        :key="key"
        :class="{ active: filter === key }"
        :aria-pressed="filter === key"
        @click="filter = key"
      >
        {{ title }}
      </button>
    </div>
    <Notice v-if="loading || failure" :busy="loading" title="优惠券暂时无法更新" :hint="failure">
      <button class="button outline" @click="refresh">重新加载</button>
    </Notice>
    <div v-else-if="!mine && route.query.campaign && !available.length" class="list">
      <p class="muted">本店暂无此券可领，请查看我的优惠券或切换适用门店。</p>
      <button class="button outline" @click="tab(true)">查看我的券</button
      ><button class="link" @click="tab(false)">全部可领优惠券</button>
    </div>
    <div v-else-if="!mine && available.length" class="list">
      <p class="muted">本店可领 · 每款限领一次</p>
      <CouponCard v-for="campaign in available" :key="campaign.id" :campaign="campaign">
        <button class="button small" :disabled="!!claiming" @click="collect(campaign.id)">
          {{ claiming === campaign.id ? '领取中…' : '立即领取' }}
        </button>
      </CouponCard>
    </div>
    <div v-else-if="mine && tickets.length" class="list">
      <CouponCard
        v-for="ticket in tickets"
        :key="ticket.id"
        :campaign="ticket.campaign"
        :ticket="ticket"
      >
        <template v-if="ticket.status === 'available'">
          <button v-if="!inStore(ticket)" class="button small outline" @click="shop.sheet = 'store'">
            切换适用门店
          </button>
          <template v-else>
            <RouterLink
              v-if="ticket.campaign.channel !== 'offline'"
              :to="shopPath(ticket)"
              class="button small outline"
              >去选购</RouterLink
            >
            <button v-if="ticket.code && ticket.pin" class="button small" @click="showCode(ticket.id)">
              出示券码
            </button>
          </template>
        </template>
        <RouterLink
          v-else-if="ticket.orderId"
          class="button small outline"
          :to="orderPath(ticket.orderId)"
        >
          {{ ticket.status === 'locked' ? '待付款订单' : '查看订单' }}
        </RouterLink>
        <span v-else>{{ ticket.status === 'used' ? '已到店核销' : states[ticket.status] }}</span>
      </CouponCard>
    </div>
    <Notice v-else :title="mine ? '暂无' + states[filter] + '的优惠券' : '本店暂无可领取的优惠券'">
      <template #icon><TicketPercent :size="34" color="var(--muted-gold)" /></template>
      <button class="button outline" @click="tab(!mine)">{{ mine ? '去领券' : '查看我的券' }}</button>
      <RouterLink to="/" class="link">回店逛逛</RouterLink>
    </Notice>
    <VanPopup :show="!!credential" position="bottom" class="sheet" @close="credential = undefined">
      <template v-if="credential">
        <div class="sheet-head split">
          <h2>到店核销</h2>
          <button class="icon" aria-label="关闭" @click="credential = undefined">
            <X :size="20" />
          </button>
        </div>
        <div class="proof">
          <h3>{{ credential.campaign.name }}</h3>
          <p class="muted">{{ shop.store?.name }}</p>
          <p>券码</p>
          <strong aria-label="核销券码">{{ credential.code }}</strong>
          <p>密码</p>
          <strong aria-label="核销密码">{{ credential.pin }}</strong>
        </div>
        <p class="muted">仅在结账时向店员出示，请勿转发。核销后此券将无法再次使用。</p>
        <button class="button done" @click="done">完成并刷新</button>
      </template>
    </VanPopup>
  </main>
</template>
<style scoped>
header {
  background: linear-gradient(115deg, #efe6d8, var(--oat));
  padding: 10px var(--edge) 6px;
  color: #67492f;
}
header .link {
  color: inherit;
}
header .strip {
  padding: 4px 0 0;
  font: 500 20px/1.4 var(--serif);
}
.filters {
  border-bottom: 1px solid var(--rule);
  justify-content: space-between;
}
.list {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 18px var(--edge);
}
.proof {
  text-align: center;
  padding: 22px 8px;
  background: var(--oat);
  margin-bottom: 14px;
}
.proof h3 {
  overflow-wrap: anywhere;
  margin-bottom: 6px;
}
.proof p:not(.muted) {
  margin: 20px 0 4px;
  font-size: 13px;
  color: var(--accent);
}
.proof strong {
  font-size: clamp(22px, 6.2vw, 28px);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.14em;
  user-select: all;
}
.done {
  margin-top: 18px;
  width: 100%;
}
</style>
