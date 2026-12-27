<script setup lang="ts">
import { computed, ref, onBeforeUnmount } from 'vue'
import { Smartphone, ShieldCheck } from '@lucide/vue'
import type { cateringClient, MealOrderHeader } from '@weact/api'
const props = defineProps<{
  api: ReturnType<typeof cateringClient>
  order: MealOrderHeader
  cashierLink: string
  number: string
  disabled: boolean
  example: boolean
}>()
const emit = defineEmits<{ busy: [value: boolean]; refresh: [message: string] }>()
const payment = props.api.payment
type Ticket = Awaited<ReturnType<typeof payment.jsapi>>
type Trade = Awaited<ReturnType<typeof payment.query>>
const modal = ref<HTMLDialogElement>()
const stage = ref<'method' | 'bridge' | 'close'>('method')
const loading = ref(false)
const expected = ref('')
const ticket = ref<Ticket>()
const active = ref(false)
const demo = __WEACT_BACKEND__ !== 'api'
const amount = computed(() =>
  props.order.total_price == null ? '—' : '¥' + props.order.total_price.toFixed(2),
)
const orderId = props.order.order_id
const uncertain = new Set(['PENDING', 'USERPAYING', 'ACCEPT'])

function open() {
  if (props.disabled || loading.value || active.value) return
  stage.value = 'method'
  active.value = true
  emit('busy', true)
  modal.value?.showModal()
}
function done(feedback?: string) {
  if (!active.value) return
  active.value = false
  modal.value?.close()
  emit('busy', false)
  if (feedback !== undefined) emit('refresh', feedback)
}
onBeforeUnmount(() => {
  if (active.value) {
    active.value = false
    emit('busy', false)
  }
})
function result(trade: Trade) {
  switch (trade.trade_state) {
    case 'SUCCESS':
      return (demo ? '模拟微信' : '微信') + '已确认收款，入账状态以餐单为准。'
    case 'NOTPAY':
      return '微信付款尚未完成。改用现金或刷卡前，请先关闭未付微信单。'
    case 'CLOSED':
    case 'PAYERROR':
    case 'REVOKED':
      return '原微信付款已终止，餐单保留，可重新选择付款方式。'
    case 'REFUND':
      return '原付款已进入退款流程，请联系门店核实。'
    default:
      return '付款结果待核对，请稍后查单，切勿重复付款。'
  }
}
async function inspect() {
  // 对应 dining-payment.js。始终带回当前页已经见过的商户单号，避免误关下一笔。
  const trade = await payment.query(orderId, expected.value || undefined)
  expected.value = trade.pay_id
  return trade
}
// 这里只查本人原单。实际付款、关单及微信桥接由原餐饮收银页处理。
async function checkPayment() {
  if (demo || !active.value || loading.value || props.order.pay_method !== 2) return
  loading.value = true
  try {
    const session = await props.api.session()
    if (!session.authenticated || session.role !== 'CUSTOMER' || !session.userId)
      throw Error('请先登录顾客账号。')
    if (active.value) done(result(await inspect()))
  } catch {
    done('未确认微信付款结果，请先核对餐单与微信账单，切勿重复付款。')
  } finally {
    loading.value = false
  }
}
// 支付弹窗打开时暂停后台刷新，门店仍可能先一步退菜。取票前避免以旧金额发起，
// 取票后再核验一次，覆盖退菜与取票交错的情况。模拟票据有效期间门店不能再退菜。
async function matchesAmount() {
  const { order } = await props.api.orderInfo(orderId)
  return (
    order.order_id === orderId &&
    order.is_payed === 0 &&
    !order.fullyReturned &&
    order.total_price !== null &&
    order.total_price > 0 &&
    order.total_price === props.order.total_price
  )
}
async function recheck(trade?: Trade) {
  for (let i = 0; i < 3 && active.value && (!trade || uncertain.has(trade.trade_state)); i++) {
    await new Promise((resolve) => setTimeout(resolve, 800))
    if (!active.value) return
    try {
      trade = await inspect()
    } catch {
      /* 未取得可信结果，继续核对原单 */
    }
  }
  done(trade ? result(trade) : '微信付款结果待核对，请先查单，切勿重复付款。')
}
async function act(action: 'start' | 'query' | 'close' | 'confirmClose' | 'confirm' | 'cancel') {
  if (!active.value || loading.value || __WEACT_BACKEND__ === 'api') return
  loading.value = true
  try {
    if (action === 'start') {
      if (!(await matchesAmount())) {
        done('餐单已变化，请按最新明细和金额重新核对。')
        return
      }
      if (!active.value) return
      if (props.order.pay_method !== 2) await props.api.payMethod(orderId, 2)
      if (!active.value) return
      ticket.value = await payment.jsapi(orderId)
      expected.value = ticket.value.pay_id
      if (!(await matchesAmount())) {
        done('餐单已变化，请核对新金额。可重新进入微信支付继续付款，或关闭未付微信单。')
        return
      }
      stage.value = 'bridge'
      return
    }
    if (action === 'close') {
      const current = await inspect()
      if (current.trade_state === 'NOTPAY') stage.value = 'close'
      else done(result(current))
      return
    }
    if (action === 'confirmClose') {
      await recheck(await payment.close(orderId, expected.value))
      return
    }
    if (action === 'confirm') {
      const { simulateMealBridge } = await import('@weact/mocks')
      if (!active.value || !ticket.value) return
      await simulateMealBridge(ticket.value)
    }
    // 顾客在支付桥取消也要查原单。收到浏览器返回不能直接把餐单标成已支付。
    await recheck(await inspect())
  } catch (e) {
    const status =
      (e as { status?: number; response?: { status?: number } })?.status ??
      (e as { response?: { status?: number } })?.response?.status
    if (status && status < 500) {
      done(
        status === 409
          ? '付款状态已变化或尚无可查的微信交易，请重新核对餐单。'
          : '无法确认这笔微信付款，请核对原单。',
      )
    } else await recheck()
  } finally {
    loading.value = false
  }
}
function dismiss() {
  if (loading.value) return
  if (stage.value === 'bridge') void act('cancel')
  else done(stage.value === 'close' ? '已保留原微信付款。' : undefined)
}
</script>
<template>
  <button class="wechatpay" type="button" :disabled="disabled" @click="open">微信支付</button>
  <Teleport to="body">
    <dialog ref="modal" class="meal-wechat" aria-labelledby="wx-heading" @cancel.prevent="dismiss">
      <header>
        <span class="symbol"><Smartphone :size="22" /></span>
        <h2 id="wx-heading">
          {{ stage === 'close' ? '关闭未付微信单' : demo ? '微信支付 · 模拟' : '微信支付' }}
        </h2>
      </header>
      <div class="pane">
        <span class="amount">{{ amount }}</span>
        <div v-if="!demo" class="stack">
          <p class="number">餐单 {{ number }}</p>
          <p>请在微信内打开点餐记录，核对餐单号和金额后再付款。已付款请先查询，避免重复支付。</p>
          <button v-if="order.pay_method === 2" type="button" :disabled="loading" @click="checkPayment">
            {{ loading ? '正在查询…' : '查询微信付款' }}
          </button>
          <a v-if="cashierLink && !loading" class="cashier" :href="cashierLink">打开点餐记录</a>
        </div>
        <template v-else>
          <p class="demo"><ShieldCheck :size="16" />仅模拟本笔餐单，不会真实扣款</p>
          <p v-if="stage === 'close'">关闭后可改选付款方式，餐单仍会保留。确认关闭这笔微信商户单？</p>
          <p v-else-if="stage === 'bridge'">
            请核对本轮金额。暂不付款会保留微信交易，稍后可继续或关闭。
          </p>
          <p v-if="expected" class="number">商户单号 {{ expected }}</p>
          <p v-if="loading" role="status">正在核对餐单，请稍候…</p>
          <div class="stack" v-if="stage === 'method'">
            <button class="primary" type="button" :disabled="loading" @click="act('start')">
              继续微信支付
            </button>
            <template v-if="order.pay_method === 2">
              <button type="button" :disabled="loading" @click="act('query')">查询微信付款</button>
              <button type="button" :disabled="loading" @click="act('close')">关闭未付微信单</button>
            </template>
          </div>
          <button
            v-if="stage === 'bridge'"
            class="primary"
            type="button"
            :disabled="loading"
            @click="act('confirm')"
          >
            确认模拟付款
          </button>
          <button
            v-if="stage === 'close'"
            class="primary"
            type="button"
            :disabled="loading"
            @click="act('confirmClose')"
          >
            确认关单
          </button>
        </template>
        <button type="button" class="back" :disabled="loading" @click="dismiss">
          {{ stage === 'bridge' ? '暂不付款' : stage === 'close' ? '保留原付款' : '返回订单' }}
        </button>
      </div>
    </dialog>
  </Teleport>
