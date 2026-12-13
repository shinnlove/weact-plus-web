<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown } from '@lucide/vue'
import type { CouponOffer, CouponTicket } from '@weact/api'
import { useShop } from './shop'
import { money, time } from './format'

const { campaign, ticket } = defineProps<{ campaign: CouponOffer; ticket?: CouponTicket }>()
const shop = useShop()
const open = ref(false)
const channel = { online: '仅限线上', offline: '仅限到店', both: '线上及到店' }
function storeName(id: string) {
  return shop.stores.find((s) => s.id === id)?.name || id
}
const stores = computed(() =>
  campaign.ownStoreOnly
    ? '仅限' + storeName(ticket?.storeId || shop.storeId)
    : campaign.storeIds.map(storeName).join('、') || '所有门店',
)
const products = computed(
  () => campaign.productIds.map((id) => shop.catalog.get(id)?.name || id).join('、') || '全场商品',
)
</script>
<template>
  <article class="coupon" :class="{ past: ticket && ['used', 'expired'].includes(ticket.status) }">
    <div class="face">
      <div class="amount">
        <strong>{{ campaign.kind === 'cash' ? money(campaign.value) : campaign.value + ' 折' }}</strong>
        <span>{{ campaign.threshold ? '满 ' + money(campaign.threshold) + ' 可用' : '无门槛' }}</span>
      </div>
      <div class="label">
        <h3>{{ campaign.name }}</h3>
        <p>{{ channel[campaign.channel] }} · {{ stores }}</p>
        <p>{{ time(campaign.endsAt) }} 前使用</p>
      </div>
    </div>
    <div class="actions split">
      <button type="button" class="link" :aria-expanded="open" @click="open = !open">
        使用说明<ChevronDown :size="14" />
      </button>
      <div class="row"><slot /></div>
    </div>
    <section v-if="open" class="muted rules">
      <p>有效期　{{ time(campaign.startsAt) }} 起，{{ time(campaign.endsAt) }} 前</p>
      <p>适用商品　{{ products }}{{ campaign.originalOnly ? '（仅正价商品）' : '' }}</p>
      <p>仅适用商品计入门槛和抵扣，运费不参与。每人限领一次，每单限用一张，退款后不自动返券。</p>
      <p v-if="ticket">领取于 {{ storeName(ticket.storeId) }} · {{ time(ticket.claimedAt) }}</p>
      <p v-if="ticket?.usedAt">
        使用于 {{ ticket.usedStoreId ? storeName(ticket.usedStoreId) : '' }} · {{ time(ticket.usedAt) }}
      </p>
    </section>
  </article>
</template>
<style scoped>
.coupon {
  color: var(--accent);
  background: linear-gradient(115deg, #f4ebdb, #fcf8f0 80%);
  border: 1px solid #ebdfcd;
  border-radius: 5px;
  overflow-wrap: anywhere;
  min-width: 0;
}
.past {
  filter: grayscale(1);
  color: var(--muted);
}
.face {
  display: grid;
  grid-template-columns: minmax(31%, auto) 1fr;
  margin: 0 13px;
  padding: 18px 0;
  align-items: center;
  border-bottom: 1px dashed #a58b6c66;
}
.amount {
  display: grid;
  text-align: center;
  gap: 5px;
  padding-right: 12px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.amount strong {
  font: 500 clamp(22px, 6.6vw, 32px)/1.25 var(--serif);
}
.label {
  padding-left: 14px;
  border-left: 1px solid #a58b6c60;
  color: #71573e;
  line-height: 1.6;
  font-size: 12px;
}
.label h3 {
  color: var(--ink);
  font-size: 16px;
  margin-bottom: 4px;
}
.actions {
  padding: 9px 13px;
}
.actions .link {
  font-size: 12px;
  color: #725d46;
  flex: none;
}
[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
.actions .row {
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 13px;
}
.actions :deep(.button) {
  padding-inline: 12px;
}
.rules {
  color: #6d5948;
  padding: 0 13px 14px;
}
.rules p + p {
  margin-top: 5px;
}
</style>
