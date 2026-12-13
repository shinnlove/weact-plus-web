<script setup lang="ts">
import {
  ChevronRight,
  Heart,
  MapPin,
  UserRoundCheck,
  Wallet,
  TicketPercent,
  Package,
  Truck,
  PackageCheck,
} from '@lucide/vue'
import { useShop } from './shop'
const shop = useShop()
const statuses = [
  { status: 'unpaid', title: '待付款', icon: Wallet },
  { status: 'paid', title: '待发货', icon: Package },
  { status: 'shipped', title: '待收货', icon: Truck },
  { status: 'completed', title: '已完成', icon: PackageCheck },
]
</script>
<template>
  <main class="screen narrow">
    <header>
      <span class="kicker">SUCHUAN</span>
      <h1 class="display">我的素川</h1>
      <button class="row" aria-label="切换门店" @click="shop.sheet = 'store'">
        <MapPin :size="16" />{{ shop.store?.name }}<ChevronRight :size="15" />
      </button>
    </header>
    <section class="panel">
      <RouterLink class="split heading" to="/orders"
        ><strong>我的订单</strong><span class="link">全部订单<ChevronRight :size="16" /></span
      ></RouterLink>
      <div class="split status">
        <RouterLink
          v-for="s in statuses"
          :key="s.status"
          :to="{ path: '/orders', query: { status: s.status } }"
        >
          <component :is="s.icon" :size="23" />{{ s.title }}
        </RouterLink>
      </div>
    </section>
    <section class="panel settings">
      <RouterLink class="row" to="/coupons?tab=mine">
        <TicketPercent :size="19" /><span class="stretch">我的优惠券</span><ChevronRight :size="16" />
      </RouterLink>
      <RouterLink class="row" to="/category?favorite=1"
        ><Heart :size="19" /><span class="stretch">我的收藏</span>{{ shop.likes.length
        }}<ChevronRight :size="16"
      /></RouterLink>
      <button class="row" aria-label="选择导购" @click="shop.sheet = 'guide'">
        <UserRoundCheck :size="19" /><span class="stretch">专属导购</span
        >{{ shop.guide?.name || '选择导购' }}<ChevronRight :size="16" />
      </button>
      <button class="row" aria-label="更换门店" @click="shop.sheet = 'store'">
        <MapPin :size="19" /><span class="stretch">切换门店</span>{{ shop.store?.name
        }}<ChevronRight :size="16" />
      </button>
    </section>
  </main>
</template>
<style scoped>
header {
  padding: 35px var(--edge);
  background: linear-gradient(110deg, #ece4d6, #f8f3eb);
  color: #553f2c;
}
h1 {
  font-size: 28px;
  margin: 11px 0 22px;
}
header .row {
  font-size: 13px;
}
.heading strong {
  font-size: 17px;
}
.status {
  padding: 17px 0 7px;
}
.status a {
  display: grid;
  justify-items: center;
  gap: 9px;
  flex: 1;
  font-size: 13px;
}
.settings {
  padding-block: 4px;
  border-bottom: none;
}
.settings .row {
  text-align: left;
  width: 100%;
  min-height: 61px;
  border-bottom: 1px solid var(--rule);
  color: var(--muted);
  font-size: 13px;
}
.settings span {
  color: var(--ink);
  font-size: 15px;
}
</style>
