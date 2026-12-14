<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { Popup as VanPopup } from 'vant'
import { ReceiptText, Minus, Plus, RefreshCw, ShoppingBasket, Trash2, Utensils, X } from '@lucide/vue'
import type { CateMenu, MealCart, MealRow, MealSession, cateringClient } from '@weact/api'
import DishPicture from './DishPicture.vue'
import type { Addition } from './menuEntry'

const props = defineProps<{
  api: ReturnType<typeof cateringClient>
  branchId: string
  addition?: Addition
  cart: MealCart
  menu: CateMenu
  example: boolean
  session: MealSession
}>()
const emit = defineEmits<{
  update: [value: MealCart]
  close: []
  submitted: [oid: string]
  history: []
}>()
const shown = ref(false)
const closeButton = ref<HTMLButtonElement>()
const cancelButton = ref<HTMLButtonElement>()
const submitted = ref(false)
const tableInput = ref('')
// 老餐单的桌号仅作提示。未重新扫码时传空值，DiningSessionService 沿用本餐当前桌位。
const table = computed(() => props.cart.selectedTableId || tableInput.value.trim())
const previousTable = computed(() => props.addition?.table)
const busy = ref(false)
const needsRefresh = ref(false)
const error = ref('')
const dishes = computed(() => new Map(props.menu.dishes.map((d) => [d.dishid, d])))
const rows = computed(() => props.cart.rows)
const count = computed(() => rows.value.reduce((n, r) => n + (r.amount ?? 0), 0))
const canCount = (row: MealRow) =>
  row.amount != null && Number.isInteger(row.amount) && row.amount > 0 && row.amount <= 999
const fingerprint = /^[a-f0-9]{64}$/
const notice = computed(() => {
  if (!rows.value.length) return ''
  if (rows.value.some((r) => !r.available)) return '有菜品已停售，请移除后再提交。'
  if (
    !fingerprint.test(props.cart.cartToken) ||
    rows.value.some((r) => !canCount(r) || !Number.isFinite(r.unit_price))
  )
    return '餐车报价不完整，请刷新餐车后核对。'
  return ''
})
// unit_price 由后端按顾客身份确定。合计仅供核对，提交时只回传餐车指纹和桌号。
const total = computed(() =>
  rows.value.reduce((n, row) => n + Math.round((row.unit_price ?? 0) * 100) * (row.amount ?? 0), 0),
)
const price = (cents: number) => '¥' + (cents / 100).toFixed(2)
const nameOf = (row: MealRow) => row.cate_name || row.cate_id || '未命名菜品'
const action = ref<'clear' | 'remove' | 'last' | 'submit'>()
const target = ref<MealRow>()
const confirmation = computed(() => {
  if (action.value === 'clear') return '确认清空本店餐车里的全部菜品？'
  if ((action.value === 'remove' || action.value === 'last') && target.value) {
    const row = target.value
    return (
      '确认移除' +
      (row.amount === 1 ? '最后一份' : '') +
      '「' +
      nameOf(row) +
      (row.special_mark ? ' · ' + row.special_mark : '') +
      '」？'
    )
  }
  return (
    (table.value ? '桌号 ' + table.value + ' · ' : previousTable.value ? '沿用本餐桌位 · ' : '') +
    (props.addition ? '本轮追加 ' : '共 ') +
    count.value +
    ' 份，合计 ' +
    price(total.value) +
    '。请核对后提交。'
  )
})
let opener: HTMLElement | undefined
function ask(kind: NonNullable<typeof action.value>, row?: MealRow) {
  if (busy.value || action.value || retry.value || needsRefresh.value) return
  if (kind === 'submit' && (notice.value || !rows.value.length)) return
  opener = document.activeElement as HTMLElement
  error.value = ''
  target.value = row
  action.value = kind
  void nextTick(() => cancelButton.value?.focus({ preventScroll: true }))
}
function cancel() {
  if (busy.value) return
  action.value = undefined
  target.value = undefined
  void nextTick(() => opener?.focus({ preventScroll: true }))
}
function leave() {
  if (busy.value) return
  if (action.value) cancel()
  else shown.value = false
}
const message = (e: unknown) => (e instanceof Error ? e.message : '未取得餐车信息，请稍后重试。')
async function read() {
  const cart = await props.api.cart(props.branchId)
  emit('update', cart)
  needsRefresh.value = false
  return cart
}
async function update(operation?: () => Promise<unknown>, expected?: { row: MealRow; amount: number }) {
  if (busy.value || retry.value || submitted.value) return
  busy.value = true
  error.value = ''
  try {
    if (operation) await operation()
    const updated = await read()
    if (expected) {
      // removeLast 只删仍剩一份的行。另一端已加菜时即使 code 为 0 也可能没有删除。
      const { row, amount } = expected
      const current = updated.rows.find(
        (item) => item.cate_id === row.cate_id && item.special_mark === row.special_mark,
      )
      if ((current?.amount ?? 0) !== amount) error.value = '餐车已变化，请核对最新份数。'
    }
  } catch (e) {
    error.value = message(e)
    needsRefresh.value = true
    if (operation) {
      try {
        await read()
      } catch {
        /* 原操作结果待刷新，避免提交旧内容。 */
      }
    }
  } finally {
    busy.value = false
  }
}
function change(row: MealRow, step: number) {
  if (!canCount(row) || !row.available || needsRefresh.value) return
  const amount = (row.amount ?? 0) + step
  if (amount === 0) {
    ask('last', row)
    return
  }
  if (amount < 1 || amount > 999) return
  void update(() => props.api.setQuantity(props.branchId, row.cate_id, amount, row.special_mark ?? ''), {
    row,
    amount,
  })
}
function proceed() {
  if (!action.value || busy.value) return
  const kind = action.value,
    row = target.value
  action.value = undefined
  target.value = undefined
  if (kind === 'submit') void submit()
  else if (kind === 'clear') void update(() => props.api.clearCart(props.branchId))
  else if (row)
    void update(
      () =>
        kind === 'last'
          ? props.api.removeLast(props.branchId, row.cate_id, row.special_mark ?? '')
          : props.api.setQuantity(props.branchId, row.cate_id, 0, row.special_mark ?? ''),
      { row, amount: 0 },
    )
}

