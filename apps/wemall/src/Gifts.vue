<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router'
import { Gift, Sparkles, RefreshCw, ShoppingBag, Shirt, ChevronRight } from '@lucide/vue'
import { showConfirmDialog } from 'vant'
import type { GiftCampaign, GiftClaim, GiftWallet } from '@weact/api'
import { api } from './shop'
import { errorText, time } from './format'
import Notice from './Notice.vue'
import PageHeader from './PageHeader.vue'
const route = useRoute()
const router = useRouter()
const wallet = ref<GiftWallet>()
const busy = ref(false)
const saving = ref(false)
const error = ref('')
const retry = ref<{ id: string; data: GiftClaim }>()
const history = computed(() => !!route.query.id || route.query.tab === 'history')
const records = computed(
  () => wallet.value?.claims.filter((r) => !route.query.id || r.id === route.query.id) || [],
)
const pending = computed(() => wallet.value?.claims.filter((r) => !r.issuedAt).length || 0)
function tab(show: boolean) {
  router.replace({ path: '/gifts', query: show ? { tab: 'history' } : {} })
}
async function load() {
  if (busy.value || saving.value) return
  busy.value = true
  error.value = ''
  try {
    wallet.value = await api.gifts()
  } catch (e) {
    error.value = errorText(e)
  } finally {
    busy.value = false
  }
}
onMounted(load)
onBeforeRouteLeave(() => !saving.value)
async function send(request: { id: string; data: GiftClaim }) {
  saving.value = true
  error.value = ''
  try {
    const r = await api.claimGift(request.id, request.data)
    retry.value = undefined
    await router.replace({ path: '/gifts', query: { id: r.id } })
  } catch (e) {
    const status = (e as { status?: number }).status
    if (!status || status >= 500) retry.value = request
    else retry.value = undefined
    error.value = errorText(e)
    saving.value = false
    return
  }
  saving.value = false
  await load()
}
async function claim(item: GiftCampaign) {
  if (!wallet.value || busy.value || saving.value || retry.value) return
  saving.value = true
  try {
    await showConfirmDialog({
      title: '确认兑换礼品',
      message:
        item.name +
        ' × 1\n扣除 ' +
        item.points +
        ' 品牌积分，剩余 ' +
        (wallet.value.balance - item.points) +
        ' 分。兑换后不可撤销，请凭兑换码向品牌方领取。',
      confirmButtonText: '确认兑换',
      cancelButtonText: '再想想',
    })
  } catch {
    saving.value = false
    return
  }
  await send({
    id: item.id,
    data: { requestId: crypto.randomUUID(), version: item.version, expectedPoints: item.points },
  })
}
</script>
<template>
  <main class="screen narrow">
    <PageHeader title="礼品活动" fallback="/me">
      <button class="icon" aria-label="刷新礼品活动" :disabled="busy || saving" @click="load">
        <RefreshCw :size="18" />
      </button>
    </PageHeader>
    <div v-if="error || retry" class="issue failure" role="alert">
      {{ error }}
      <button v-if="error" class="link" :disabled="busy || saving" @click="load">刷新记录</button>
      <p v-if="retry">
        提交结果待确认，请先查兑换历史，或使用原请求<button
          class="link"
          :disabled="busy || saving"
          @click="send(retry)"
        >
          重试兑换</button
        >。
      </p>
    </div>
    <Notice v-if="busy" busy title="正在读取礼品活动" />
    <template v-else-if="wallet">
      <section class="balance split">
        <div>
          <div class="row"><Sparkles :size="15" />可用品牌积分</div>
          <strong class="display">{{ wallet.balance }}</strong>
        </div>
        <RouterLink to="/points" class="row">积分明细<ChevronRight :size="15" /></RouterLink>
      </section>
      <nav class="strip">
        <button :aria-pressed="!history" :class="{ active: !history }" @click="tab(false)">
          可兑礼品
        </button>
        <button :aria-pressed="history" :class="{ active: history }" @click="tab(true)">
          兑换历史<span v-if="pending"> · {{ pending }} 待发放</span>
        </button>
      </nav>
      <template v-if="!history">
        <p class="note muted">
          {{
            wallet.enabled
              ? '每次兑换一份，凭兑换码向品牌方领取。礼品活动与门店商品库存分开。'
              : '会员已停用，仍可出示已兑换的礼品凭证。'
          }}
        </p>
        <article v-for="item in wallet.activities" :key="item.id" class="panel">
          <div class="row info">
            <img v-if="item.image" :src="item.image" :alt="item.name" />
            <span v-else class="art" :class="item.id"
              ><component
                :is="item.id === 'GA01' ? ShoppingBag : item.id === 'GA02' ? Shirt : Gift"
                :size="37"
                :stroke-width="1.2"
            /></span>
            <div class="stretch">
              <h2>{{ item.name }}</h2>
              <p class="muted">{{ item.description || '凭兑换码向品牌方领取' }}</p>
            </div>
          </div>
          <div class="split">
            <div>
              <strong class="accent">{{ item.points }} 积分</strong>
              <p class="muted">剩余 {{ item.total - item.claimed }} / {{ item.total }} 份</p>
            </div>
            <button
              class="button small"
              :disabled="
                !!retry ||
                saving ||
                !!error ||
                !wallet.enabled ||
                item.claimed >= item.total ||
                item.points > wallet.balance
              "
              @click="claim(item)"
            >
              {{
                item.claimed >= item.total
                  ? '已领完'
                  : !wallet.enabled
                    ? '暂停兑换'
                    : item.points > wallet.balance
                      ? '还差 ' + (item.points - wallet.balance) + ' 分'
                      : '兑换礼品'
              }}
            </button>
          </div>
        </article>
        <Notice v-if="!wallet.activities.length" title="暂时没有礼品活动" />
      </template>
      <template v-else>
        <button v-if="route.query.id" class="link back" @click="tab(true)">
          查看全部兑换历史<ChevronRight :size="14" />
        </button>
        <article v-for="item in records" :key="item.id" class="panel record">
          <div class="split">
            <h2>{{ item.name }}</h2>
            <strong class="accent">{{ item.issuedAt ? '已发放' : '待发放' }}</strong>
          </div>
          <div class="row">
            <img v-if="item.image" :src="item.image" :alt="item.name" />
            <div class="stretch">
              <p v-if="item.description" class="muted">{{ item.description }}</p>
              <p>{{ item.points }} 积分 · {{ time(item.claimedAt) }} 兑换</p>
            </div>
          </div>
          <p class="muted">凭证号 {{ item.id }}</p>
          <div v-if="item.code" class="code">
            礼品兑换码
            <b aria-label="礼品兑换码">{{ item.code }}</b>
            请仅向品牌发放人员出示
          </div>
          <p v-else-if="item.issuedAt" class="muted">{{ time(item.issuedAt) }} 发放</p>
        </article>
        <Notice v-if="!records.length" :title="route.query.id ? '未找到该凭证' : '暂无礼品兑换记录'" />
      </template>
    </template>
  </main>