</template>
<style scoped>
.meal-wechat {
  width: min(354px, calc(100vw - 32px));
  max-height: calc(100dvh - 36px);
  border: none;
  background: var(--ivory);
  border-radius: 22px;
  color: var(--ink);
  padding: 0;
  box-shadow: 0 22px 68px #10291c30;
  text-align: center;
  margin: auto;
}
.meal-wechat::backdrop {
  background: #0e201e95;
}
.meal-wechat header {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: #fff7e8;
  background: linear-gradient(115deg, #123f36, #256053);
  padding: 16px;
}
.symbol {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: #eac48926;
  color: #f4cf91;
}
.meal-wechat h2 {
  font-size: 17px;
  letter-spacing: 0.035em;
  font-weight: 600;
}
.pane {
  padding: 22px 22px 10px;
}
.amount {
  font-size: 32px;
  line-height: 1.2;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}
.pane p {
  font-size: 13px;
  line-height: 1.6;
  margin: 10px 0;
  color: #56695d;
}
.pane .demo {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 5px;
  color: var(--pine);
  margin: 8px 0 20px;
}
.pane .number {
  font-size: 12px;
  overflow-wrap: anywhere;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.pane button {
  font: inherit;
  font-size: 14px;
  display: block;
  border-radius: 50px;
  width: 100%;
  min-height: 44px;
  border: none;
  background: #efefe6;
  color: var(--pine);
}
.stack {
  display: grid;
  gap: 8px;
}
.cashier {
  border-radius: 50px;
  text-decoration: none;
  line-height: 44px;
  font-size: 14px;
}
.pane button.primary,
.cashier {
  background: var(--pine);
  color: #fff8e5;
  font-weight: 600;
}
.pane button.back {
  background: none;
  color: #67766e;
}
</style>
