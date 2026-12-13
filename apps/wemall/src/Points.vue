<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { RefreshCw, ChevronRight } from '@lucide/vue'
import { useMember } from './useMember'
import { productPath, useShop, available } from './shop'
import { time } from './format'
import MemberCard from './MemberCard.vue'
import PageHeader from './PageHeader.vue'
import Notice from './Notice.vue'

const { center, loading, failure, reload } = useMember()
const shop = useShop()
const tabs = ['积分明细', '等级权益', '积分换购'] as const
const route = useRoute()
const router = useRouter()
const tab = computed(() =>
  route.query.tab === 'offers' ? '积分换购' : route.query.tab === 'tiers' ? '等级权益' : '积分明细',
)
function select(name: (typeof tabs)[number]) {
  router.replace({
    query: { tab: name === '积分换购' ? 'offers' : name === '等级权益' ? 'tiers' : undefined },
  })
}
const labels = { opening: '期初积分', adjust: '积分调整', earn: '订单返分', refund: '退款扣回' }
const next = computed(() => {
  const member = center.value?.member
  if (!member?.enabled || member.manualLevel) return
  return center.value?.program.tiers.find((tier) => tier.level === member.level + 1)
})
const offers = computed(
  () =>
    center.value?.exchangeOffers.flatMap((rule) => {
      const product = shop.catalog.get(rule.productId)
      return rule.storeId === shop.storeId && product ? [{ product, points: rule.points }] : []
    }) || [],
)
const catalogError = ref(false)
function refresh() {
  void reload()
  catalogError.value = false
  void shop.refresh().catch(() => {
    catalogError.value = true
  })
}
</script>
<template>
  <main class="screen narrow">
    <PageHeader title="会员卡与积分" fallback="/me">
      <button class="icon" :disabled="loading" aria-label="刷新积分" @click="refresh">
        <RefreshCw :size="18" />
      </button>
    </PageHeader>
    <Notice
      v-if="failure || !center"
      :busy="loading || !failure"
      title="会员信息加载失败"
      :hint="failure"
    >
      <button class="button outline" @click="refresh">重新加载</button>
    </Notice>
    <template v-else>
      <section class="card-wrap">
        <MemberCard :center="center" />
        <p v-if="!center.member.enabled" class="failure">
          会员已停用，可查看积分记录。如有疑问请联系门店。
        </p>
        <p v-else-if="next" class="muted">
          再积 {{ next.minPoints - center.member.points }} 分可升至 {{ next.name }}
        </p>
        <p v-else class="muted">
          {{ center.member.manualLevel ? '当前等级由品牌指定' : '已达最高等级' }} ·
          {{ center.member.storeName }} 入会
        </p>
      </section>
      <div class="strip">
        <button
          v-for="name in tabs"
          :key="name"
          :aria-pressed="name === tab"
          :class="{ active: name === tab }"
          @click="select(name)"
        >
          {{ name }}
        </button>
      </div>
      <section v-if="tab === '积分明细'" class="content">
        <p class="muted">品牌积分在各门店通用</p>
        <article class="split" v-for="entry in center.entries" :key="entry.id">
          <div class="stretch">
            <h3>{{ labels[entry.type] }}</h3>
            <p class="muted">{{ time(entry.at) }}</p>
            <p class="muted" v-if="entry.orderNumber">订单 {{ entry.orderNumber }}</p>
            <p class="muted" v-else-if="entry.reason && entry.reason !== labels[entry.type]">
              {{ entry.reason }}
            </p>
          </div>
          <div class="change">
            <strong :class="{ accent: entry.delta > 0 }"
              >{{ entry.delta > 0 ? '+' : '' }}{{ entry.delta }}</strong
            >
            <p class="muted">余额 {{ entry.balance }}</p>
          </div>
        </article>
        <Notice v-if="!center.entries.length" title="暂无积分变动" />
      </section>
      <section v-else-if="tab === '等级权益'" class="content">
        <p class="muted terms">{{ center.program.benefits }}</p>
        <article v-for="tier in center.program.tiers" :key="tier.level">
          <div class="split">
            <h3>
              {{ tier.name }}
              <span v-if="center.member.level === tier.level" class="accent">当前等级</span>
            </h3>
            <span class="muted">{{ tier.minPoints }} 积分起</span>
          </div>
          <p class="muted">{{ tier.benefit }}</p>
        </article>
      </section>
      <section v-else class="content">
        <p v-if="catalogError" class="failure" role="alert">本店商品未刷新，请稍后重试。</p>
        <div class="split">
          <h3>{{ center.member.levelName }} · 本店换购</h3>
          <button class="link" aria-label="切换门店" @click="shop.sheet = 'store'">
            {{ shop.store?.name }}<ChevronRight :size="15" />
          </button>
        </div>
        <p class="muted">仅展示换购规则和积分差额，暂未开放兑换。进入商品页后为普通购买。</p>
        <RouterLink
          v-for="offer in offers"
          :key="offer.product.id"
          class="row offer"
          :to="productPath(offer.product.id)"
        >
          <img :src="offer.product.image" :alt="offer.product.name" />
          <div class="stretch">
            <h3>{{ offer.product.name }}</h3>
            <p class="accent">{{ offer.points }} 积分</p>
            <p class="muted">
              {{
                center.member.points < offer.points
                  ? '还差 ' + (offer.points - center.member.points) + ' 分'
                  : '积分已达标'
              }}
              {{ available(offer.product) ? '' : ' · 暂无库存' }}
            </p>
          </div>
          <ChevronRight :size="18" />
        </RouterLink>
        <Notice v-if="!offers.length" title="本店暂无当前等级的换购商品" />
      </section>
    </template>
  </main>
</template>
<style scoped>
.card-wrap {
  padding: 18px var(--edge) 12px;
}
.card-wrap p {
  margin-top: 14px;
  text-align: center;
}
.strip {
  justify-content: space-around;
  border-bottom: 1px solid var(--rule);
}
.content {
  padding: 16px var(--edge);
  overflow-wrap: anywhere;
}
article,
.offer {
  border-bottom: 1px solid var(--rule);
  padding: 15px 0;
}
h3 {
  font-size: 15px;
  font-weight: 500;
  margin: 0 0 4px;
}
h3 span {
  font-size: 12px;
  margin-left: 5px;
}
.change {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.change strong {
  font-size: 18px;
}
.terms {
  white-space: pre-line;
}
.offer img {
  width: 62px;
  aspect-ratio: 4 / 5;
  background: var(--oat);
  object-fit: contain;
}
</style>
