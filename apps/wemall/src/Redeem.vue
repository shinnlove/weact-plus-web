<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { ChevronRight, MapPin, RefreshCw, Store, Truck } from '@lucide/vue'
import { Popup as VanPopup, showConfirmDialog, showToast } from 'vant'
import type { DeliveryAddress, MallProduct, Member, RedemptionDraft } from '@weact/api'
import { api, available, demo, productPath, useShop } from './shop'
import { addressLine, errorText } from './format'
import Addresses from './Addresses.vue'
import Notice from './Notice.vue'
import PageHeader from './PageHeader.vue'

const shop = useShop()
const router = useRouter()
const productId = String(useRoute().params.id)
const storeId = shop.storeId
const online = storeId === 'online'
const product = ref<MallProduct>()
const member = ref<Member>()
const points = ref<number>()
const loading = ref(false)
const failure = ref('')
const error = ref('')
const stale = ref(false)
const saving = ref(false)
const uncertain = ref<RedemptionDraft>()
const locked = computed(() => saving.value || !!uncertain.value)
const color = ref('')
const skuId = ref('')
const skus = computed(() => product.value?.skus || [])
const colors = computed(() => [...new Set(skus.value.map((item) => item.color))])
const options = computed(() => skus.value.filter((item) => item.color === color.value))
const selected = computed(() => options.value.find((item) => item.id === skuId.value))
const mode = ref<RedemptionDraft['deliveryMethod']>('express')
const picking = ref(false)
const addressHint = ref('')
const express = ref({ receiver: '', phone: '', address: '' })
const pickup = ref({ receiver: '', phone: '', address: '' })
const contact = computed(() => (mode.value === 'express' ? express.value : pickup.value))
const amount = ref(1)
const total = computed(() => (points.value || 0) * amount.value)
const balance = computed(() => (member.value?.points || 0) - total.value)
const blocked = computed(() => {
  if (!member.value?.enabled) return '会员已停用，暂时无法兑换'
  if (!points.value) return '本店暂无适合你当前等级的换购规则'
  if (
    !Number.isInteger(amount.value) ||
    amount.value < 1 ||
    amount.value > 999999999 ||
    total.value > 2147483647
  )
    return '积分或数量超出有效范围'
  if (selected.value && selected.value.stock < amount.value) return '所选规格库存不足，请调整数量'
  if (balance.value < 0) return '还差 ' + -balance.value + ' 分'
  if (!product.value || !available(product.value)) return '本店暂无库存'
  if (!selected.value?.stock) return '请选择有库存的规格'
  return ''
})

function chooseColor(value: string) {
  if (value === color.value) return
  color.value = value
  skuId.value = options.value.find((item) => item.stock > 0)?.id || ''
}
function changeMode(value: RedemptionDraft['deliveryMethod']) {
  mode.value = value
  error.value = ''
}
function fillExample() {
  if (!demo) return
  express.value.address = '浙江省金华市示例区样本路 1 号演示楼 101 室'
  error.value = ''
}
function useAddress(row: DeliveryAddress) {
  express.value = { receiver: row.receiver, phone: row.phone, address: addressLine(row) }
  picking.value = false
  addressHint.value = error.value = ''
}

