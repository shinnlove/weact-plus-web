<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { ArrowRight } from '@lucide/vue'
import type { MerchantApi, Product } from '@weact/api'

const props = defineProps<{
  api: MerchantApi
  product: Product
  storeId: string
  initialSkuId?: string
}>()
const emit = defineEmits<{ close: []; saved: [] }>()
const locationName = props.storeId === 'cloud' ? '云总库' : '线上商城'
const skuId = ref(props.initialSkuId ?? props.product.skus[0]?.id)
const selected = computed(() => props.product.skus.find((row) => row.id === skuId.value))
const quantity = ref('')
const reason = ref('')
const valid = computed(() => /^[1-9]\d{0,5}$/.test(quantity.value))
const busy = ref(false)
const requiresRefresh = ref(false)
const needsReason = props.product.receiptNotes !== false
const failure = ref('')
function resetQuantity() {
  quantity.value = ''
  failure.value = ''
}
async function submit() {
  const sku = selected.value
  const { storeId } = props
  if (
    !sku ||
    !valid.value ||
    (needsReason && !reason.value.trim()) ||
    requiresRefresh.value ||
    busy.value ||
    (storeId !== 'online' && storeId !== 'cloud')
  )
    return
  busy.value = true
  failure.value = ''
  try {
    const result = await props.api.receiveStock(props.product.id, {
      storeId,
      skuId: sku.id,
      expectedStock: sku.stock,
      quantity: Number(quantity.value),
      reason: reason.value.trim(),
    })
    const updated = result.skus.find((item) => item.id === sku.id)
    ElMessage.success(
      locationName + '入库成功，' + sku.color + ' / ' + sku.size + ' 可用 ' + updated?.stock + ' 件',
    )
    emit('saved')
  } catch (error) {
    requiresRefresh.value = error instanceof Error && 'requiresRefresh' in error
    failure.value = error instanceof Error ? error.message : '入库未完成，请刷新后重试'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <el-dialog
    :model-value="true"
    :title="locationName + '入库'"
    width="min(490px, 94vw)"
    align-center
    :show-close="!busy"
    :close-on-press-escape="!busy"
    :close-on-click-modal="false"
    @close="emit('close')"
  >
    <div class="item">
      <img v-if="product.image" :src="product.image" alt="" />
      <div>
        <strong>{{ product.name }}</strong><small>{{ product.code }}</small>
      </div>
    </div>
    <el-form label-position="top" @submit.prevent="submit" :disabled="busy || requiresRefresh">
      <el-form-item label="入库规格" for="receipt-sku">
        <el-select id="receipt-sku" v-model="skuId" @change="resetQuantity">
          <el-option
            v-for="s of product.skus"
            :key="s.id"
            :value="s.id"
            :label="s.color + ' / ' + s.size + '　' + s.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="本次新增数量" for="receipt-quantity">
        <el-input
          id="receipt-quantity"
          inputmode="numeric"
          placeholder="输入 1 至 999999 的整数"
          v-model.trim="quantity"
        />
      </el-form-item>
      <div v-if="selected" class="preview">
        <span
          >当前可用 <b>{{ selected.stock }}</b> 件</span
        >
        <ArrowRight :size="16" />
        <span
          >入库后 <b>{{ valid ? selected.stock + Number(quantity) : '—' }}</b> 件</span
        >
      </div>
      <p v-if="selected?.lastReceipt" class="recent">
        上次由 {{ selected.lastReceipt.operator }} 入库 {{ selected.lastReceipt.quantity }} 件，{{
          selected.lastReceipt.reason
        }}
      </p>
      <el-form-item v-if="needsReason" label="入库原因" for="receipt-reason">
        <el-input
          id="receipt-reason"
          v-model="reason"
          :maxlength="100"
          show-word-limit
          placeholder="如冬季补货、采购到货"
        />
      </el-form-item>
    </el-form>
    <p v-if="failure" role="alert">{{ failure }}</p>
    <template #footer>
      <el-button :disabled="busy" @click="emit('close')">取消</el-button>
      <el-button
        type="primary"
        :disabled="!valid || !selected || (needsReason && !reason.trim()) || requiresRefresh"
        :loading="busy"
        @click="submit"
        >确认入库</el-button
      >
    </template>
  </el-dialog>
</template>

<style scoped>
.item,
.preview {
  display: flex;
  align-items: center;
  gap: 15px;
  margin-bottom: 18px;
}
.item img {
  width: 50px;
  height: 56px;
  border-radius: 6px;
  object-fit: cover;
}
.item strong,
.item small {
  display: block;
  overflow-wrap: anywhere;
}
.item small,
.recent {
  color: #667792;
  margin-top: 5px;
}
.recent {
  overflow-wrap: anywhere;
  line-height: 1.55;
}
.preview {
  justify-content: space-between;
  background: var(--soft);
  padding: 15px;
  border-radius: 8px;
  color: var(--accent);
}
.preview b {
  font-variant-numeric: tabular-nums;
  font-size: 17px;
}
[role='alert'] {
  color: var(--el-color-danger);
}
</style>
