<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { MapPin, ChevronRight, Truck, Store, TicketPercent, UserRoundCheck } from '@lucide/vue'
import { Loading as VanLoading, Popup as VanPopup } from 'vant'
import type { DeliveryAddress, MallQuote, MallSelection } from '@weact/api'
import { quoteBody, discount } from './pricing'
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
type Address = Omit<DeliveryAddress, 'version'>
const saved = ref<Address>()
const note = ref('')
const quote = ref<MallQuote>()
const couponId = ref('')
const choosing = ref(false)

const pending = ref(false)
const saving = ref(false)
const failure = ref('')
const formError = ref('')
const selection = computed<MallSelection>(() => ({
  storeId: shop.storeId,
  guideId: shop.guideId,
  deliveryMethod: delivery.value,
  ...(couponId.value ? { couponId: couponId.value } : {}),
  items: draft?.items || [],
  customerAddressId: saved.value?.id,
  receivePersonName: receiver.value.trim(),
  receiveMobile: phone.value.trim(),
}))
const picking = ref(false)
const addressHint = ref('')
function useAddress(row: Address) {
  saved.value = row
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
    const row = (await api.trade.delivery()).find((item) => item.isDefault)
    // 默认地址返回较晚时，保留顾客已输入或明确选择的收件信息。
    if (
      row &&
      !saving.value &&
      !filling.value &&
      !picking.value &&
      !receiver.value &&
      !phone.value &&
      !address.value &&
      delivery.value === 'express'
    )
      useAddress(row)
  } catch {
    addressHint.value = '默认地址加载失败，请打开地址簿重试。'
  }
})
const ready = computed(() =>
  delivery.value === 'express'
    ? !!saved.value
    : !!receiver.value.trim() && /^[+0-9 ()-]{6,18}$/.test(phone.value.trim()),
)
watch(delivery, (d) => {
  if (d === 'express') {
    if (saved.value) useAddress(saved.value)
    else {
      receiver.value = ''
      phone.value = ''
    }
  }
})
const filling = ref(false)
async function fillExample() {
  if (!demo || filling.value) return
  const example = {
    receiver: '示例顾客',
    phone: '13900000000',
    province: '浙江省',
    city: '金华市',
    district: '示例区',
    detail: '样本路 1 号演示楼 101 室',
    isDefault: false,
  }
  if (delivery.value === 'pickup') {
    receiver.value = example.receiver
    phone.value = example.phone
    return
  }
  filling.value = true
  try {
    const find = (rows: Address[]) =>
      rows.find(
        (a) =>
          a.detail === example.detail &&
          a.phone === example.phone &&
          a.province === example.province &&
          a.receiver === example.receiver,
      )
    const row = find(await api.trade.delivery()) ?? find(await api.createAddress(example))
    if (row && !saving.value && delivery.value === 'express') useAddress(row)
  } catch (e) {
    formError.value = errorText(e)
  } finally {
    filling.value = false
  }
}
let revision = 0
async function price() {
  if (!valid || saving.value) return
  const current = ++revision
  quote.value = undefined
  if (!ready.value) {
    pending.value = false
    failure.value = ''
    return
  }
  pending.value = true
  failure.value = ''
  formError.value = ''
  try {
    const [fees, staff, wallet] = await Promise.all([
      api.trade.quote(shop.storeId, quoteBody(selection.value)),
      shop.online || !demo ? [] : api.guides(shop.storeId),
      couponId.value && demo ? api.wallet(shop.storeId) : undefined,
    ])
    if (current !== revision) return
    // 另一端改绑或停用后必须由顾客确认最新选择，不能把当前订单悄悄计给其他导购。
    const active = staff.find((g) => g.storeId === shop.storeId && g.selected)
    if (demo && (active?.id !== shop.guide?.id || active?.name !== shop.guide?.name))
      throw new Error('本店导购已变动，请点击导购重新确认')
    const ticket = wallet?.tickets.find((t) => t.id === couponId.value)
    const items = selection.value.items.map(({ productId, skuId, quantity }) => {
      const product = shop.catalog.get(productId)
      const sku = product?.skus.find((s) => s.id === skuId)
      if (!sku || !product) throw new Error('商品已变化，请返回购物车刷新')
      return {
        productId,
        skuId,
        quantity,
        name: product.name,
        code: product.code,
        image: product.image,
        color: sku.color,
        size: sku.size,
        unitPrice: product.price,
        rewardPoints: product.rewardPoints * quantity,
      }
    })
    if (
      items.reduce((n, item) => n + Math.round(item.unitPrice * 100) * item.quantity, 0) !==
      Math.round(fees.total_price * 100)
    )
      throw new Error('商品价格已变化，请返回购物车刷新后重新选择')
    quote.value = {
      items,
      subtotal: fees.total_price,
      freight: fees.express_fee,
      payable: fees.pay_indeed,
      rewardPoints: items.reduce((n, i) => n + i.rewardPoints, 0),
      ...(couponId.value
        ? {
            coupon: {
              id: couponId.value,
              name: ticket?.campaign.name ?? '优惠券',
              amount: discount(fees),
            },
          }
        : {}),
    }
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
  if (!/^[+0-9 ()-]{6,18}$/.test(phone.value.trim())) {
    formError.value = '请核对自提联系方式'
    return
  }
  if (delivery.value === 'express' && !address.value.trim()) {
    formError.value = '请填写详细收货地址'
    return
  }
  saving.value = true
  formError.value = ''
  try {
    if (!shop.online && demo) {
      const active = (await api.guides(shop.storeId)).find((g) => g.selected)
      if (active?.id !== shop.guide?.id || active?.name !== shop.guide?.name)
        throw Object.assign(new Error('本店专属导购已变更，请重新选择'), { status: 409 })
    }
    if (delivery.value === 'express') {
      const current = (await api.trade.delivery()).find((r) => r.id === saved.value?.id)
      if (
        !current ||
        current.receiver !== receiver.value ||
        current.phone !== phone.value ||
        addressLine(current) !== address.value
      )
        throw Object.assign(new Error('收货地址已变更，请重新选择'), { status: 409 })
    }
    const order = await api.trade.confirm(shop.storeId, {
      ...quoteBody(selection.value),
      requestId: draft.requestId,
      payment: quote.value.payable,
      payType: 2,
      specialMark: note.value.trim(),
    })
    shop.finish(draft)
    await router.replace(orderPath(order.order_id))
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
          <span class="muted">{{ addressHint || '从地址簿选择或新增收货地址' }}</span>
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
            :readonly="delivery === 'express'"
            v-model="receiver"
            autocomplete="name"
            placeholder="收货人姓名"
            maxlength="50"
        /></label>
        <label
          >联系电话<input
            :disabled="saving"
            :readonly="delivery === 'express'"
            v-model="phone"
            autocomplete="tel"
            type="tel"
            placeholder="手机号码"
            maxlength="18"
        /></label>
        <label v-if="delivery === 'express'"
          >收货地址<textarea
            :disabled="saving"
            readonly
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
        <p class="muted" v-if="!ready">
          {{ delivery === 'express' ? '请选择收货地址后试算运费' : '请填写自提人和手机号后试算' }}
        </p>
        <OrderLines v-if="quote" :items="quote.items" />
        <VanLoading v-else-if="pending" size="18">正在计算金额</VanLoading>
        <label
          >买家留言<input
            :disabled="saving"
            v-model="note"
            placeholder="选填，最多 255 字"
            maxlength="255"
        /></label>
      </section>
      <section class="panel coupons">
        <button
          type="button"
          class="split"
          aria-label="选择优惠券"
          :disabled="saving || pending || filling || !ready"
          @click="choosing = true"
        >
          <span class="row"><TicketPercent :size="17" />优惠券</span>
          <span class="link accent">
            <template v-if="quote?.coupon">
              <span class="clamp">{{ quote.coupon.name }}</span>
              <strong>−{{ money(quote.coupon.amount) }}</strong>
            </template>
            <template v-else-if="failure && couponId">重新选券</template>
            <template v-else>领券 / 选券</template>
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
          <button class="button" :disabled="!quote || pending || filling || saving" type="submit">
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
