<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RefreshCw, UserRound } from '@lucide/vue'
import type { MallGuide, Store } from '@weact/api'
import { api, demo, useShop } from './shop'
import { errorText, time } from './format'
import GuidePicker from './GuidePicker.vue'
import PageHeader from './PageHeader.vue'
import Notice from './Notice.vue'
import ReviewFeed from './ReviewFeed.vue'

const shop = useShop()
const online = ['online', 'cloud'].includes(shop.storeId)
const stores = shop.stores
  .filter((s) => !['online', 'cloud'].includes(s.id))
  .sort((a, b) => Number(b.id === shop.storeId) - Number(a.id === shop.storeId))
const scannedId = demo ? '' : new URLSearchParams(location.search).get('gid') || ''
const card = ref<MallGuide>()
const selected = ref<Store>()
const expanded = ref('')
const bindings = ref<Record<string, MallGuide | undefined>>({})
const loading = ref(false)
const failure = ref('')
function update(store: Store, rows: MallGuide[]) {
  if (expanded.value === store.id) expanded.value = ''
  if (store.id === shop.storeId)
    card.value = rows.find((g) => g.id === scannedId && g.storeId === store.id)
  bindings.value[store.id] = rows.find((g) => g.selected && g.storeId === store.id)
}
async function reload() {
  if (online || loading.value) return
  loading.value = true
  failure.value = ''
  try {
    const results = await Promise.all(stores.map((s) => api.guides(s.id)))
    stores.forEach((s, i) => {
      update(s, results[i])
      shop.syncGuides(s.id, results[i])
    })
  } catch (e) {
    failure.value = errorText(e)
  } finally {
    loading.value = false
  }
}
onMounted(reload)
</script>
<template>
  <main v-if="online" class="screen narrow">
    <PageHeader title="门店服务" fallback="/me" />
    <Notice title="当前为线上云总店" hint="切换到实体门店后可查看本店服务。">
      <button class="button" @click="shop.sheet = 'store'">切换门店</button>
    </Notice>
  </main>
  <main v-else class="screen narrow">
    <PageHeader title="我的导购" fallback="/me">
      <button class="icon" aria-label="刷新我的导购" :disabled="loading" @click="reload">
        <RefreshCw :size="18" />
      </button>
    </PageHeader>
    <Notice v-if="loading || failure" :busy="loading" title="导购暂时无法加载" :hint="failure">
      <button class="button outline" @click="reload">重新加载</button>
    </Notice>
    <template v-else>
      <section v-if="scannedId" class="panel">
        <template v-if="card">
          <h2>导购名片 · {{ card.name }}</h2>
          <p>{{ card.introduction }}</p>
          <button
            class="button"
            v-if="!card.selected"
            @click="selected = stores.find((s) => s.id === shop.storeId)"
          >
            查看并确认导购
          </button>
          <p v-else class="accent">已是你的本店导购</p>
        </template>
        <p v-else role="alert">该名片已失效或不属于本店，请重新选择在职导购。</p>
      </section>
      <p class="note muted">每家门店可选一位专属导购，更换后不影响历史订单。</p>
      <article v-for="store in stores" :key="store.id" class="panel">
        <div class="split">
          <h2>{{ store.name }} <small v-if="store.id === shop.storeId">当前门店</small></h2>
          <button class="button outline small" @click="selected = store">
            {{ bindings[store.id] ? '更换导购' : '选择导购' }}
          </button>
        </div>
        <div class="row detail" v-if="bindings[store.id]">
          <UserRound :size="22" />
          <div class="stretch">
            <h3>
              {{ bindings[store.id]?.name }}
              <small v-if="demo">{{ bindings[store.id]?.level }} · {{ bindings[store.id]?.role }}</small>
            </h3>
            <p class="muted">{{ bindings[store.id]?.introduction }}</p>
            <p v-if="bindings[store.id]?.selectedAt" class="muted">
              选择于 {{ time(bindings[store.id]!.selectedAt!) }}
            </p>
            <button
              class="link"
              :aria-expanded="expanded === store.id"
              @click="expanded = expanded === store.id ? '' : store.id"
            >
              {{ expanded === store.id ? '收起服务评价' : '查看服务评价' }}
            </button>
          </div>
        </div>
        <p v-else class="muted">暂无专属导购</p>
        <ReviewFeed
          v-if="expanded === store.id && bindings[store.id]"
          kind="guide"
          :store-id="store.id"
          :store-name="store.name"
          :target-id="bindings[store.id]!.id"
        />
      </article>
    </template>
    <GuidePicker
      v-if="selected"
      :store="selected"
      :recommended="card?.id"
      @saved="update(selected!, $event)"
      @close="selected = undefined"
    />
  </main>
</template>
<style scoped>
.note {
  padding: 15px var(--edge);
  background: var(--oat);
}
.panel {
  overflow-wrap: anywhere;
}
.panel .split {
  margin-bottom: 16px;
}
.panel h2 {
  margin: 0;
}
small {
  font-size: 12px;
  color: var(--accent);
  margin-left: 4px;
}
.detail {
  gap: 15px;
}
h3 {
  font-size: 16px;
  margin-bottom: 4px;
}
</style>
