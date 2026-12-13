<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RefreshCw, Star } from '@lucide/vue'
import type { Review } from '@weact/api'
import { api } from './shop'
import { errorText } from './format'
import ReviewEntry from './ReviewEntry.vue'

const { kind, targetId, storeId, storeName } = defineProps<{
  kind: Review['kind']
  targetId: string
  storeId: string
  storeName: string
}>()
const rows = ref<Review[]>([])
const limit = ref(2)
const busy = ref(false)
const failure = ref('')
const title = computed(() => (kind === 'guide' ? '服务评价' : '商品评价'))
const average = computed(() =>
  rows.value.length ? (rows.value.reduce((n, r) => n + r.stars, 0) / rows.value.length).toFixed(1) : '',
)
let revision = 0
async function load() {
  const request = ++revision
  failure.value = ''
  busy.value = true
  limit.value = 2
  rows.value = []
  try {
    const data =
      kind === 'guide'
        ? await api.guideReviews(storeId, targetId)
        : await api.productReviews(storeId, targetId)
    if (request === revision)
      rows.value = data.filter(
        (r) => r.storeId === storeId && r.kind === kind && r.targetId === targetId,
      )
  } catch (e) {
    if (request === revision) failure.value = errorText(e)
  } finally {
    if (request === revision) busy.value = false
  }
}
watch(() => [storeId, kind, targetId], load, { immediate: true })
</script>
<template>
  <section :aria-label="title" class="feed" :class="kind">
    <header class="split">
      <div>
        <h2 class="display">{{ title }}</h2>
        <span class="muted"
          >{{ storeName }}<template v-if="!busy && !failure"> · {{ rows.length }} 条</template></span
        >
      </div>
      <div class="row">
        <span v-if="average" class="row rating"
          ><Star :size="16" fill="currentColor" />{{ average }}<small>/ 5</small></span
        >
        <button class="icon" :aria-label="'刷新' + title" :disabled="busy" @click="load">
          <RefreshCw :size="16" />
        </button>
      </div>
    </header>
    <p v-if="busy" class="muted" role="status">加载中…</p>
    <p v-else-if="failure" class="failure" role="alert">
      {{ failure }} <button class="link" @click="load">重试</button>
    </p>
    <p v-else-if="!rows.length" class="muted">本店暂无{{ title }}</p>
    <template v-else>
      <ReviewEntry v-for="row in rows.slice(0, limit)" :key="row.id" :row="row" />
      <button v-if="rows.length > limit" class="link more" @click="limit += 5">
        查看更多评价（剩余 {{ rows.length - limit }} 条）
      </button>
    </template>
  </section>
</template>
<style scoped>
.feed.product {
  max-width: 800px;
  margin: auto;
  padding: 23px var(--edge) 10px;
  border-top: 7px solid var(--oat);
}
.feed.guide {
  margin-top: 12px;
}
.feed header {
  margin-bottom: 13px;
}
.feed h2.display {
  margin: 0 0 5px;
  font-size: 19px;
}
.feed.guide h2.display {
  font: 500 15px/1.5 var(--sans);
}
.rating {
  gap: 5px;
  color: var(--accent);
  font-size: 19px;
}
.rating small {
  font-size: 12px;
  color: var(--muted);
}
.icon {
  margin-right: -10px;
  color: var(--muted);
}
.feed > p {
  margin-bottom: 12px;
}
.more {
  display: flex;
  margin: auto;
}
</style>
