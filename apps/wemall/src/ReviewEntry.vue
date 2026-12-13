<script setup lang="ts">
import { Star } from '@lucide/vue'
import type { Review } from '@weact/api'
import { time } from './format'

defineProps<{ row: Review; personal?: boolean }>()
</script>
<template>
  <div class="entry">
    <div class="split">
      <strong v-if="personal">{{ row.kind === 'guide' ? '导购 · ' : '' }}{{ row.targetName }}</strong>
      <strong v-else>{{ row.anonymous ? '匿名顾客' : row.author }}</strong>
      <span class="stars" role="img" :aria-label="row.stars + ' 星'">
        <Star
          v-for="n in 5"
          :key="n"
          :size="14"
          aria-hidden="true"
          :class="{ filled: n <= row.stars }"
          fill="currentColor"
        />
      </span>
    </div>
    <p>{{ row.content }}</p>
    <time class="muted"
      >{{ time(row.createdAt)
      }}<template v-if="personal"> · {{ row.anonymous ? '匿名顾客' : row.author }}</template></time
    >
    <div v-if="row.reply" class="reply">
      <div class="split">
        <b>商家回复</b>
        <time v-if="row.repliedAt" class="muted">{{ time(row.repliedAt) }}</time>
      </div>
      <p>{{ row.reply }}</p>
    </div>
  </div>
</template>
<style scoped>
.entry {
  padding: 17px 0;
  overflow-wrap: anywhere;
  border-top: 1px solid var(--rule);
}
.stars {
  display: flex;
  gap: 3px;
  color: var(--rule);
}
.stars .filled {
  color: #a16d3a;
}
p {
  white-space: pre-wrap;
  line-height: 1.8;
  margin: 8px 0 5px;
}
.reply {
  background: var(--oat);
  border-radius: 6px;
  font-size: 13px;
  margin-top: 12px;
  padding: 12px 14px;
}
.reply b {
  color: var(--accent);
  font-weight: 500;
}
.reply p {
  margin-bottom: 0;
}
</style>
