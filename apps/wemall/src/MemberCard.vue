<script setup lang="ts">
import { computed } from 'vue'
import { ChevronRight } from '@lucide/vue'
import type { MemberCenter } from '@weact/api'

const { center, compact } = defineProps<{ center: MemberCenter; compact?: boolean }>()
const member = computed(() => center.member)
const program = computed(() => center.program)
</script>
<template>
  <div
    class="member-card"
    :class="program.theme"
    :style="
      program.cover
        ? {
            backgroundImage: 'linear-gradient(90deg,#0009,#0003),url(' + program.cover + ')',
            backgroundSize: 'cover',
          }
        : {}
    "
  >
    <svg viewBox="0 0 380 185" preserveAspectRatio="none" aria-hidden="true">
      <path
        v-for="i in 17"
        :key="i"
        :d="
          'M 10 ' +
          (215 + i * 2) +
          ' Q 232 ' +
          (83 + i * 7) +
          ' 282 ' +
          (38 + i * 4) +
          ' T 405 ' +
          (-28 + i * 5)
        "
      />
    </svg>
    <div class="split">
      <div class="kicker">{{ member.cardNumber ? 'SUCHUAN' : '可用积分' }}</div>
      <span class="tier">{{ member.enabled ? member.levelName : '会员已停用' }}</span>
    </div>
    <h2>{{ program.cardName }}</h2>
    <div v-if="member.cardNumber" class="number">
      {{ compact ? '•••• ' + member.cardNumber.slice(-4) : member.cardNumber }}
    </div>
    <div class="split balance">
      <span
        ><strong>{{ member.points }}</strong> 积分</span
      >
      <span v-if="compact" class="row">积分明细<ChevronRight :size="14" /></span>
      <span v-else class="clamp">{{ member.nickname || member.name }}</span>
    </div>
  </div>
</template>
<style scoped>
.member-card {
  position: relative;
  isolation: isolate;
  padding: 18px 22px;
  color: #ffefcf;
  border-radius: 10px;
  background: linear-gradient(128deg, #302d2a, #56514c);
  overflow-wrap: anywhere;
  line-height: 1.5;
  font-size: 13px;
  box-shadow: 0 6px 16px #553f2c13;
}
.gold {
  color: #4e331f;
  background: linear-gradient(124deg, #f7e6ca, #d5af80);
}
.jade {
  color: #f9ebd2;
  background: linear-gradient(124deg, #173c36, #44645d);
}
svg[viewBox='0 0 380 185'] {
  position: absolute;
  inset: 0;
  z-index: -1;
  height: 100%;
  width: 100%;
  fill: none;
  stroke: currentColor;
  stroke-width: 0.65;
  opacity: 0.22;
}
.kicker {
  font-size: 11px;
  letter-spacing: 0.29em;
}
.tier {
  border: 1px solid currentColor;
  border-radius: 18px;
  padding: 1px 10px;
  font-size: 12px;
}
h2 {
  margin: 7px 0 4px;
  font: 500 22px/1.4 var(--serif);
  letter-spacing: 0.08em;
}
.number {
  letter-spacing: 0.18em;
  font-size: 12px;
}
.balance {
  margin-top: 16px;
  align-items: baseline;
}
.balance .row {
  gap: 3px;
}
.balance strong {
  font: 500 28px/1.2 var(--serif);
  font-variant-numeric: tabular-nums;
}
.balance > span:first-child {
  flex: none;
}
</style>
