<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Clock3, RotateCcw, X } from '@lucide/vue'
import { Popup as VanPopup, showConfirmDialog, showToast } from 'vant'
import type { MallOrder } from '@weact/api'
import { api, demo, useShop } from './shop'
import { errorText, money, time } from './format'

const props = defineProps<{ order: MallOrder; busy: boolean }>()
const emit = defineEmits<{ saved: [order: MallOrder]; refresh: []; saving: [busy: boolean] }>()
const shop = useShop()
const open = ref(false)
const reason = ref('')
const error = ref('')
const refund = computed(() => props.order.refund)
const now = ref(Date.now())
const signed = computed(() => Date.parse(props.order.signedAt ?? ''))
const expires = computed(() => signed.value + 7 * 24 * 60 * 60 * 1000)
const signedValid = computed(() => now.value >= signed.value)
const deadline = (at: number) => new Date(at).toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' })
const eligible = computed(
  () =>
    ['paid', 'shipped'].includes(props.order.status) ||
    (props.order.status === 'completed' && signedValid.value && now.value <= expires.value),
)
const claimTime = computed(() =>
  refund.value?.status === 'pending' && refund.value.source === 'customer' && refund.value.claimableAt
    ? Date.parse(refund.value.claimableAt)
    : NaN,
)
// 只在按钮状态切换时唤醒页面。实际资格仍由请求端按最新订单和服务器时钟复核。
watch(
  [expires, claimTime],
  ([end, claim], _, onCleanup) => {
    now.value = Date.now()
    const timers = [signed.value, end + 1, claim]
      .filter((t) => t > now.value && t - now.value <= 2_147_483_647)
      .map((t) =>
        window.setTimeout(() => {
          now.value = Date.now()
        }, t - now.value),
      )
    onCleanup(() => timers.forEach((timer) => clearTimeout(timer)))
  },
  { immediate: true },
)
function begin() {
  error.value = ''
  reason.value = ''
  open.value = true
}
async function submit(claim: boolean) {
  if (props.busy) return
  error.value = ''
  if (!claim && !reason.value.trim()) {
    error.value = '请填写退款原因'
    return
  }
  const { id, version, paidAmount } = props.order
  emit('saving', true)
  try {
    if (claim) {
      if (!(now.value >= claimTime.value)) return
      try {
        await showConfirmDialog({
          title: demo ? '申领退款' : '催办退款申请',
          message: demo
            ? '将关闭整笔订单，模拟退回 ' +
              money(paidAmount) +
              '。' +
              (props.order.coupon ? '已用券不自动退还。' : '') +
              '不会发生真实资金变动。'
            : '申请已满 72 小时。催办后仍需商家审核，催办不会直接退款。',
          confirmButtonText: demo ? '确认申领' : '确认催办',
        })
      } catch {
        return
      }
    }
    const saved = claim
      ? await api.claimRefund(id, version)
      : await api.applyRefund(id, { version, reason: reason.value.trim() })
    open.value = false
    emit('saved', saved)
    showToast(claim ? (demo ? '模拟退款成功' : '已催办退款申请') : '已提交退款申请')
    if (saved.refund?.restocked) void shop.refresh().catch(() => showToast('库存暂未刷新'))
  } catch (e) {
    if (!claim && (e as { status?: number })?.status !== 409) {
      error.value = errorText(e)
    } else {
      showToast(errorText(e))
      open.value = false
      emit('refresh')
    }
  } finally {
    emit('saving', false)
  }
}
</script>

