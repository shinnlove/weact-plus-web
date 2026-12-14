<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { BadgeCheck, RefreshCw, ScanLine, Ticket } from '@lucide/vue'
import { ElMessageBox } from 'element-plus'
import type { CouponCheck, CouponPreview, CouponRecord, MerchantApi, Product, Profile } from '@weact/api'
import { failureText, orderCurrency, orderTime } from '@weact/ui/OrderList'
import CouponRecords from '@weact/ui/CouponRecords.vue'

const demo = __WEACT_BACKEND__ !== 'api'
const priceType = ref<0 | 1>(0)
const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const allowed = computed(
  () => props.profile.scope === 'subbranch' && props.profile.permissions.includes('coupon:redeem'),
)
const products = ref<Product[]>([])
const records = ref<CouponRecord[]>([])
const code = ref('')
const pin = ref('')
const productId = ref('')
const quantity = ref(1)
const remark = ref('')
const preview = ref<CouponPreview>()
const receipt = ref<CouponRecord>()
const error = ref('')
const failure = ref('')
const loading = ref(false)
const checking = ref(false)
const saving = ref(false)
const busy = computed(() => loading.value || checking.value || saving.value)
const selected = computed(() => products.value.find((p) => p.id === productId.value))
const subtotal = computed(() =>
  selected.value ? (Math.round(selected.value.price * 100) * (quantity.value || 0)) / 100 : 0,
)

