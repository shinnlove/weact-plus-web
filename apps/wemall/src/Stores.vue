<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import type { LocatedShop, ShopDetail } from '@weact/api'
import { MapPin, ChevronRight, Navigation } from '@lucide/vue'
import { currentShop, shopLink } from './live/context'
import { api, demo } from './shop'
import { errorText } from './format'
import PageHeader from './PageHeader.vue'
const route = useRoute()
const eid = String(
  demo
    ? route.query.eid || new URLSearchParams(location.search).get('eid') || 'demo'
    : currentShop().eid,
)
const sid = String(route.params.sid || '')
const shops = ref<LocatedShop[]>([]),
  detail = ref<ShopDetail>(),
  busy = ref(false),
  failure = ref(''),
  more = ref(false)
const coords = ref<{ latitude: number; longitude: number }>()
const distance = (n: number) => (n < 1000 ? Math.round(n) + ' 米' : (n / 1000).toFixed(1) + ' 公里')
async function load(append = false) {
  if (busy.value) return
  busy.value = true
  failure.value = ''
  try {
    if (!eid) throw Error('请从品牌入口进入门店列表')
    if (sid) detail.value = await api.directory.detail(eid, sid)
    else {
      const data = await api.directory.list(eid, append ? shops.value.length : 0, coords.value)
      shops.value = append ? [...shops.value, ...data] : data
      more.value = data.length === 50
    }
  } catch (e) {
    failure.value = errorText(e)
  } finally {
    busy.value = false
  }
}
function locate() {
  if (coords.value) {
    coords.value = undefined
    load()
    return
  }
  if (demo) {
    coords.value = { latitude: 29.08, longitude: 119.64 }
    load()
    return
  }
  if (!navigator.geolocation) {
    failure.value = '当前无法获取位置，仍可查看营业门店'
    return
  }
  busy.value = true
  navigator.geolocation.getCurrentPosition(
    ({ coords: { latitude, longitude } }) => {
      coords.value = { latitude, longitude }
      busy.value = false
      load()
    },
    () => {
      busy.value = false
      failure.value = '未取得位置，仍可查看营业门店'
    },
    { timeout: 8000 },
  )
}
onMounted(() => load())
</script>
<template>
  <main class="screen narrow">
    <PageHeader :title="sid ? '门店详情' : '实体门店'" fallback="/stores" />
    <p v-if="failure" role="alert" class="panel failure">
      {{ failure }} <button class="link" @click="load()">重试</button>
    </p>
    <template v-if="sid">
      <section v-if="detail" class="panel stack">
        <img v-if="detail.store.image_path" :src="detail.store.image_path" alt="门店标志" />
        <span class="muted">{{ detail.store.subbranch_brand }}</span>
        <h2>{{ detail.store.subbranch_name }}</h2>
        <div class="row"><MapPin :size="17" />{{ detail.store.subbranch_address }}</div>
        <p>{{ detail.store.subbranch_description }}</p>
        <a v-if="!demo" class="button" :href="shopLink(sid)">进入本店</a>
        <template v-if="detail.guidelist.length"
          ><h3>本店导购</h3>
          <div class="split" v-for="g in detail.guidelist" :key="g.guide_id">
            {{ g.guide_name || g.nickname
            }}<span v-if="detail.myguide.includes(g.guide_id)" class="accent">我的导购</span>
          </div></template
        >
      </section>
      <RouterLink class="button outline" :to="{ path: '/stores', query: { eid } }"
        >查看所有店铺</RouterLink
      >
    </template>
    <template v-else>
      <div class="panel split">
        <a v-if="!demo" class="link" :href="shopLink('online')">进入云总店</a>
        <span class="muted">{{ coords ? '按距离排序' : '营业门店' }}</span>
        <button type="button" class="link row" :disabled="busy" @click="locate">
          <Navigation :size="14" />{{ coords ? '取消定位' : demo ? '使用金华示例位置' : '使用当前位置' }}
        </button>
      </div>
      <RouterLink
        class="panel row shop"
        v-for="s in shops"
        :key="s.subbranch_id"
        :to="{ path: '/stores/' + encodeURIComponent(s.subbranch_id), query: { eid } }"
      >
        <img v-if="s.image_path" :src="s.image_path" alt="" />
        <div class="stretch">
          <b>{{ s.subbranch_name }}</b>
          <p class="muted">{{ s.subbranch_address }}</p>
          <span class="accent" v-if="s.distance != null">{{ distance(s.distance) }}</span>
        </div>
        <ChevronRight :size="16"
      /></RouterLink>
      <p v-if="!busy && !failure && !shops.length" class="panel">暂无营业门店</p>
      <button v-if="more" class="button outline" :disabled="busy" @click="load(true)">加载更多</button>
    </template>
    <p v-if="busy" class="panel muted">正在加载门店信息…</p>
  </main>
</template>
<style scoped>
.shop {
  padding: 20px 16px;
  gap: 14px;
}
img {
  width: 100%;
  max-height: 235px;
  object-fit: contain;
}
.shop img {
  width: 64px;
  height: 64px;
  object-fit: cover;
  border-radius: 8px;
}
h2 {
  font-size: 24px;
  letter-spacing: 1px;
}
h3 {
  border-top: 1px solid var(--rule);
  padding-top: 18px;
}
p {
  white-space: pre-line;
  overflow-wrap: anywhere;
  margin: 5px 0;
  line-height: 1.65;
}
</style>
