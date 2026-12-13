<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RefreshCw, UserRound } from '@lucide/vue'
import type { MallGuide, Store } from '@weact/api'
import { api, useShop } from './shop'
import { errorText, time } from './format'
import GuidePicker from './GuidePicker.vue'
import PageHeader from './PageHeader.vue'
import Notice from './Notice.vue'

const shop = useShop()
const stores = [...shop.stores].sort(
  (a, b) => Number(b.id === shop.storeId) - Number(a.id === shop.storeId),
)
const selected = ref<Store>()
const bindings = ref<Record<string, MallGuide | undefined>>({})
const loading = ref(false)
const failure = ref('')
function update(store: Store, rows: MallGuide[]) {
  bindings.value[store.id] = rows.find((g) => g.selected && g.storeId === store.id)
}
async function reload() {
  if (loading.value) return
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
  <main class="screen narrow">
    <PageHeader title="我的导购" fallback="/me">
      <button class="icon" aria-label="刷新我的导购" :disabled="loading" @click="reload">
        <RefreshCw :size="18" />
      </button>
    </PageHeader>
    <Notice v-if="loading || failure" :busy="loading" title="导购暂时无法加载" :hint="failure">
      <button class="button outline" @click="reload">重新加载</button>
    </Notice>
    <template v-else>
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
              <small>{{ bindings[store.id]?.level }} · {{ bindings[store.id]?.role }}</small>
            </h3>
            <p class="muted">{{ bindings[store.id]?.introduction }}</p>
            <p v-if="bindings[store.id]?.selectedAt" class="muted">
              选择于 {{ time(bindings[store.id]!.selectedAt!) }}
            </p>
          </div>
        </div>
        <p v-else class="muted">暂无专属导购</p>
      </article>
    </template>
    <GuidePicker
      v-if="selected"
      :store="selected"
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
