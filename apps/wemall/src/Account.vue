<script setup lang="ts">
import {
  Gift,
  Headset,
  PartyPopper,
  Star,
  ChevronRight,
  Heart,
  MapPin,
  UserRoundCheck,
  MapPinned,
  UserRound,
  RotateCcw,
  Wallet,
  TicketPercent,
  Package,
  Truck,
  PackageCheck,
} from '@lucide/vue'
import { currentShop, memberPage, logout } from './live/context'
import { showToast } from 'vant'
import { errorText } from './format'
import { demo, useShop } from './shop'
import { useMember } from './useMember'
import MemberCard from './MemberCard.vue'
const shop = useShop()
const showCard = demo || currentShop().mall === 'Home'
const { center, loading, failure, reload } = useMember(showCard)
const signOut = () => logout().catch((e) => showToast(errorText(e)))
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
      <div class="split">
        <a v-if="!demo" class="row stretch" :href="memberPage()"
          ><UserRound :size="21" />
          <h1 class="display clamp">会员中心</h1>
          <ChevronRight :size="14"
        /></a>
        <RouterLink v-else to="/profile" class="row stretch" aria-label="个人资料">
          <UserRound :size="21" />
          <h1 class="display clamp">
            {{ center?.member.nickname || center?.member.name || '我的素川' }}
          </h1>
          <ChevronRight :size="14" />
        </RouterLink>
        <button class="row" aria-label="切换门店" @click="shop.sheet = 'store'">
          <MapPin :size="15" />{{ shop.store?.name }}<ChevronRight :size="14" />
        </button>
      </div>
      <RouterLink v-if="center" to="/points" aria-label="会员卡与积分明细">
        <MemberCard :center="center" compact />
      </RouterLink>
      <div v-else-if="showCard" class="split muted" role="status">
        {{ failure || '正在读取会员卡…' }}
        <button v-if="failure" class="button small outline" :disabled="loading" @click="reload">
          重试
        </button>
      </div>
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
      <RouterLink class="row" to="/profile">
        <UserRound :size="19" /><span class="stretch">编辑个人资料</span><ChevronRight :size="16" />
      </RouterLink>
      <RouterLink v-if="demo" class="row" to="/support"
        ><Headset :size="19" /><span class="stretch">在线客服</span><ChevronRight :size="16"
      /></RouterLink>
      <RouterLink class="row" to="/orders?status=awaiting_review">
        <Star :size="19" /><span class="stretch">待评价</span><ChevronRight :size="16" />
      </RouterLink>
      <RouterLink v-if="demo" class="row" to="/gifts">
        <PartyPopper :size="19" /><span class="stretch">礼品活动</span><ChevronRight :size="16" />
      </RouterLink>
      <RouterLink v-if="!showCard" class="row" to="/points">
        <Wallet :size="19" /><span class="stretch">积分余额与明细</span><ChevronRight :size="16" />
      </RouterLink>
      <RouterLink v-if="!demo" class="row" to="/points?tab=offers">
        <Gift :size="19" /><span class="stretch">积分换购</span><ChevronRight :size="16" />
      </RouterLink>
      <RouterLink class="row" to="/redemptions">
        <Gift :size="19" /><span class="stretch">积分兑换单</span><ChevronRight :size="16" />
      </RouterLink>
      <RouterLink class="row" to="/addresses">
        <MapPinned :size="19" /><span class="stretch">收货地址</span><ChevronRight :size="16" />
      </RouterLink>
      <RouterLink class="row" to="/coupons?tab=mine">
        <TicketPercent :size="19" /><span class="stretch">我的优惠券</span><ChevronRight :size="16" />
      </RouterLink>
      <RouterLink class="row" to="/category?favorite=1"
        ><Heart :size="19" /><span class="stretch">我的收藏</span>{{ shop.likes.length
        }}<ChevronRight :size="16"
      /></RouterLink>
      <RouterLink v-if="!shop.online" class="row" to="/guides" aria-label="我的导购">
        <UserRoundCheck :size="19" /><span class="stretch">我的导购</span>
        <small class="clamp">{{ shop.guide?.name || '选择导购' }}</small><ChevronRight :size="16" />
      </RouterLink>
      <RouterLink class="row" to="/orders?status=refund_pending">
        <RotateCcw :size="19" /><span class="stretch">退款审核中</span><ChevronRight :size="16" />
      </RouterLink>
    </section>
    <button v-if="!demo" class="button outline" @click="signOut">退出登录</button>
  </main>
</template>
<style scoped>
header {
  padding: 16px var(--edge) 22px;
  background: linear-gradient(110deg, #ece4d6, #f8f3eb);
  color: #553f2c;
}
h1 {
  font-size: 21px;
}
header > .split {
  margin-bottom: 13px;
  min-height: 44px;
}
header .row {
  font-size: 13px;
  gap: 5px;
  min-height: 40px;
}
.settings small {
  font-size: 13px;
  max-width: 48%;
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
  min-height: 54px;
  border-bottom: 1px solid var(--rule);
  color: var(--muted);
  font-size: 13px;
}
.settings span {
  color: var(--ink);
  font-size: 15px;
}
</style>
