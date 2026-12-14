<script setup lang="ts">
import { ref } from 'vue'
import type { MerchantApi, Redemption, RedemptionAction } from '@weact/api'
import CarrierInput from './CarrierInput.vue'
import { failureText } from './OrderList'

const { api, row, action } = defineProps<{
  api: MerchantApi
  row: Redemption
  action: RedemptionAction['type']
}>()
const emit = defineEmits<{ close: []; saved: [row: Redemption]; refresh: [] }>()
const carrier = ref('')
const tracking = ref('')
const reason = ref('')
const error = ref('')
const saving = ref(false)
const stale = ref(false)
const headquarters = row.storeId === 'cloud'
const titles = { ship: '发货', pickup: headquarters ? '确认备货' : '确认自提', cancel: '取消兑换' }
const labels = {
  ship: '确认发货',
  pickup: headquarters ? '确认已备货' : '确认已取货',
  cancel: '确认取消兑换',
}
function request(): RedemptionAction {
  const version = row.version
  if (action === 'pickup') return { version, type: 'pickup', confirmed: true }
  if (action === 'cancel') {
    const text = reason.value.trim()
    if (!text) throw new Error('请填写取消原因')
    return { version, type: 'cancel', reason: text }
  }
  const company = carrier.value.trim()
  const trackingNo = tracking.value.trim()
  if (headquarters) {
    if (!trackingNo || trackingNo.length > 64) throw new Error('请填写 1 至 64 位快递单号')
    return { version, type: 'ship', carrier: '', trackingNo }
  }
  if (!company) throw new Error('请填写快递公司')
  if (!/^[A-Za-z0-9-]{6,40}$/.test(trackingNo) || !/[A-Za-z0-9]/.test(trackingNo))
    throw new Error('快递单号须为 6 至 40 位字母、数字或连字符，不能全部为连字符')
  return { version, type: 'ship', carrier: company, trackingNo }
}
async function save() {
  if (saving.value || stale.value) return
  let body: RedemptionAction
  try {
    body = request()
  } catch (e) {
    error.value = failureText(e)
    return
  }
  error.value = ''
  saving.value = true
  try {
    let saved: Redemption
    if (headquarters && body.type !== 'cancel') {
      await api.score.deliver(row.id, body.type === 'ship' ? body.trackingNo : '')
      saved = (await api.redemptions()).find((o) => o.id === row.id) ?? row
    } else saved = await api.actOnRedemption(row.id, body)
    if (
      saved.id !== row.id ||
      saved.storeId !== row.storeId ||
      saved.status !== (action === 'cancel' ? 'cancelled' : 'delivered')
    )
      throw new Error('请刷新核对最新的兑换单状态')
    emit('saved', saved)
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
    :title="titles[action]"
    width="485px"
    append-to-body
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    @close="emit('close')"
  >
    <section>
      <b>{{ row.storeName }} · {{ row.id }}</b>
      <p>{{ row.productName }} · {{ row.color }} / {{ row.size }} × {{ row.amount ?? 1 }}</p>
      <p>{{ row.receiver }}　{{ row.phone }}</p>
      <p v-if="row.deliveryMethod === 'express'">{{ row.address }}</p>
    </section>
    <el-form label-position="top" :disabled="saving || stale" @submit.prevent="save">
      <template v-if="action === 'ship'">
        <el-form-item v-if="!headquarters" label="快递公司" required
          ><CarrierInput v-model="carrier" :api="api" :disabled="saving || stale"
        /></el-form-item>
        <el-form-item label="快递单号" required
          ><el-input v-model="tracking" :maxlength="headquarters ? 64 : 40" placeholder="请输入快递单号"
        /></el-form-item>
      </template>
      <p v-else-if="action === 'pickup'">
        {{
          headquarters
            ? '请核对规格和数量。确认已备齐商品，可以到店自提？'
            : '请核对提货人及商品规格。确认已将商品交给提货人？'
        }}
      </p>
      <template v-else>
        <p>
          本次演示取消后将向会员退还 {{ row.points }} 积分，并回补{{ row.storeName }}该规格库存
          {{ row.amount ?? 1 }}
          件。此操作无法撤销。
        </p>
        <el-form-item label="取消原因" required
          ><el-input
            v-model="reason"
            type="textarea"
            :rows="3"
            maxlength="120"
            show-word-limit
            placeholder="填写取消原因，顾客可见"
        /></el-form-item>
      </template>
    </el-form>
    <el-alert v-if="error" type="error" show-icon :title="error" :closable="false" />
    <template #footer>
      <el-button :disabled="saving" @click="emit('close')">返回</el-button>
      <el-button v-if="stale" type="primary" @click="emit('refresh')">刷新兑换单</el-button>
      <el-button
        v-else
        :loading="saving"
        :type="action === 'cancel' ? 'danger' : 'primary'"
        @click="save"
        >{{ labels[action] }}</el-button
      >
    </template>
  </el-dialog>
</template>
<style scoped>
section {
  background: var(--soft);
  color: var(--shade);
  padding: 14px 16px;
  margin-bottom: 16px;
  border-radius: 10px;
  overflow-wrap: anywhere;
}
p {
  line-height: 1.65;
  margin-top: 5px;
}
.el-form p {
  margin-bottom: 14px;
}
</style>