// 与 Java 的重放范围一致。只存随机键、报价指纹和本次桌号，不保存顾客资料或菜品明细。
type Attempt = { key: string; token: string; table: string; uncertain: boolean }
// 演示服务在同一次提交内校验原用餐记录，避免选菜期间门店已收款，旧追加被当成新单。
// Java 保留原随机 UUID，不附加演示约定。结果不明的请求先原键重放，不经过这里。
function requestKey(token: string) {
  const sessionId = props.addition?.sessionId
  const prefix =
    __WEACT_BACKEND__ !== 'api' && sessionId && /^[0-9a-f]{32}$/.test(sessionId)
      ? 'extra.' + sessionId + '.'
      : ''
  const original = pending.value
  if (
    original?.token === token &&
    original.table === table.value &&
    (prefix ? original.key.startsWith(prefix) : !original.key.startsWith('extra.'))
  )
    return original.key
  const id = crypto.randomUUID()
  return prefix ? prefix + id.replaceAll('-', '').slice(0, 24) : id
}
const pending = ref<Attempt>()
const retry = computed(() => (pending.value?.uncertain ? pending.value : undefined))
let scope = ''
async function accountKey(session: MealSession) {
  if (
    !session?.authenticated ||
    session.role !== 'CUSTOMER' ||
    !session.userId ||
    !session.tenantId ||
    !props.branchId
  )
    throw Error('请从门店入口重新登录后点餐。')
  const identity = JSON.stringify([__WEACT_BACKEND__, session.tenantId, session.userId, props.branchId])
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity))
  return (
    'weact:cate:submit:' +
    Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
  )
}
function loadPending() {
  const saved = sessionStorage.getItem(scope)
  if (!saved) return
  const item: Attempt = JSON.parse(saved)
  if (
    !item ||
    !fingerprint.test(item.token) ||
    typeof item.table !== 'string' ||
    item.table.length > 32 ||
    typeof item.key !== 'string' ||
    !/^[!-~]{1,64}$/.test(item.key) ||
    typeof item.uncertain !== 'boolean'
  )
    throw Error('请先核实上一次点单结果。')
  pending.value = item
}
const storageError = ref('')
async function prepare() {
  shown.value = true
  busy.value = true
  try {
    scope = await accountKey(props.session)
    loadPending()
  } catch {
    storageError.value = '无法读取上次点单记录，请检查浏览器存储设置，重新打开餐车。'
  }
  busy.value = false
}
onMounted(prepare)
async function submit() {
  if (busy.value || submitted.value || storageError.value) return
  if (!retry.value && (needsRefresh.value || notice.value || !rows.value.length)) return
  busy.value = true
  error.value = ''
  let sent = false
  try {
    if ((await accountKey(await props.api.session())) !== scope)
      throw Error('点餐账号已变更，请从门店入口重新打开。')
    // 超时可能发生在服务端完成清车之后。此时直接重放原请求，不能以空车或新车覆盖它。
    let request = retry.value
    if (!request) {
      const token = props.cart.cartToken
      const key = requestKey(token)
      request = { key, token, table: table.value, uncertain: true }
      try {
        sessionStorage.setItem(scope, JSON.stringify(request))
      } catch {
        throw Error('无法保留本轮点单记录，请检查浏览器存储设置。')
      }
      pending.value = request
    }
    sent = true
    const response = await props.api.confirmMeal(
      props.branchId,
      request.table,
      request.token,
      request.key,
    )
    const id = response.data?.newOrderId
    if (!id) throw Error('暂未收到餐单编号。')
    submitted.value = true
    pending.value = undefined
    try {
      sessionStorage.removeItem(scope)
    } catch {
      /* 已有单号，不能再次提交。 */
    }
    // 与原点餐模板一致。拿到单号后立刻读订单详情，菜单和餐车在返回时重读。
    emit('submitted', id)
  } catch (e) {
    const status = (e as { status?: number })?.status
    error.value = message(e)
    if (sent && pending.value && status && [400, 401, 403, 404, 409].includes(status)) {
      // 明确失败后允许顾客重新核对。同一次用餐、同一桌号和餐车才沿用原键。
      pending.value.uncertain = false
      try {
        sessionStorage.setItem(scope, JSON.stringify(pending.value))
      } catch {
        storageError.value = '请先核实上一轮点单结果。'
      }
      needsRefresh.value = true
      try {
        await read()
      } catch {
        /* 保留失败原因，待手动刷新。 */
      }
    }
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <VanPopup
    v-model:show="shown"
    teleport="body"
    position="bottom"
    round
    id="page_intelOrder"
    class="meal-sheet myOrderCon center"
    :duration="0.2"
    aria-label="我的餐车"
    aria-modal="true"
    :close-on-click-overlay="!busy && !action"
    @opened="closeButton?.focus({ preventScroll: true })"
    @closed="emit('close')"
    @keydown.esc.prevent="leave"
  >
    <header class="meal-mast">
      <svg aria-hidden="true" class="hills" viewBox="0 0 340 80" preserveAspectRatio="xMidYMax slice">
        <circle cx="203" cy="40" r="17" fill="#efc684" />
        <circle cx="203" cy="40" r="21" fill="none" stroke="#fbd99e" stroke-width=".6" />
        <path fill="#346456" d="M70 80Q130 51 182 56L221 40Q281 4 340 46V80Z" />
        <path fill="#507765" d="M165 80Q203 48 232 54T340 39V80Z" />
        <path fill="#163f37" d="M0 71Q112 41 191 71T340 36V80H0Z" />
        <g stroke="#f0d499" stroke-width=".7" fill="none" opacity=".75">
          <path
            d="M88 62Q126 50 179 66T287 63L340 42M144 76Q207 58 216 54T270 58L340 37M170 43H198M211 29H247M233 32H254"
          />
          <path d="M165 32q5 -1 8 2q2 -5 7 -5M149 39q3 -1 6 1q2 -4 6 -4" />
        </g>
      </svg>
      <div>
        <span class="stamp">{{ example ? 'SHANLAN COFFEE' : 'MENU' }}</span>
        <h2 class="pCount">我的餐车</h2>
      </div>
      <div class="mast-tools">
        <button
          v-if="!retry"
          type="button"
          aria-label="刷新餐车"
          :disabled="busy || !!action"
          @click="update()"
        >
          <RefreshCw :size="17" />
        </button>
        <button type="button" ref="closeButton" aria-label="关闭餐车" :disabled="busy" @click="leave">
          <X :size="20" />
        </button>
      </div>
    </header>
    <section v-if="retry" class="receipt" role="status">
      <div class="seal"><RefreshCw :size="32" :stroke-width="1.5" /></div>
      <h3>{{ busy ? '正在确认点单…' : '上次点单待确认' }}</h3>
      <p v-if="retry.table">桌号 {{ retry.table }}</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-if="!busy">重试会核实上一次提交，不会重复下单。</p>
      <button class="primary" type="button" :disabled="busy" @click="submit">重试点单</button>
      <button type="button" class="retry-orders" :disabled="busy" @click="emit('history')">
        我的订单
      </button>
    </section>
    <template v-else>
      <section class="meal-scroll" :inert="!!action" :aria-busy="busy">
        <article v-if="rows.length">
          <h2 class="meal-tools">
            <span class="cartstatus">{{ example ? '金华店 · ' : '' }}共 {{ count }} 份</span>
            <button
              type="button"
              id="clearBtn"
              class="btn_add emptyIt"
              :disabled="busy || needsRefresh"
              @click="ask('clear')"
            >
              <Trash2 :size="14" />清空餐车
            </button>
            <button class="btn_add pluscate" type="button" :disabled="busy" @click="leave">
              <Plus :size="15" />加餐
            </button>
          </h2>
          <ul class="myorder">
            <li v-for="row in rows" :key="row.cart_id" class="meal-row">
              <DishPicture v-if="dishes.has(row.cate_id)" :dish="dishes.get(row.cate_id)!" />
              <span v-else class="dish-picture"><Utensils :size="24" /></span>
              <div class="meal-line">
                <h3 class="dishName">{{ nameOf(row) }}</h3>
                <p v-if="row.special_mark" class="mark">{{ row.special_mark }}</p>
                <span v-if="!row.available" class="warn">已停售 · {{ row.amount }} 份</span>
                <span v-else-if="row.unit_price != null" class="cost"
                  >{{ price(Math.round(row.unit_price * 100)) }} / {{ row.unit_name || '份' }}</span
                >
                <span v-else class="warn">价格待确认</span>
              </div>
              <div class="meal-actions">
                <button
                  type="button"
                  class="remove"
                  :disabled="busy || needsRefresh"
                  @click="ask('remove', row)"
                >
                  移除
                </button>
                <section
                  class="stepper bbox"
                  :dishid="row.cate_id"
                  v-if="row.available && canCount(row)"
                >
                  <button
                    type="button"
                    class="btn-reduce"
                    aria-label="减少一份"
                    :disabled="busy || needsRefresh"
                    @click="change(row, -1)"
                  >
                    <Minus :size="14" />
                  </button>
                  <span class="numBox">{{ row.amount }}</span>
                  <button
                    type="button"
                    class="btn-plus"
                    aria-label="增加一份"
                    :disabled="busy || needsRefresh || row.amount === 999"
                    @click="change(row, 1)"
                  >
                    <Plus :size="14" />
                  </button>
                </section>
              </div>
            </li>
          </ul>
        </article>
        <section v-if="!rows.length" class="empty-cart">
          <ShoppingBasket :size="38" :stroke-width="1.3" />
          <p>餐车里还没有菜品</p>
        </section>
        <div class="table-field" v-else>
          <label for="meal-table">{{
            cart.selectedTableId ? '已扫码桌号' : previousTable ? '上次下单桌号' : '桌号（选填）'
          }}</label>
          <input
            v-if="cart.selectedTableId || previousTable"
            id="meal-table"
            :value="cart.selectedTableId || previousTable"
            readonly
          />
          <input
            v-else
            id="meal-table"
            v-model="tableInput"
            maxlength="32"
            placeholder="填写桌号"
            :disabled="busy"
            autocomplete="off"
          />
          <p v-if="cart.selectedTableId">换桌请扫描新桌的二维码。</p>
          <p v-else-if="previousTable">加餐沿用本次用餐的桌位。如已扫码换桌，以新桌号为准。</p>
        </div>
      </section>
      <footer class="meal-foot footFix">
        <div class="approval" v-if="action" role="alertdialog" :aria-label="confirmation">
          <p>{{ confirmation }}</p>
          <div class="buttons">
            <button type="button" ref="cancelButton" class="secondary" @click="cancel">取消</button>
            <button type="button" class="primary" :disabled="busy" @click="proceed">
              {{
                action === 'clear'
                  ? '确认清空'
                  : action === 'remove' || action === 'last'
                    ? '确认移除'
                    : '确认点单'
              }}
            </button>
          </div>
        </div>
        <template v-else>
          <p v-if="error || notice || storageError" class="alert" role="alert">
            {{ error || notice || storageError }}
          </p>
          <div class="buttons">
            <button
              id="mycateorder"
              type="button"
              class="secondary"
              :disabled="busy"
              @click="emit('history')"
            >
              <ReceiptText :size="16" aria-hidden="true" />我的订单
            </button>
            <button
              v-if="rows.length"
              type="button"
              class="primary order"
              aria-label="提交订单"
              :disabled="busy || !!notice || needsRefresh || !!storageError"
              @click="ask('submit')"
            >
              <span id="total" v-if="!notice">{{ price(total) }}</span>提交订单
            </button>
            <button v-else type="button" class="primary" :disabled="busy" @click="leave">
              继续点菜
            </button>
          </div>
        </template>
      </footer>
    </template>
  </VanPopup>
</template>
<style scoped>
.meal-sheet.van-popup {
  --pad: clamp(14px, 4.6vw, 24px);
  inset-inline: 0;
  margin-inline: auto;
  max-width: var(--menu-width);
  max-height: 91vh;
  max-height: 91dvh;
  display: flex;
  flex-direction: column;
  color: var(--ink);
  background: var(--ivory);
  border-radius: 24px 24px 0 0;
  box-shadow: 0 -8px 38px #0d2d242e;
  font-variant-numeric: tabular-nums;
  overscroll-behavior: contain;
}
.meal-mast,
.mast-tools,
.meal-tools,
.meal-tools button,
.stepper,
.stepper button,
.buttons,
.primary,
.secondary {
  display: flex;
  align-items: center;
}
.meal-mast,
.meal-tools {
  justify-content: space-between;
}
.meal-mast {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  flex: none;
  padding: 15px var(--pad);
  color: #fff9ec;
  background: linear-gradient(110deg, #103a32, #215444 55%, #447563);
}
.hills {
  position: absolute;
  bottom: 0;
  right: 0;
  height: 100%;
  width: 100%;
  z-index: -1;
}
.stamp {
  display: block;
  font:
    600 10px Georgia,
    serif;
  color: #f5d798;
  letter-spacing: 0.19em;
}
.meal-mast h2 {
  margin-top: 4px;
  font:
    700 23px/1.35 'Songti SC',
    'STSong',
    serif;
  letter-spacing: 0.07em;
}
.mast-tools,
.buttons {
  gap: 9px;
}
.mast-tools button {
  display: grid;
  place-items: center;
  width: 37px;
  height: 37px;
  border: 1px solid #f5d79865;
  border-radius: 50%;
  background: #153c35c9;
}
.meal-scroll,
.receipt {
  padding: 0 var(--pad);
  overflow: auto;
  overscroll-behavior: contain;
}
.meal-tools {
  min-height: 43px;
  font-size: 13px;
  color: var(--muted);
  border-bottom: 1px dashed #dcd8cd;
}
.meal-tools button {
  gap: 4px;
  min-height: 40px;
}
.meal-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: clamp(9px, 3vw, 15px);
  border-bottom: 1px solid var(--line);
  padding: 12px 0;
}
.meal-row :deep(.dish-picture) {
  width: clamp(55px, 17vw, 75px);
  border-radius: 15px;
}
.meal-line,
.receipt,
.approval,
.alert {
  overflow-wrap: anywhere;
}
.meal-line h3 {
  font-size: 15px;
  line-height: 1.5;
}
.mark {
  display: table;
  font-size: 12px;
  line-height: 1.4;
  margin-top: 4px;
  padding: 3px 7px;
  color: #85591d;
  background: #fbf1de;
  border-radius: 6px;
  white-space: pre-wrap;
}
.cost,
.warn {
  display: block;
  font-size: 13px;
  margin-top: 5px;
  color: var(--pine);
  font-weight: 600;
}
.warn {
  color: #a2482f;
}
.meal-actions {
  display: grid;
  justify-items: end;
  align-items: center;
  gap: 4px;
}
.remove {
  color: var(--muted);
  font-size: 13px;
  min-height: 29px;
  padding-left: 16px;
}
.stepper button {
  width: 32px;
  height: 32px;
  justify-content: center;
  color: var(--pine);
  border-radius: 50%;
  border: 1px solid #9ab8ae;
}
.stepper button:last-child {
  color: white;
  background: var(--pine);
  border-color: var(--pine);
}
.stepper span {
  font-weight: 600;
  min-width: 35px;
  text-align: center;
  font-size: 14px;
}
.table-field {
  margin: 15px 0;
  padding: 12px 13px;
  border-radius: 14px;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  column-gap: 9px;
  background: #f5f4ee;
  font-size: 14px;
}
.table-field input {
  width: 100%;
  background: var(--ivory);
  border: 1px solid #e2e1d9;
  border-radius: 9px;
  text-align: right;
  color: var(--pine);
  padding: 8px 10px;
  line-height: 1.2;
  font-family: inherit;
  font-size: 16px;
}
.table-field input:read-only {
  background: none;
  border: 0;
  font-weight: 600;
  padding: 2px 0;
}
.table-field p {
  grid-column: 1/-1;
  margin-top: 7px;
  font-size: 12px;
  color: var(--muted);
}
.empty-cart,
.receipt {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  color: var(--pine);
  padding-block: 38px;
  text-align: center;
  background: radial-gradient(ellipse at top, #f5f0e1, transparent 78%);
}
.empty-cart {
  margin: 0 calc(0px - var(--pad));
  font-size: 15px;
}
.receipt {
  display: block;
  padding-bottom: calc(18px + env(safe-area-inset-bottom));
}
.receipt p {
  margin-top: 8px;
  font-size: 14px;
  color: var(--muted);
}
.receipt .primary {
  margin-top: 24px;
}
.meal-foot {
  flex: none;
  border-top: 1px solid var(--line);
  padding: 13px var(--pad) calc(14px + env(safe-area-inset-bottom));
  background: var(--ivory);
  box-shadow: 0 -7px 15px #18352906;
}
.primary,
.secondary {
  justify-content: center;
  gap: 4px;
  min-height: 47px;
  padding: 8px;
  font-weight: 600;
  font-size: 15px;
  border-radius: 30px;
}
.primary {
  width: 100%;
  color: #fffdf6;
  background: linear-gradient(105deg, #235d4a, #113c34);
}
.primary span {
  color: #ffdfa6;
  font-size: 16px;
  overflow-wrap: anywhere;
  margin-right: 4px;
}
.secondary {
  flex: none;
  width: 30%;
  color: var(--pine);
  border: 1px solid #a5beb3;
}
.approval p,
.alert {
  margin-bottom: 12px;
  font-size: 14px;
  line-height: 1.6;
  max-height: 23vh;
  overflow: auto;
}
.alert,
.receipt p[role='alert'] {
  color: #9e3d20;
}
@media (max-height: 465px) {
  .meal-mast {
    padding-block: 8px;
  }
  .stamp {
    display: none;
  }
  .meal-mast h2 {
    margin-top: 0;
    font-size: 19px;
  }
  .meal-foot {
    padding-block: 9px;
  }
}
.meal-tools {
  font-weight: 500;
  font-size: 14px;
  gap: 14px;
}
.meal-tools .emptyIt {
  margin-left: auto;
}
.meal-tools .pluscate {
  color: var(--pine);
  font-weight: 650;
}
.myorder {
  margin: 0;
  padding: 0;
  list-style: none;
}
#mycateorder {
  min-width: 108px;
  color: #734917;
  border-color: #e7d0a9;
  background: #fff5e2;
}
.retry-orders {
  margin-top: 16px;
  color: var(--pine);
  min-height: 40px;
}
@media (max-width: 359px) {
  #mycateorder {
    min-width: 95px;
    font-size: 13px;
  }
  .primary,
  .primary span {
    font-size: 13px;
  }
  .meal-tools {
    gap: 7px;
    font-size: 12px;
  }
}
</style>
