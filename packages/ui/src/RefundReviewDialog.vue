<script setup lang="ts">
import { ref, computed } from 'vue'
import type { Sale, AftercareSource } from './officeAftercare'
import type { MerchantApi, Order, RefundReview } from '@weact/api'
import { orderCurrency as money, failureText, orderState } from './OrderList'

const { api, order, decision, source } = defineProps<{
  api: MerchantApi
  order: Sale
  source: AftercareSource
  decision: RefundReview['decision']
}>()
const emit = defineEmits<{
  submitted: [message: string]
  close: []
  saved: [order: Order]
  refresh: []
}>()
const approve = decision === 'approve'
const demo = !source.remote
const balance = order.balance
const requiresReceipt = computed(() =>
  balance
    ? balance.requiresReceipt && Number(amount.value) === balance.remaining
    : approve && order.refund.previousStatus !== 'paid',
)
const received = ref(false)
const amount = ref((balance?.remaining ?? order.paidAmount).toFixed(2))
const reason = ref('')
const error = ref('')
const saving = ref(false)
const stale = ref(false)

async function decide(action: 'approve' | 'finish' | 'reject') {
  if (!balance || saving.value || stale.value || balance.pending > 0) return
  error.value = ''
  if (action === 'approve') {
    if (
      !/^\d+(\.\d{1,2})?$/.test(amount.value.trim()) ||
      Number(amount.value) <= 0 ||
      Number(amount.value) > balance.remaining
    ) {
      error.value = '请填写可退余额内的金额，精确到分'
      return
    }
    if (requiresReceipt.value && !received.value) {
      error.value = '请先确认已验收全部退回的商品'
      return
    }
  }
  if (action === 'reject' && !reason.value.trim()) {
    error.value = '请填写驳回原因'
    return
  }
  const prompt = {
    approve: '确认按原交易申请退款 ' + money(Number(amount.value)) + '？',
    reject: '确认驳回并恢复原订单履约？',
    finish: '确认已与顾客协商仅退差价？将继续履约，不退库存和权益。',
  }[action]
  if (!window.confirm(order.number + ' · ' + prompt)) return
  saving.value = true
  try {
    emit('submitted', await source.submit(order, action, amount.value, received.value, reason.value))
  } catch (e) {
    error.value = failureText(e)
    stale.value = true
  } finally {
    saving.value = false
  }
}

async function submit() {
  if (source.remote) return decide('approve')
  if (saving.value || stale.value) return
  const version = order.version
  let data: RefundReview
  if (approve) {
    const value = Number(amount.value)
    if (!/^\d+(\.\d{1,2})?$/.test(amount.value.trim()) || value <= 0 || value > order.paidAmount) {
      error.value = '退款金额应大于 0 且不超过实付金额，最多两位小数'
      return
    }
    if (requiresReceipt.value && !received.value) {
      error.value = '请先确认已验收全部退回的商品'
      return
    }
    data = {
      version,
      decision: 'approve',
      amount: value,
      ...(requiresReceipt.value ? { received: true as const } : {}),
    }
  } else {
    if (!reason.value.trim()) {
      error.value = '请填写驳回原因'
      return
    }
    data = { version, decision: 'reject', reason: reason.value.trim() }
  }
  saving.value = true
  error.value = ''
  try {
    const result = await api.reviewRefund(order.id, data)
    if (
      result.id !== order.id ||
      result.storeId !== order.storeId ||
      result.refund?.status !== (approve ? 'refunded' : 'rejected')
    )
      throw new Error('请刷新核对最新审核结果')
    emit('saved', result)
  } catch (e) {
    error.value = failureText(e)
    stale.value = true
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <el-dialog
    :model-value="true"
    :title="balance ? '退款审核' : approve ? '同意退款' : '驳回申请'"
    width="490px"
    append-to-body
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    @close="emit('close')"
  >
    <section>
      <b>{{ order.number }} · {{ order.storeName }}</b>
      <p>
        {{ order.summary ? '' : order.refund.source === 'customer' ? '顾客' : '商家' }}申请 ·
        {{ order.refund.reason }}
      </p>
      <p>实付 {{ money(order.paidAmount) }}　运费 {{ money(order.freight) }}</p>
    </section>
    <template v-if="balance">
      <p v-if="balance.reminded">顾客已等待满 72 小时并提交催办，请尽快处理。</p>
      <p>已退 {{ money(balance.refunded) }}　可退 {{ money(balance.remaining) }}</p>
      <p v-if="balance.pending > 0">
        渠道处理中 {{ money(balance.pending) }}，请刷新后查看进度，勿重复审批。
      </p>
    </template>
    <el-form
      v-if="!balance || !balance.pending"
      label-position="top"
      :disabled="saving || stale"
      @submit.prevent="submit"
    >
      <template v-if="approve">
        <el-form-item label="退款金额（元）" required>
          <el-input
            v-model="amount"
            aria-label="退款金额（元）"
            inputmode="decimal"
            maxlength="18"
            placeholder="填写协商后的退款金额"
          />
        </el-form-item>
        <p v-if="balance">部分退款经渠道确认后可继续退款或完成退差价，全部退清后再回补库存与权益。</p>
        <p v-else>
          即使只退部分金额，也会关闭整笔订单并回补全部商品库存。请与顾客确认运费和退款金额。{{
            order.coupon ? '已用券不自动退还。' : ''
          }}
        </p>
        <el-checkbox v-if="requiresReceipt" v-model="received" :aria-required="true">
          已验收整单退回的商品，确认可入库
        </el-checkbox>
        <p v-if="demo" class="note">当前为模拟退款，不会发生真实资金变动。</p>
      </template>
      <template v-if="!approve || (balance && !balance.differenceAllowed)">
        <el-form-item label="驳回原因" required>
          <el-input
            v-model="reason"
            aria-label="驳回原因"
            type="textarea"
            :rows="3"
            :maxlength="balance ? 300 : 200"
            show-word-limit
            placeholder="请说明原因，顾客可见"
          />
        </el-form-item>
        <p>
          驳回后订单将恢复为「{{
            orderState({ ...order, status: order.refund.previousStatus })
          }}」，库存保持不变。
        </p>
      </template>
    </el-form>
    <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" />
    <template #footer>
      <el-button :disabled="saving" @click="emit('close')">取消</el-button>
      <el-button v-if="stale" type="primary" @click="emit('refresh')">刷新退款记录</el-button>
      <template v-else-if="balance">
        <template v-if="!balance.pending">
          <el-button v-if="balance.differenceAllowed" :disabled="saving" @click="decide('finish')"
            >完成退差价，恢复履约</el-button
          >
          <el-button
            v-else
            type="danger"
            plain
            :disabled="saving || !reason.trim()"
            @click="decide('reject')"
            >驳回申请</el-button
          >
          <el-button
            type="primary"
            :disabled="saving || balance.remaining <= 0"
            @click="decide('approve')"
            >提交原路退款</el-button
          >
        </template>
      </template>
      <el-button v-else :type="approve ? 'primary' : 'danger'" :loading="saving" @click="submit">
        {{ approve ? (demo ? '确认模拟退款' : '确认退款') : '确认驳回' }}
      </el-button>
    </template>
  </el-dialog>
</template>
<style scoped>
section {
  padding: 14px 16px;
  border-radius: 10px;
  background: var(--soft);
  color: var(--shade);
  margin-bottom: 18px;
}
p {
  line-height: 1.65;
  overflow-wrap: anywhere;
  margin-top: 6px;
}
.note {
  color: var(--accent);
}
.el-alert {
  margin-top: 12px;
}
</style>