function invalidate() {
  preview.value = undefined
  error.value = ''
}
watch(selected, (p) => {
  priceType.value = p?.originalPrice && p.price < p.originalPrice ? 0 : 1
})
watch([code, pin, quantity, productId, priceType], invalidate)
function reset() {
  code.value = pin.value = productId.value = remark.value = ''
  quantity.value = 1
  receipt.value = undefined
  invalidate()
}
async function load() {
  if (!allowed.value || busy.value) return
  invalidate()
  loading.value = true
  failure.value = ''
  try {
    const [catalog, rows] = await Promise.all([props.api.products(), props.api.couponRecords()])
    products.value = catalog.filter((p) => p.active)
    if (!selected.value) productId.value = ''
    records.value = rows.filter((r) => r.storeId === props.profile.storeId)
  } catch (e) {
    failure.value = failureText(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)
function input(): CouponCheck {
  return {
    ...(demo && { pri: priceType.value }),
    code: code.value,
    pin: pin.value,
    productId: productId.value,
    quantity: quantity.value,
  }
}
async function check() {
  if (busy.value || receipt.value || !allowed.value) return
  invalidate()
  if (!/^\d{10}$/.test(code.value) || !/^\d{6}$/.test(pin.value)) {
    error.value = '请输入 10 位券号和 6 位密码'
    return
  }
  if (
    !selected.value ||
    !Number.isInteger(quantity.value) ||
    quantity.value < 1 ||
    quantity.value > 99
  ) {
    error.value = '请选择本店商品并填写 1 到 99 件的成交数量'
    return
  }
  checking.value = true
  try {
    const result = await props.api.checkCoupon(input())
    if (result.subtotal !== subtotal.value) throw new Error('商品价格已变动，请刷新后重新验券')
    preview.value = result
  } catch (e) {
    error.value = failureText(e)
  } finally {
    checking.value = false
  }
}
async function redeem() {
  if (busy.value || !preview.value || !selected.value || !allowed.value) return
  const { name, amount, payable } = preview.value
  const request = { ...input(), expectedPayable: payable, remark: remark.value.trim() }
  saving.value = true
  try {
    try {
      await ElMessageBox.confirm(
        props.profile.storeName +
          ' · ' +
          selected.value.name +
          ' × ' +
          quantity.value +
          '，使用“' +
          name +
          '”抵扣 ' +
          orderCurrency(amount) +
          '，应付 ' +
          orderCurrency(payable) +
          '。请确认门店收款已完成，核销后不可重复使用。',
        '确认核销优惠券',
        { confirmButtonText: '确认核销', cancelButtonText: '返回核对', type: 'warning' },
      )
    } catch {
      return
    }
    const row = await props.api.redeemCoupon(request)
    if (row.storeId !== props.profile.storeId || row.id !== preview.value.id) {
      throw new Error('核销结果不匹配，请刷新核销记录后核对')
    }
    records.value = [row, ...records.value.filter((r) => r.id !== row.id)]
    receipt.value = row
    pin.value = code.value = ''
    invalidate()
  } catch (e) {
    invalidate()
    error.value = failureText(e)
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <el-result v-if="!allowed" icon="warning" title="暂无优惠券核销权限" />
  <section v-else class="counter">
    <header class="page-head">
      <div>
        <h1>优惠券核销</h1>
        <p>{{ profile.storeName }} · 经办人 {{ profile.name }}</p>
      </div>
      <el-button :icon="RefreshCw" :loading="loading" :disabled="busy" @click="load">刷新</el-button>
    </header>
    <el-alert v-if="failure" type="error" :title="failure" :closable="false" show-icon />
    <div v-else v-loading="loading">
      <div v-if="receipt" class="panel success" role="status">
        <BadgeCheck :size="38" />
        <div>
          <h2>核销成功 · {{ receipt.name }}</h2>
          <p>
            {{ receipt.productName }} × {{ receipt.quantity }}　已抵扣
            {{ orderCurrency(receipt.amount) }}　{{ orderTime(receipt.usedAt) }}
          </p>
        </div>
        <el-button type="primary" @click="reset">继续核销</el-button>
      </div>
      <div v-else class="entry">
        <section class="panel">
          <h2><ScanLine :size="19" />到店验券</h2>
          <p>请顾客在 WeMall「我的优惠券」中出示券码。</p>
          <el-form label-position="top" :disabled="busy" @submit.prevent="check">
            <div class="fields">
              <el-form-item label="券号" for="ticket-code">
                <el-input
                  id="ticket-code"
                  v-model.trim="code"
                  inputmode="numeric"
                  placeholder="10 位数字"
                  autocomplete="off"
                  clearable
                />
              </el-form-item>
              <el-form-item label="核销密码" for="ticket-pin">
                <el-input
                  id="ticket-pin"
                  v-model.trim="pin"
                  type="password"
                  inputmode="numeric"
                  autocomplete="off"
                  show-password
                  placeholder="6 位数字"
                />
              </el-form-item>
            </div>
            <div class="fields line">
              <el-form-item label="成交商品" for="ticket-product">
                <el-select
                  id="ticket-product"
                  v-model="productId"
                  filterable
                  placeholder="商品名称或货号"
                  no-data-text="暂无上架商品"
                >
                  <el-option
                    v-for="p in products"
                    :key="p.id"
                    :value="p.id"
                    :label="p.name + ' · ' + p.code"
                  />
                </el-select>
              </el-form-item>
              <el-form-item label="成交数量">
                <el-input-number
                  v-model="quantity"
                  aria-label="成交数量"
                  :min="1"
                  :max="99"
                  step-strictly
                />
              </el-form-item>
            </div>
            <div v-if="demo" style="display: flex; flex-wrap: wrap; gap: 18px">
              <el-form-item label="商品价格"
                ><el-radio-group v-model="priceType" aria-label="商品价格"
                  ><el-radio-button
                    :value="1"
                    :disabled="!!selected?.originalPrice && selected.price < selected.originalPrice"
                    >正价</el-radio-button
                  ><el-radio-button :value="0">折扣价</el-radio-button></el-radio-group
                ></el-form-item
              >
              <el-form-item label="经办人">{{ profile.name }}</el-form-item>
            </div>
            <el-form-item label="消费备注" for="ticket-remark">
              <el-input
                id="ticket-remark"
                v-model="remark"
                placeholder="选填，例如收银小票编号"
                :maxlength="120"
                show-word-limit
              />
            </el-form-item>
            <el-alert v-if="error" :title="error" type="error" show-icon @close="error = ''" />
            <el-button type="primary" native-type="submit" :loading="checking">验券</el-button>
            <el-button @click="reset">重置</el-button>
          </el-form>
        </section>
        <section class="panel summary" aria-live="polite">
          <h2><Ticket :size="19" />抵扣明细</h2>
          <div class="notice" :class="{ ready: preview }">
            <strong>{{ preview ? preview.name : '等待验券' }}</strong>
            <span>{{ preview ? '验证通过，请核对收款金额' : '验券后显示可抵扣金额' }}</span>
          </div>
          <div v-if="selected" class="product">
            <img :src="selected.image" alt="" />
            <div>
              {{ selected.name }}
              <p>{{ orderCurrency(selected.price) }} × {{ quantity || 0 }} 件</p>
            </div>
          </div>
          <div class="amount"><span>商品小计</span>{{ selected ? orderCurrency(subtotal) : '—' }}</div>
          <div class="amount">
            <span>优惠券抵扣</span>{{ preview ? '− ' + orderCurrency(preview.amount) : '—' }}
          </div>
          <div class="amount total">
            <span>应收金额</span><b>{{ preview ? orderCurrency(preview.payable) : '—' }}</b>
          </div>
          <el-button type="primary" :loading="saving" :disabled="!preview || busy" @click="redeem"
            >核销优惠券</el-button
          >
          <p>仅登记优惠券使用记录，收款和库存变动由门店收银系统处理。</p>
        </section>
      </div>
      <div class="panel"><CouponRecords :rows="records" /></div>
    </div>
  </section>
</template>
<style scoped>
.counter {
  container-type: inline-size;
}
.entry {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(310px, 1fr);
  gap: 18px;
  margin-bottom: 18px;
}
.panel {
  padding: 20px 22px;
}
h2,
.success,
.amount,
.product,
.notice {
  display: flex;
  align-items: center;
  gap: 10px;
}
h2 {
  font-size: 16px;
  font-weight: 650;
}
h2 svg,
b,
.success > svg {
  color: var(--accent);
}
p {
  margin-top: 7px;
  color: #64748b;
  font-size: 13px;
  line-height: 1.6;
}
.el-form {
  margin-top: 18px;
}
.fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
.fields.line {
  grid-template-columns: minmax(0, 1fr) 128px;
}
.el-input-number {
  width: 100%;
}
.notice {
  margin: 18px 0;
  color: #64748b;
  background: #f4f7fa;
  padding: 15px;
  border-radius: 8px;
  flex-wrap: wrap;
  font-size: 13px;
  overflow-wrap: anywhere;
}
.notice.ready {
  background: var(--soft);
  color: var(--accent);
}
.notice strong {
  font-size: 15px;
}
.product {
  overflow-wrap: anywhere;
  margin-bottom: 14px;
}
.product img {
  width: 46px;
  height: 48px;
  object-fit: cover;
  border-radius: 7px;
}
.product p {
  margin-top: 3px;
}
.amount {
  justify-content: space-between;
  margin: 10px 0;
}
.amount span {
  color: #53637a;
}
.amount.total {
  margin: 15px 0;
  border-top: 1px dashed #d8e1eb;
  padding-top: 14px;
}
b {
  font-size: 22px;
}
.summary .el-button {
  width: 100%;
}
.success,
.el-alert {
  margin-bottom: 18px;
}
.success {
  flex-wrap: wrap;
  gap: 18px;
  overflow-wrap: anywhere;
}
.success .el-button {
  margin-left: auto;
}
@container (max-width: 790px) {
  .entry {
    grid-template-columns: minmax(0, 1fr);
  }
  .panel {
    padding: 16px;
  }
}
@container (max-width: 430px) {
  .fields,
  .fields.line {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
  }
}
</style>
