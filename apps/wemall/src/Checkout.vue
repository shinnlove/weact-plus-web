<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { MapPin, ChevronRight, Truck, Store, TicketPercent, UserRoundCheck } from '@lucide/vue'
import { Loading as VanLoading, Popup as VanPopup } from 'vant'
import type { DeliveryAddress, MallQuote, MallSelection } from '@weact/api'
import { api, demo, productPath, orderPath, useShop } from './shop'
import { money, errorText, addressLine } from './format'
import PageHeader from './PageHeader.vue'
import OrderLines from './OrderLines.vue'
import Notice from './Notice.vue'
import CouponPicker from './CouponPicker.vue'
import Addresses from './Addresses.vue'

const shop = useShop()
const router = useRouter()
const draft = shop.draft
const valid = draft && draft.storeId === shop.storeId
const pickupOnly = draft?.items.some((item) => shop.catalog.get(item.productId)?.delivery === 'pickup')
const delivery = ref<MallSelection['deliveryMethod']>(pickupOnly ? 'pickup' : 'express')
const receiver = ref('')
const phone = ref('')
const address = ref('')
const note = ref('')
const quote = ref<MallQuote>()
const couponId = ref('')
const choosing = ref(false)
const usable = computed(
  () => quote.value?.couponOptions?.filter((o) => o.amount && !o.unavailable).length || 0,
)
const pending = ref(false)
const saving = ref(false)
const failure = ref('')
const formError = ref('')
const selection = computed<MallSelection>(() => ({
  storeId: shop.storeId,
  guideId: shop.guideId,
  deliveryMethod: delivery.value,
  ...(couponId.value ? { couponId: couponId.value } : {}),
  items: draft?.items.map(({ productId, skuId, quantity }) => ({ productId, skuId, quantity })) || [],
}))
const picking = ref(false)
const addressHint = ref('')
function useAddress(row: DeliveryAddress) {
  receiver.value = row.receiver
  phone.value = row.phone
  address.value = addressLine(row)
  picking.value = false
  addressHint.value = ''
  formError.value = ''
}
onMounted(async () => {
  if (!valid || pickupOnly) return
  try {
    const row = (await api.addresses()).find((item) => item.isDefault)
    // 默认地址返回较晚时，保留顾客已输入或明确选择的收件信息。
    if (
      row &&
      !saving.value &&
      !picking.value &&
      !receiver.value &&
      !phone.value &&
      !address.value &&
      delivery.value === 'express'
    )
      useAddress(row)
  } catch {
    addressHint.value = '默认地址加载失败，可手填或打开地址簿重试。'
  }
})
function fillExample() {
  if (!demo) return
  receiver.value = '示例顾客'
  phone.value = '13900000000'
  address.value = '浙江省金华市示例区样本路 1 号演示楼 101 室'
  formError.value = ''
}
let revision = 0
async function price() {
  if (!valid || saving.value) return
  const current = ++revision
  quote.value = undefined
  pending.value = true
  failure.value = ''
  formError.value = ''
  try {
    const [result, staff] = await Promise.all([
      api.quote(selection.value),
      shop.online ? [] : api.guides(shop.storeId),
    ])
    if (current !== revision) return
    // 另一端改绑或停用后必须由顾客确认最新选择，不能把当前订单悄悄计给其他导购。
    const active = staff.find((g) => g.storeId === shop.storeId && g.selected)
    if (active?.id !== shop.guide?.id || active?.name !== shop.guide?.name)
      throw new Error('本店导购已变动，请点击导购重新确认')
    if ((result.coupon?.id || '') !== couponId.value)
      throw new Error('优惠券信息已变化，请重新选券或取消用券')
    quote.value = result
  } catch (e) {
    if (current === revision) failure.value = errorText(e)
  } finally {
    if (current === revision) pending.value = false
  }
}
watch([selection, () => shop.guides], price, { immediate: true })
function choose(id = couponId.value) {
  choosing.value = false
  // 领券、跨端核销或有效期变化后，即使保留原券也重新取得报价。
  if (id === couponId.value) void price()
  else couponId.value = id
}
async function submit() {
  if (
    !draft ||
    !quote.value ||
    saving.value ||
    pending.value ||
    choosing.value ||
    picking.value ||
    !!shop.sheet ||
    shop.draft?.requestId !== draft.requestId
  )
    return
  if (!receiver.value.trim()) {
    formError.value = '请填写收货人姓名'
    return
  }
  if (!/^1[3-9]\d{9}$/.test(phone.value.trim())) {
    formError.value = '请填写 11 位手机号码'
    return
  }
  if (delivery.value === 'express' && !address.value.trim()) {
    formError.value = '请填写详细收货地址'
    return
  }
  saving.value = true
  formError.value = ''
  try {
    const order = await api.submit({
      ...selection.value,
      requestId: draft.requestId,
      quoteKey: quote.value.quoteKey,
      receiver: receiver.value.trim(),
      phone: phone.value.trim(),
      address: delivery.value === 'pickup' ? '' : address.value.trim(),
      buyerNote: note.value.trim(),
    })
    shop.finish(draft)
    await router.replace(orderPath(order.id))
  } catch (e) {
    if ((e as { status?: number }).status === 409) {
      quote.value = undefined
      failure.value = errorText(e)
    } else formError.value = errorText(e)
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <main class="screen narrow">
    <PageHeader
      title="确认订单"
      :fallback="valid && draft && !draft.fromCart ? productPath(draft.items[0].productId) : '/cart'"
    />
    <Notice v-if="!valid" title="没有待结算的商品" hint="请从本店购物车或商品详情重新选择。"
      ><RouterLink class="button" to="/cart">去购物车</RouterLink></Notice
    >
    <form v-else @submit.prevent="submit">
      <section class="panel">
        <div class="modes">
          <button
            type="button"
            :disabled="pickupOnly || saving"
            :aria-pressed="delivery === 'express'"
            @click="delivery = 'express'"
          >
            <Truck :size="17" />快递配送
          </button>
          <button
            v-if="!shop.online"
            type="button"
            :disabled="saving"
            :aria-pressed="delivery === 'pickup'"
            @click="delivery = 'pickup'"
          >
            <Store :size="17" />到店自提
          </button>
        </div>
        <div class="split muted" v-if="demo">
          <span>演示环境，请勿填写真实个人信息</span>
          <button
            class="link accent"
            style="flex: none"
            type="button"
            :disabled="saving"
            @click="fillExample"
          >
            填入演示地址
          </button>
        </div>
        <div v-if="delivery === 'express'" class="split">
          <span class="muted">{{ addressHint || '可手填或选择已保存的地址' }}</span>
          <button class="link" type="button" :disabled="saving" @click="picking = true">
            <MapPin :size="15" />地址簿<ChevronRight :size="14" />
          </button>
        </div>
        <p v-if="pickupOnly" class="muted">该商品仅支持到店自提</p>
        <p v-if="delivery === 'pickup'" class="row store">
          <MapPin :size="16" />自提门店　{{ shop.store?.name }}
        </p>
        <label
          >收货人<input
            :disabled="saving"
            v-model="receiver"
            autocomplete="name"
            placeholder="收货人姓名"
            maxlength="40"
        /></label>
        <label
          >联系电话<input
            :disabled="saving"
            v-model="phone"
            autocomplete="tel"
            type="tel"
            placeholder="手机号码"
            maxlength="11"
        /></label>
        <label v-if="delivery === 'express'"
          >收货地址<textarea
            :disabled="saving"
            v-model="address"
            autocomplete="street-address"
            placeholder="详细收货地址"
            rows="2"
            maxlength="180"
          />
        </label>
      </section>
      <section class="panel">
        <div class="split heading">
          <strong>{{ shop.store?.name }}</strong>
          <button
            v-if="!shop.online"
            type="button"
            class="link"
            :disabled="saving"
            aria-label="选择导购"
            @click="shop.sheet = 'guide'"
          >
            <UserRoundCheck :size="15" />{{ shop.guide ? '导购 ' + shop.guide.name : '选择导购'
            }}<ChevronRight :size="15" />
          </button>
        </div>
        <OrderLines v-if="quote" :items="quote.items" />
        <VanLoading v-else-if="pending" size="18">正在计算金额</VanLoading>
        <label
          >买家留言<input
            :disabled="saving"
            v-model="note"
            placeholder="选填，最多 200 字"
            maxlength="200"
        /></label>
      </section>
      <section class="panel coupons">
        <button
          type="button"
          class="split"
          aria-label="选择优惠券"
          :disabled="saving || pending"
          @click="choosing = true"
        >
          <span class="row"><TicketPercent :size="17" />优惠券</span>
          <span class="link accent">
            <template v-if="quote?.coupon">
              <span class="clamp">{{ quote.coupon.name }}</span>
              <strong>−{{ money(quote.coupon.amount) }}</strong>
            </template>
            <template v-else-if="failure && couponId">重新选券</template>
            <template v-else>{{ usable ? usable + ' 张可用' : '领券 / 选券' }}</template>
            <ChevronRight :size="15" />
          </span>
        </button>
      </section>
      <section class="panel stack" v-if="quote">
        <div class="split">
          商品金额<span>{{ money(quote.subtotal) }}</span>
        </div>
        <div class="split">
          运费<span>{{ quote.freight ? money(quote.freight) : '免运费' }}</span>
        </div>
        <div class="split accent" v-if="quote.coupon">
          优惠券抵扣<span>−{{ money(quote.coupon.amount) }}</span>
        </div>
        <div class="split accent" v-if="quote.rewardPoints">
          预计获得积分<span>+{{ quote.rewardPoints }}</span>
        </div>
      </section>
      <footer class="fixed-bar">
        <p role="alert" v-if="formError || failure" class="failure">{{ formError || failure }}</p>
        <div v-if="failure" class="split">
          <button v-if="couponId" type="button" class="link" @click="choose('')">不使用优惠券</button>
          <RouterLink v-else to="/cart" class="link">返回购物车</RouterLink
          ><button type="button" class="button" @click="price">重新报价</button>
        </div>
        <div v-else class="split">
          <div>
            应付　<strong class="price">{{ quote ? money(quote.payable) : '—' }}</strong>
          </div>
          <button class="button" :disabled="!quote || pending || saving" type="submit">
            {{ saving ? '提交中…' : '提交订单' }}
          </button>
        </div>
      </footer>
    </form>
    <VanPopup v-model:show="picking" :close-on-click-overlay="false" class="sheet" position="bottom">
      <Addresses v-if="picking" picker @close="picking = false" @choose="useAddress" />
    </VanPopup>
    <VanPopup :show="choosing" class="sheet" position="bottom" @update:show="choose()">
      <CouponPicker v-if="choosing" :selection="selection" @close="choose()" @choose="choose" />
    </VanPopup>
  </main>
</template>
<style scoped>
main {
  padding-bottom: calc(135px + var(--safe));
}
.coupons {
  padding-block: 5px;
}
.coupons button {
  width: 100%;
  min-height: 45px;
}
.coupons .row,
.coupons strong {
  flex: none;
}
.coupons .link {
  color: var(--accent);
  min-width: 0;
}
.modes {
  display: flex;
  margin-bottom: 12px;
  background: var(--oat);
  padding: 4px;
}
.modes button {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: center;
  flex: 1;
  height: 39px;
  color: var(--muted);
}
.modes button:disabled:not([aria-pressed='true']) {
  opacity: 0.4;
  text-decoration: line-through;
}
.modes button[aria-pressed='true'] {
  color: var(--ink);
  background: var(--paper);
  box-shadow: 0 2px 6px #4d382313;
}
.store {
  margin-block: 17px 4px;
  font-size: 13px;
}
label {
  display: flex;
  gap: 13px;
  margin-top: 8px;
  align-items: baseline;
  line-height: 1.6;
  border-bottom: 1px solid var(--rule);
  font-size: 14px;
}
input,
textarea {
  margin-left: auto;
  width: calc(100% - 83px);
  resize: vertical;
  line-height: 1.5;
  padding: 11px 0;
  font-size: 16px;
  background: none;
  border: 0;
}
input::placeholder,
textarea::placeholder {
  font-size: 14px;
}
.heading {
  margin-bottom: 12px;
}
.heading strong {
  font-size: 16px;
}
.price {
  font-size: 21px;
  color: var(--accent);
}
.failure {
  margin-bottom: 9px;
}
</style>
