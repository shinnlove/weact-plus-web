<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { RefreshCw, ChevronRight, ReceiptText } from '@lucide/vue'
import { currentShop } from './live/context'
import { pointHistory, type PointHistory } from './live/member'
import { useMember } from './useMember'
import type { ScoreOffer } from '@weact/api'
import { productPath, useShop, api, demo } from './shop'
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
const labels = {
  opening: '期初积分',
  adjust: '积分调整',
  earn: '订单返分',
  refund: '退款扣回',
  gift: '礼品兑换',
  redeem: '积分兑换',
  return: '取消返分',
}
const next = computed(() => {
  const member = center.value?.member
  if (!member?.enabled || member.manualLevel) return
  return center.value?.program.tiers.find((tier) => !tier.removed && tier.level > member.level)
})
const history = ref<PointHistory>()
const entries = computed(() => (demo ? center.value?.entries || [] : history.value?.entries || []))
const historyBusy = ref(false)
const historyError = ref('')
let historyRevision = 0
async function loadHistory(append = false) {
  if (demo || !center.value || tab.value !== '积分明细') return
  const version = ++historyRevision
  historyBusy.value = true
  historyError.value = ''
  if (!append) history.value = undefined
  try {
    const page = await pointHistory(currentShop().request, history.value)
    if (version === historyRevision) history.value = page
  } catch (e) {
    if (version === historyRevision)
      historyError.value = e instanceof Error ? e.message : '积分明细未加载'
  } finally {
    if (version === historyRevision) historyBusy.value = false
  }
}
watch([center, tab], () => loadHistory())
const offers = ref<ScoreOffer[]>([])
const level = ref(0)
const selectedLevel = computed(() => level.value || Math.min(center.value?.member.level || 1, 3))
const offerError = ref('')
const offerBusy = ref(false)
const more = ref(false)
let revision = 0
async function loadOffers(append = false) {
  if (!center.value || tab.value !== '积分换购') return
  const version = ++revision
  offerBusy.value = true
  offerError.value = ''
  if (!append) {
    offers.value = []
    more.value = false
  }
  try {
    const page = await api.score.offers(selectedLevel.value, offers.value.length)
    if (version !== revision) return
    const ids = new Set(offers.value.map((offer) => offer.rule_id))
    if (page.data.prolist.some((offer) => ids.has(offer.rule_id)))
      throw Error('积分商品已变化，请刷新积分后查看')
    offers.value.push(...page.data.prolist)
    more.value = page.data.prolist.length === 10
  } catch (e) {
    if (version === revision) offerError.value = e instanceof Error ? e.message : '积分商品未加载'
  } finally {
    if (version === revision) offerBusy.value = false
  }
}
watch([center, tab, level], () => loadOffers())
function refresh() {
  void reload()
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
        <p v-else-if="!demo" class="muted">会员等级以品牌登记为准</p>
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
        <div class="split">
          <p class="muted">
            {{
              demo
                ? '品牌积分在各门店通用'
                : history
                  ? '流水累计变动 ' + history.sumScore + ' 分'
                  : '积分变动'
            }}
          </p>
          <RouterLink class="link" to="/redemptions"
            ><ReceiptText :size="15" />兑换记录<ChevronRight :size="14"
          /></RouterLink>
        </div>
        <article class="split" v-for="entry in entries" :key="entry.id">
          <div class="stretch">
            <h3>{{ demo ? labels[entry.type] : entry.reason || '积分变动' }}</h3>
            <p class="muted">{{ entry.at ? time(entry.at) : '时间未记录' }}</p>
            <RouterLink
              class="link"
              v-if="entry.orderNumber && (entry.type === 'redeem' || entry.type === 'return')"
              :to="{ path: '/redemptions', query: { id: entry.orderNumber } }"
              >兑换单 {{ entry.orderNumber }}<ChevronRight :size="14"
            /></RouterLink>
            <RouterLink
              class="link"
              v-else-if="entry.orderNumber && entry.type === 'gift'"
              :to="{ path: '/gifts', query: { id: entry.orderNumber } }"
              >礼品凭证 {{ entry.orderNumber }}<ChevronRight :size="14"
            /></RouterLink>
            <p class="muted" v-else-if="entry.orderNumber">订单 {{ entry.orderNumber }}</p>
            <p class="muted" v-else-if="demo && entry.reason && entry.reason !== labels[entry.type]">
              {{ entry.reason }}
            </p>
          </div>
          <div class="change">
            <strong :class="{ accent: entry.delta != null && entry.delta > 0 }"
              >{{ entry.delta != null && entry.delta > 0 ? '+' : '' }}{{ entry.delta ?? '—' }}</strong
            >
            <p v-if="demo" class="muted">余额 {{ entry.balance }}</p>
          </div>
        </article>
        <div v-if="historyError" role="alert" class="failure">
          {{ historyError }}
          <button class="link" :disabled="loading" @click="refresh">重新加载</button>
        </div>
        <p v-else-if="historyBusy" class="muted">正在读取积分明细…</p>
        <button v-else-if="history?.more" class="link" :disabled="loading" @click="loadHistory(true)">
          查看更多积分明细
        </button>
        <Notice v-else-if="!entries.length" title="暂无积分变动" />
      </section>
      <section v-else-if="tab === '等级权益'" class="content">
        <p class="muted terms">{{ center.program.benefits }}</p>
        <img
          v-if="center.program.privilegeImage"
          :src="center.program.privilegeImage"
          alt="会员权益说明"
          style="width: 100%; border-radius: 10px"
        />
        <article v-for="tier in center.program.tiers.filter((t) => !t.removed)" :key="tier.level">
          <div class="split">
            <h3>
              {{ tier.name }}
              <span v-if="center.member.level === tier.level" class="accent">当前等级</span>
            </h3>
            <span v-if="demo" class="muted">{{ tier.minPoints }} 积分起</span>
          </div>
          <p class="muted">{{ tier.benefit }}</p>
        </article>
      </section>
      <section v-else class="content">
        <div class="split">
          <h3>总部积分商城</h3>
          <RouterLink class="link" to="/redemptions">兑换记录<ChevronRight :size="14" /></RouterLink>
        </div>
        <p class="muted">总部库存 · 每单限同一规格，可兑换多件。可选当前及更低等级。</p>
        <div class="levels">
          <button
            v-for="tier in center.program.tiers.filter((t) => !t.removed)"
            :key="tier.level"
            :aria-pressed="selectedLevel === tier.level"
            @click="level = tier.level"
          >
            {{ tier.name }}专区
          </button>
        </div>
        <article v-for="offer in offers" :key="offer.rule_id" class="row offer">
          <component
            :is="shop.catalog.has(offer.product_id) ? RouterLink : 'div'"
            class="row stretch"
            :to="productPath(offer.product_id)"
          >
            <img v-if="offer.macro_path" :src="offer.macro_path" alt="" />
            <div class="stretch">
              <h3>
                {{ offer.product_name
                }}<ChevronRight v-if="shop.catalog.has(offer.product_id)" :size="13" />
              </h3>
              <p class="accent">{{ offer.score_amount }} 积分</p>
              <p class="muted">
                {{
                  center.member.level < offer.member_level
                    ? '会员等级未达标'
                    : center.member.points < offer.score_amount
                      ? '还差 ' + (offer.score_amount - center.member.points) + ' 分'
                      : '积分已达标'
                }}
              </p>
            </div>
          </component>
          <button
            v-if="
              !center.member.enabled ||
              center.member.level < offer.member_level ||
              center.member.points < offer.score_amount ||
              failure ||
              loading
            "
            class="button small outline"
            disabled
          >
            去兑换
          </button>
          <RouterLink
            v-else
            class="button small"
            :to="{
              path: '/redeem/' + encodeURIComponent(offer.product_id),
              query: { level: offer.member_level },
            }"
            >去兑换</RouterLink
          >
        </article>
        <p v-if="offerError" class="failure" role="alert">
          {{ offerError }}
          <button class="link" :disabled="loading" @click="loadOffers()">重新加载</button>
        </p>
        <p v-else-if="offerBusy" class="muted">正在加载积分商品…</p>
        <button v-else-if="more" class="link" @click="loadOffers(true)">查看更多</button>
        <Notice v-else-if="!offers.length" title="该等级暂无换购商品" />
      </section>
    </template>
  </main>
</template>
<style scoped>
.levels {
  display: flex;
  gap: 8px;
  margin: 15px 0 4px;
}
.levels button {
  flex: 1;
  padding: 9px 4px;
  border-radius: 9px;
  background: #f5f3ef;
  color: #655d52;
}
.levels button[aria-pressed='true'] {
  background: var(--accent);
  color: white;
}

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
article {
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
.offer .accent {
  margin: 6px 0 2px;
}
.offer img {
  width: 62px;
  aspect-ratio: 4 / 5;
  background: var(--oat);
  object-fit: contain;
}
</style>
