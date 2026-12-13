<script setup lang="ts">
import { computed, ref } from 'vue'
import { X } from '@lucide/vue'
import { showToast } from 'vant'
import type { MallSelection } from '@weact/api'
import { money } from './format'
import { useWallet } from './useWallet'
import CouponCard from './CouponCard.vue'
import Notice from './Notice.vue'

const { selection } = defineProps<{ selection: MallSelection }>()
const emit = defineEmits<{ choose: [id: string]; close: [] }>()
const { wallet, options, loading, claiming, failure, refresh, claim } = useWallet(selection)
const offers = computed(() => wallet.value.campaigns.filter((c) => c.channel !== 'offline'))
const tickets = computed(() => {
  const byId = new Map(options.value?.map((o) => [o.id, o]))
  return wallet.value.tickets
    .filter((t) => t.status === 'available')
    .map((ticket) => ({ ticket, option: byId.get(ticket.id) }))
    .sort((a, b) => (b.option?.amount || 0) - (a.option?.amount || 0))
})
const message = ref('')
async function collect(id: string) {
  message.value = ''
  const ticket = await claim(id)
  if (!ticket) return
  const option = options.value?.find((o) => o.id === ticket.id)
  if (option?.amount && !option.unavailable) {
    showToast('已领券，请核对订单金额')
    emit('choose', ticket.id)
  } else {
    message.value = '已加入我的优惠券。' + (option?.unavailable || '本单暂不可用')
  }
}
</script>
<template>
  <header class="sheet-head split">
    <h2>选择优惠券</h2>
    <button type="button" class="icon" aria-label="关闭" @click="emit('close')"><X :size="20" /></button>
  </header>
  <div class="split">
    <span class="muted">每单限用一张，运费不参与</span>
    <button type="button" class="link" @click="emit('choose', '')">不使用优惠券</button>
  </div>
  <Notice v-if="loading || failure" :busy="loading" title="暂时无法查看优惠券" :hint="failure">
    <button type="button" class="button outline" @click="refresh">重新加载</button>
  </Notice>
  <div v-else-if="tickets.length || offers.length" class="stack">
    <p v-if="message" class="accent" role="status">{{ message }}</p>
    <CouponCard
      v-for="{ ticket, option } in tickets"
      :key="ticket.id"
      :campaign="ticket.campaign"
      :ticket="ticket"
    >
      <template v-if="option?.amount && !option.unavailable">
        <span>省 {{ money(option.amount) }}</span>
        <button
          type="button"
          class="button small"
          :disabled="!!claiming"
          @click="emit('choose', ticket.id)"
        >
          {{ selection.couponId === ticket.id ? '已选用' : '使用' }}
        </button>
      </template>
      <span v-else class="muted">{{ option?.unavailable || '暂不可用，请刷新再试' }}</span>
    </CouponCard>
    <h3 v-if="offers.length">本店可领</h3>
    <CouponCard v-for="offer in offers" :key="offer.id" :campaign="offer">
      <button type="button" class="button small" :disabled="!!claiming" @click="collect(offer.id)">
        {{ claiming === offer.id ? '领取中…' : '领取并使用' }}
      </button>
    </CouponCard>
    <p v-if="offers.length" class="muted">未达到使用条件时，领取的券将保留在我的优惠券中。</p>
  </div>
  <Notice v-else title="本单暂无优惠券" hint="已锁定、已使用和过期的券可在我的优惠券查看。" />
</template>
<style scoped>
.sheet-head {
  margin-bottom: 0;
}
.stack {
  margin-top: 10px;
}
h3 {
  font-size: 15px;
  margin-top: 8px;
}
</style>