<template>
  <section v-if="refund || eligible || order.status === 'completed'" class="panel stack refund">
    <header class="split">
      <strong class="row"><RotateCcw :size="16" />订单售后</strong>
      <button v-if="eligible" class="button small outline" :disabled="busy" @click="begin">
        {{ refund?.status === 'rejected' ? '重新申请退款' : '申请退款' }}
      </button>
      <span v-else-if="refund?.status === 'refunded'" class="accent">
        {{ demo ? '模拟退款' : '退款金额' }} {{ money(refund.amount ?? order.paidAmount) }}
      </span>
    </header>
    <template v-if="refund">
      <div class="record">
        <div class="split">
          <b>{{ refund.source === 'customer' ? '您提交了退款申请' : '商家发起退单' }}</b>
          <time v-if="refund.appliedAt" class="muted">{{ time(refund.appliedAt) }}</time>
        </div>
        <p class="muted">{{ refund.reason }}</p>
      </div>
      <div v-if="refund.status !== 'pending'" class="record">
        <div class="split">
          <b>{{
            refund.status === 'rejected'
              ? '退款申请未通过'
              : refund.resolution === 'timeout'
                ? '已自行申领退款'
                : '商家已同意退款'
          }}</b>
          <time v-if="refund.resolvedAt" class="muted">{{ time(refund.resolvedAt) }}</time>
        </div>
        <p v-if="refund.status === 'rejected'" class="muted">{{ refund.rejectionReason }}</p>
        <p v-else-if="!demo" class="muted">
          <template v-if="order.status === 'refunded'">整笔订单已关闭。</template>
          <template v-else>累计退差价 {{ money(refund.amount || 0) }}，原订单继续履约。</template>
          全额退款确认并完成权益回补后返券，部分退款不返券。
        </p>
        <p v-else class="muted">
          整笔订单已关闭。{{ order.coupon ? '已用券不自动退还。' : ''
          }}{{ demo ? '本次为模拟退款。' : '' }}
          <template v-if="refund.previousStatus === 'completed' && order.rewardPoints">
            该订单获得的 {{ order.rewardPoints }} 积分已冲回。
          </template>
        </p>
      </div>
      <template v-else-if="Number.isFinite(claimTime)">
        <p class="row muted">
          <Clock3 :size="16" />
          <span v-if="now < claimTime"
            >等待商家审核。申请满 72 小时仍未处理，可于 {{ deadline(claimTime) }} 起{{
              demo ? '申领退款' : '催办'
            }}。</span
          >
          <span v-else
            >商家已满 72 小时未处理，{{ demo ? '您可申领全额退款。' : '可以催办，仍须商家审核。' }}</span
          >
        </p>
        <button v-if="now >= claimTime" class="button" :disabled="busy" @click="submit(true)">
          {{ demo ? '申领退款' : '催办退款' }}
        </button>
      </template>
      <p v-else class="muted">
        {{ !demo && refund.source === 'customer' ? '已催办。' : '' }}等待商家审核，处理结果将在这里更新。
      </p>
    </template>
    <p v-if="order.status === 'completed'" class="muted">
      {{
        !signedValid
          ? '请联系门店核对签收时间。'
          : eligible
            ? '签收后 7 天内可申请，截止 ' + deadline(expires)
            : '签收已超过 7 天，退款申请期已结束。'
      }}
    </p>
  </section>
  <VanPopup
    :show="open"
    position="bottom"
    class="sheet"
    :close-on-click-overlay="!busy"
    @close="open = false"
  >
    <header class="sheet-head split">
      <h2>申请退款</h2>
      <button aria-label="关闭" class="icon" :disabled="busy" @click="open = false">
        <X :size="21" />
      </button>
    </header>
    <form class="stack" @submit.prevent="submit(false)">
      <div class="split">
        <span>{{ order.storeName }} · 实付</span>
        <strong class="accent">{{ money(order.paidAmount) }}</strong>
      </div>
      <p class="muted">
        此申请涉及整笔订单。请与商家协商退款金额{{ order.status !== 'paid' ? '及退货方式' : '' }}。
        <template v-if="demo"
          >{{ order.coupon ? '已用券不自动退还。' : '' }}演示环境仅模拟退款。</template
        >
        <template v-else>商家可审批退差价。全额退款确认并完成权益回补后返券，部分退款不返券。</template>
      </p>
      <label>
        <span class="split"
          >退款原因<small class="muted">{{ reason.length }} / 200</small></span
        >
        <textarea
          v-model="reason"
          :disabled="busy"
          aria-label="退款原因"
          placeholder="请说明退款原因"
          maxlength="200"
          rows="4"
        />
      </label>
      <p v-if="error" role="alert" class="failure">{{ error }}</p>
      <button class="button" :disabled="busy" type="submit">
        {{ busy ? '提交中…' : '提交退款申请' }}
      </button>
    </form>
  </VanPopup>
</template>

<style scoped>
.refund {
  overflow-wrap: anywhere;
}
.record {
  border-left: 2px solid var(--muted-gold);
  padding-left: 12px;
}
.record b {
  font-size: 13px;
}
.record p {
  margin-top: 5px;
  white-space: pre-wrap;
}
time {
  white-space: nowrap;
}
textarea {
  display: block;
  width: 100%;
  border: 1px solid var(--rule);
  border-radius: 4px;
  padding: 12px;
  resize: vertical;
  font-size: 16px;
  margin-top: 8px;
  color: var(--ink);
}
</style>