async function load() {
  if (loading.value || locked.value) return
  loading.value = true
  failure.value = ''
  error.value = ''
  try {
    const [item, center, defaults] = await Promise.all([
      api.product(storeId, productId),
      api.memberCenter(),
      member.value
        ? undefined
        : api.addresses().catch(() => {
            addressHint.value = '地址簿未加载，可手填或重新选择。'
          }),
    ])
    if (item.id !== productId || item.storeId !== storeId) throw new Error('此商品不在本店销售')
    const offer = center.exchangeOffers.find(
      (rule) => rule.storeId === storeId && rule.productId === productId,
    )
    if (!member.value) {
      const { name, phone } = center.member
      pickup.value = { receiver: name, phone, address: '' }
      express.value = { ...pickup.value }
      const row = defaults?.find((entry) => entry.isDefault)
      if (row) useAddress(row)
    }
    if (item.delivery === 'pickup') {
      if (online) throw new Error('线上云总店仅支持快递配送')
      mode.value = 'pickup'
    }
    // 刷新时保留原规格。该规格售罄或被下架时请顾客重新选择，避免自动换码。
    const initial = item.skus.find((sku) => sku.stock > 0) || item.skus[0]
    const choice = product.value ? item.skus.find((sku) => sku.id === skuId.value) : initial
    skuId.value = choice?.id || ''
    color.value = choice?.color ?? initial?.color ?? ''
    product.value = item
    member.value = center.member
    points.value = offer?.points
    stale.value = false
  } catch (e) {
    failure.value = errorText(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)
onBeforeRouteLeave(() => !saving.value)

const requestId =
  'rd-' +
  Array.from(crypto.getRandomValues(new Uint32Array(4)), (v) => v.toString(16).padStart(8, '0')).join('')
async function submit() {
  const item = product.value
  const sku = selected.value
  if (
    !item ||
    !sku ||
    !member.value ||
    !points.value ||
    blocked.value ||
    stale.value ||
    picking.value ||
    loading.value ||
    locked.value
  )
    return
  const receiver = contact.value.receiver.trim()
  const phone = contact.value.phone.trim()
  const address = mode.value === 'express' ? contact.value.address.trim() : ''
  if (!receiver) return (error.value = '请填写联系人姓名')
  if (!/^1[3-9]\d{9}$/.test(phone)) return (error.value = '请填写 11 位手机号码')
  if (mode.value === 'express' && !address) return (error.value = '请填写详细收货地址')
  const draft: RedemptionDraft = {
    requestId,
    storeId,
    productId,
    skuId: sku.id,
    expectedPoints: points.value,
    ...(amount.value > 1 && { amount: amount.value }),
    expectedLevel: member.value.level,
    deliveryMethod: mode.value,
    receiver,
    phone,
    address,
  }
  error.value = ''
  saving.value = true
  try {
    await showConfirmDialog({
      title: '确认积分兑换',
      message:
        [item.name, sku.color, sku.size, '× ' + amount.value].filter(Boolean).join(' ') +
        '\n' +
        (mode.value === 'express' ? '快递配送 · 包邮' : '到店自提 · ' + shop.store?.name) +
        '\n将扣除 ' +
        total.value +
        ' 积分，预计剩余 ' +
        balance.value +
        ' 分。',
      confirmButtonText: '确认兑换',
      cancelButtonText: '再想想',
    })
  } catch {
    saving.value = false
    return
  }
  await send(draft)
}
async function send(draft: RedemptionDraft) {
  saving.value = true
  error.value = ''
  try {
    const order = await api.redeemPoints(draft)
    uncertain.value = undefined
    void shop.refresh().catch(() => showToast('库存暂未刷新'))
    saving.value = false
    await router.replace({ path: '/redemptions', query: { id: order.id } })
  } catch (e) {
    const status = (e as { status?: number })?.status
    if (!status || status >= 500) {
      // 结果不确定时只允许按原始参数和请求编号重试，避免重复扣分。
      uncertain.value = draft
      error.value = '未收到兑换结果，可查看兑换记录或重试原单。'
    } else {
      uncertain.value = undefined
      stale.value = [400, 403, 404, 409].includes(status)
      error.value = errorText(e)
    }
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <main class="screen narrow">
    <PageHeader title="积分兑换" fallback="/points?tab=offers">
      <button class="icon" aria-label="刷新兑换信息" :disabled="loading || locked" @click="load">
        <RefreshCw :size="18" />
      </button>
    </PageHeader>
    <Notice
      v-if="failure || !member || !product"
      :busy="loading || !failure"
      title="兑换信息加载失败"
      :hint="failure"
    >
      <button class="button outline" @click="load">重新加载</button>
      <RouterLink to="/points?tab=offers" class="link">查看本店换购商品</RouterLink>
    </Notice>
    <template v-else>
      <div class="split summary">
        <span>{{ shop.store?.name }} · {{ member.levelName }}</span>
        <span
          >可用 <strong>{{ member.points }}</strong> 分</span
        >
      </div>
      <section class="panel">
        <RouterLink :to="productPath(product.id)" class="row item">
          <img :src="product.image" :alt="product.name" />
          <div class="stretch">
            <h2>{{ product.name }}</h2>
            <p class="accent">{{ points ? points + ' 积分' : '暂无兑换规则' }}　× {{ amount }}</p>
            <p class="muted">商品详情与普通购买</p>
          </div>
          <ChevronRight :size="17" />
        </RouterLink>
        <div class="row options" v-if="colors.length > 1 || colors[0]">
          <span class="muted">颜色</span>
          <button
            v-for="value in colors"
            :key="value"
            :aria-pressed="value === color"
            :disabled="locked || loading || !skus.some((s) => s.color === value && s.stock > 0)"
            @click="chooseColor(value)"
          >
            {{ value || '默认' }}
          </button>
        </div>
        <div class="row options">
          <span class="muted">{{ product.kind === 'apparel' ? '尺码' : '规格' }}</span>
          <button
            v-for="sku in options"
            :key="sku.id"
            :aria-pressed="skuId === sku.id"
            :disabled="locked || loading || !sku.stock"
            @click="skuId = sku.id"
          >
            {{ sku.size || '标准' }}
          </button>
          <span v-if="selected" class="muted">余 {{ selected.stock }} 件</span>
        </div>
        <div v-if="demo" class="quantity">
          <span>兑换数量</span>
          <button
            type="button"
            aria-label="减少兑换数量"
            :disabled="loading || locked || amount <= 1"
            @click="amount--"
          >
            −
          </button>
          <b>{{ amount }}</b>
          <button
            type="button"
            aria-label="增加兑换数量"
            :disabled="loading || locked || amount >= (selected?.stock || 0)"
            @click="amount++"
          >
            ＋
          </button>
        </div>
      </section>
      <section class="panel account-form">
        <div v-if="online" class="row"><Truck :size="16" />快递配送</div>
        <div v-else class="modes">
          <button
            :disabled="locked || product.delivery === 'pickup' || loading"
            :aria-pressed="mode === 'express'"
            @click="changeMode('express')"
          >
            <Truck :size="16" />快递配送
          </button>
          <button
            :disabled="locked || loading"
            :aria-pressed="mode === 'pickup'"
            @click="changeMode('pickup')"
          >
            <Store :size="16" />到店自提
          </button>
        </div>
        <div v-if="mode === 'express'" class="split">
          <span class="muted">{{ addressHint || '积分兑换免运费' }}</span>
          <button class="link" :disabled="locked || loading" @click="picking = true">
            <MapPin :size="15" />地址簿<ChevronRight :size="14" />
          </button>
        </div>
        <div v-else class="row">
          <MapPin :size="15" />自提门店　{{ shop.store?.name
          }}<span v-if="product.delivery === 'pickup'" class="muted">仅支持自提</span>
        </div>
        <div class="pair">
          <label class="field"
            >{{ mode === 'pickup' ? '自提人' : '收货人'
            }}<input
              v-model="contact.receiver"
              :disabled="locked || loading"
              maxlength="40"
              autocomplete="name"
              placeholder="联系人姓名"
          /></label>
          <label class="field"
            >联系电话<input
              v-model="contact.phone"
              :disabled="locked || loading"
              type="tel"
              maxlength="11"
              autocomplete="tel"
              placeholder="手机号码"
          /></label>
        </div>
        <label v-if="mode === 'express'" class="field"
          >收货地址<textarea
            v-model="express.address"
            :disabled="locked || loading"
            autocomplete="street-address"
            maxlength="180"
            rows="2"
            placeholder="详细收货地址"
          />
        </label>
        <div v-if="demo" class="split">
          <span class="muted">演示环境，请勿填写真实个人信息</span>
          <button
            v-if="mode === 'express'"
            class="link sample"
            :disabled="locked || loading"
            @click="fillExample"
          >
            填入演示地址
          </button>
        </div>
      </section>
      <p class="muted note">每单仅支持同一规格，提交后扣除积分。未发货或未交付前可取消并退回积分。</p>
      <footer class="fixed-bar">
        <p v-if="error" role="alert" class="failure">{{ error }}</p>
        <div class="split" v-if="uncertain">
          <RouterLink class="link" to="/redemptions">查看兑换记录</RouterLink>
          <button class="button" :disabled="saving" @click="send(uncertain)">重试原单</button>
        </div>
        <div class="split" v-else-if="stale || blocked">
          <span v-if="blocked" class="accent">{{ blocked }}</span>
          <RouterLink v-else class="link" to="/points?tab=offers">查看其他商品</RouterLink>
          <button class="button outline" :disabled="loading" @click="load">重新报价</button>
        </div>
        <div class="split" v-else>
          <div>
            <strong class="price">{{ total }} 积分</strong>
            <p class="muted">兑换后预计剩余 {{ balance }} 分</p>
          </div>
          <button class="button" :disabled="saving || loading" @click="submit">
            {{ saving ? '处理中…' : '提交兑换' }}
          </button>
        </div>
      </footer>
    </template>
    <VanPopup v-model:show="picking" class="sheet" position="bottom" :close-on-click-overlay="false">
      <Addresses v-if="picking" picker @close="picking = false" @choose="useAddress" />
    </VanPopup>
  </main>
</template>
<style scoped>
.quantity {
  margin-top: 14px;
  display: flex;
  align-items: center;
  gap: 16px;
}
.quantity span {
  margin-right: auto;
}
.quantity button {
  background: #f4f2ec;
  color: var(--accent);
  width: 36px;
  height: 36px;
  border-radius: 8px;
}
.quantity button:disabled {
  opacity: 0.4;
}
main {
  padding-bottom: calc(130px + var(--safe));
  overflow-wrap: anywhere;
}
.summary,
.note {
  padding: 14px var(--edge);
}
.summary {
  background: linear-gradient(120deg, #eee4d7, #faf6ed);
  color: #553f2c;
  font-size: 13px;
}
.summary strong {
  font: 500 22px var(--serif);
}
.item {
  gap: 16px;
  margin-bottom: 16px;
}
.item img {
  width: 76px;
  aspect-ratio: 4/5;
  object-fit: contain;
  background: var(--oat);
}
.item p {
  margin-top: 8px;
}
.options {
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 9px;
}
.options button,
.modes button {
  min-height: 38px;
  padding: 0 13px;
  border: 1px solid var(--rule);
  border-radius: 3px;
}
.options button[aria-pressed='true'] {
  border-color: var(--ink);
  background: var(--oat);
}
.options button:disabled,
.modes button:disabled {
  opacity: 0.45;
}
.options button:disabled:not([aria-pressed='true']),
.modes button:disabled:not([aria-pressed='true']) {
  text-decoration: line-through;
}
.modes {
  display: flex;
  background: var(--oat);
  padding: 4px;
}
.modes button {
  border: 0;
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 8px;
  flex: 1;
  color: var(--muted);
}
.modes button[aria-pressed='true'] {
  background: var(--paper);
  color: var(--ink);
  box-shadow: 0 2px 6px #4d382313;
}
.sample {
  color: var(--accent);
  flex: none;
}
.price {
  font-size: 19px;
}
.failure {
  margin-bottom: 6px;
}
</style>