</template>
<style scoped>
main {
  overflow-wrap: anywhere;
}
.balance {
  padding: 22px var(--edge);
  background: linear-gradient(115deg, #523f30, #8a6a4d);
  color: #fff9ed;
}
.balance strong {
  display: block;
  font-size: 34px;
  margin-top: 4px;
}
.strip {
  justify-content: center;
  gap: 36px;
}
.issue,
.note,
.back {
  padding: 15px var(--edge);
}
.note {
  background: var(--oat);
}
.info {
  align-items: center;
  gap: 16px;
  margin-bottom: 18px;
}
.art,
img {
  width: 86px;
  height: 90px;
  border-radius: 5px;
  display: grid;
  place-items: center;
  color: #764827;
  background: #f5e9da;
  flex: none;
}
.GA02 {
  background: #e6eee8;
  color: #597262;
}
.GA03 {
  background: #f6e9e5;
  color: #aa685c;
}
h2 {
  font-size: 17px;
  margin: 0;
}
p {
  line-height: 1.7;
  margin-top: 5px;
}
.accent {
  white-space: nowrap;
}
.code {
  margin-top: 15px;
  background: #f8f0e5;
  padding: 16px;
  text-align: center;
  color: #795134;
  font-size: 13px;
}
.code b {
  display: block;
  font: 600 24px/2 monospace;
  letter-spacing: 0.13em;
}
</style>
