<script setup lang="ts">
import { ref } from 'vue'
import type { MerchantApi, Order, Refund, RefundReview } from '@weact/api'
import { orderCurrency as money, failureText, orderState } from './OrderList'

const { api, order, decision } = defineProps<{
  api: MerchantApi
  order: Order & { refund: Refund }
  decision: RefundReview['decision']
}>()
const emit = defineEmits<{ close: []; saved: [order: Order]; refresh: [] }>()
const approve = decision === 'approve'
const demo = __WEACT_BACKEND__ !== 'api'
const requiresReceipt = approve && order.refund.previousStatus !== 'paid'
const received = ref(false)
const amount = ref(order.paidAmount.toFixed(2))
const reason = ref('')
const error = ref('')
const saving = ref(false)
const stale = ref(false)

async function submit() {
  if (saving.value || stale.value) return
  const version = order.version
  let data: RefundReview
  if (approve) {
    const value = Number(amount.value)
    if (!/^\d+(\.\d{1,2})?$/.test(amount.value.trim()) || value <= 0 || value > order.paidAmount) {
      error.value = '退款金额应大于 0 且不超过实付金额，最多两位小数'
      return
    }
    if (requiresReceipt && !received.value) {
      error.value = '请先确认已验收全部退回的商品'
      return
    }
    data = {
      version,
      decision: 'approve',
      amount: value,
      ...(requiresReceipt ? { received: true as const } : {}),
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
    :title="approve ? '同意退款' : '驳回申请'"
    width="490px"
    append-to-body
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    @close="emit('close')"
  >
    <section>
      <b>{{ order.number }} · {{ order.storeName }}</b>
      <p>{{ order.refund.source === 'customer' ? '顾客' : '商家' }}申请 · {{ order.refund.reason }}</p>
      <p>实付 {{ money(order.paidAmount) }}　运费 {{ money(order.freight) }}</p>
    </section>
    <el-form label-position="top" :disabled="saving || stale" @submit.prevent="submit">
      <template v-if="approve">
        <el-form-item label="退款金额（元）" required>
          <el-input
            v-model="amount"
            inputmode="decimal"
            maxlength="18"
            placeholder="填写协商后的退款金额"
          />
        </el-form-item>
        <p>
          即使只退部分金额，也会关闭整笔订单并回补全部商品库存。请与顾客确认运费和退款金额。{{
            order.coupon ? '已用券不自动退还。' : ''
          }}
        </p>
        <el-checkbox v-if="requiresReceipt" v-model="received">
          已验收整单退回的商品，确认可入库
        </el-checkbox>
        <p v-if="demo" class="note">当前为模拟退款，不会发生真实资金变动。</p>
      </template>
      <template v-else>
        <el-form-item label="驳回原因" required>
          <el-input
            v-model="reason"
            type="textarea"
            :rows="3"
            maxlength="200"
            show-word-limit
            placeholder="请说明原因，顾客可见"
          />
        </el-form-item>
        <p>
          订单将恢复为「{{
            orderState({ ...order, status: order.refund.previousStatus })
          }}」，库存保持不变。
        </p>
      </template>
    </el-form>
    <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" />
    <template #footer>
      <el-button :disabled="saving" @click="emit('close')">取消</el-button>
      <el-button v-if="stale" type="primary" @click="emit('refresh')">刷新退款记录</el-button>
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
