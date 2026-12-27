<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import type { BranchMeal, StaffMenu, StaffTarget, MerchantApi } from '@weact/api'
import { errorText } from './inventory'

const { order, token, api } = defineProps<{
  order: BranchMeal
  token: () => Promise<string>
  api: MerchantApi['branchMeals']
}>()
const emit = defineEmits<{ close: [roundNo?: number] }>()
type Menu = StaffMenu
type Dish = Menu['dishes'][number]
type Item = { dish: Dish; amount: number; specialMark: string }
const mode: StaffTarget['mode'] = order.is_payed === 1 ? 'new' : 'append'
const menu = ref<Menu>()
const panel = ref<HTMLElement>()
const loading = ref(true)
const sending = ref(false)
const error = ref('')
const items = ref<Item[]>([])
const category = ref('')
const editing = ref<Dish>()
const mark = ref('')
const categories = computed(() => [...new Set(menu.value?.dishes.map((d) => d.category))])
const dishes = computed(() =>
  menu.value?.dishes.filter((d) => !category.value || category.value === d.category),
)
const cents = (dish: Dish) => Math.round(dish.unitPrice * 100)
const yuan = (fen: number) => '¥' + (fen / 100).toFixed(2)
const total = computed(() => items.value.reduce((sum, row) => sum + cents(row.dish) * row.amount, 0))
const count = computed(() => items.value.reduce((sum, row) => sum + row.amount, 0))
let requestId = ''

onMounted(async () => {
  try {
    const actor = await token()
    const target = { orderId: order.order_id, mode }
    menu.value =
      __WEACT_BACKEND__ === 'api'
        ? await api.staffMenu(target)
        : await (await import('@weact/mocks')).readStaffMenu({ ...target, token: actor })
  } catch (e) {
    error.value = errorText(e)
  } finally {
    loading.value = false
  }
})

function line(dish: Dish, specialMark = '') {
  return items.value.find((row) => row.dish.dishId === dish.dishId && row.specialMark === specialMark)
}
function change(dish: Dish, delta: 1 | -1, specialMark = '') {
  if (sending.value) return
  const current = line(dish, specialMark)
  const amount = (current?.amount ?? 0) + delta
  if (amount < 0 || amount > 999) return
  if (current && !amount) items.value.splice(items.value.indexOf(current), 1)
  else if (current) current.amount = amount
  else items.value.push({ dish, amount, specialMark })
  if (delta > 0) {
    const index = current ? items.value.indexOf(current) : items.value.length - 1
    void nextTick(() =>
      panel.value?.querySelectorAll('.staff-line')[index]?.scrollIntoView({ block: 'nearest' }),
    )
  }
  requestId = ''
  error.value = ''
}
function edit(dish?: Dish) {
  editing.value = dish
  mark.value = ''
  if (dish)
    void nextTick(() => {
      const form = panel.value?.querySelector('form')
      form?.querySelector('input')?.focus({ preventScroll: true })
      form?.scrollIntoView({ block: 'nearest' })
    })
}
function addMarked() {
  if (
    !editing.value ||
    !mark.value.trim() ||
    (line(editing.value, mark.value.trim())?.amount ?? 0) >= 999
  )
    return
  change(editing.value, 1, mark.value.trim())
  edit()
}

async function submit() {
  if (!menu.value || !items.value.length || sending.value || editing.value) return
  sending.value = true
  error.value = ''
  try {
    const actor = await token()
    requestId ||= crypto.randomUUID()
    const body = {
      orderId: order.order_id,
      mode,
      tableId: menu.value.tableId,
      requestId,
      items: items.value.map(({ dish, amount, specialMark }) => ({
        dishId: dish.dishId,
        amount,
        specialMark,
        unitPrice: dish.unitPrice,
      })),
    }
    const result =
      __WEACT_BACKEND__ === 'api'
        ? await api.staffOrder(body)
        : await (await import('@weact/mocks')).submitStaffMeal({ ...body, token: actor })
    emit('close', result.roundNo)
  } catch (e) {
    error.value = errorText(e)
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <el-dialog
    :model-value="true"
    :title="mode === 'new' ? '门店代点 · 另开新单' : '门店代点 · 加菜'"
    width="min(820px, 96vw)"
    align-center
    :show-close="!sending"
    :close-on-click-modal="false"
    :close-on-press-escape="!sending"
    @close="emit('close')"
  >
    <el-skeleton v-if="loading" :rows="4" animated />
    <div v-if="menu" ref="panel" class="staff-menu">
      <header>
        <b>{{ menu.tableId ? menu.tableId + ' 桌' : '未登记桌号' }}</b> · 原单
        {{ order.visual_number || order.order_id }}
        <p v-if="mode === 'new'">原单已支付。请确认是同一顾客、同一桌位，本次另开新单，单独结账。</p>
        <p v-else>为原单顾客追加一轮，本次用餐的桌位保持不变。</p>
      </header>
      <div class="panes">
        <section class="available">
          <div class="row">
            <b>在售菜单</b>
            <select v-model="category" aria-label="菜品分类" :disabled="sending || !!editing">
              <option value="">全部分类</option>
              <option v-for="name in categories" :key="name" :value="name">{{ name }}</option>
            </select>
          </div>
          <div class="scroller">
            <p v-if="!dishes?.length" class="empty">本店暂无在售菜品。</p>
            <div v-for="dish in dishes" :key="dish.dishId" class="staff-dish">
              <div class="row">
                <div>
                  <b>{{ dish.name }}</b>
                  <p>{{ yuan(cents(dish)) }} / {{ dish.unitName || '份' }}</p>
                </div>
                <el-button link type="primary" :disabled="sending || !!editing" @click="edit(dish)"
                  >制作要求</el-button
                >
                <el-button
                  circle
                  type="primary"
                  :aria-label="'增加' + dish.name"
                  :disabled="sending || !!editing || (line(dish)?.amount ?? 0) >= 999"
                  @click="change(dish, 1)"
                  >+</el-button
                >
              </div>
              <form v-if="editing?.dishId === dish.dishId" @submit.prevent="addMarked">
                <el-input
                  v-model="mark"
                  aria-label="制作要求"
                  :maxlength="255"
                  placeholder="请输入这份菜品的制作要求"
                />
                <div class="row">
                  <el-button link @click="edit()">取消要求</el-button>
                  <el-button
                    type="primary"
                    native-type="submit"
                    :disabled="!mark.trim() || (line(dish, mark.trim())?.amount ?? 0) >= 999"
                    >加入清单</el-button
                  >
                </div>
              </form>
            </div>
          </div>
        </section>
        <section class="chosen">
          <div class="row">
            <b>{{ mode === 'new' ? '新单清单' : '本轮追加' }}</b><span>共 {{ count }} 份</span>
          </div>
          <div class="scroller">
            <p v-if="!items.length" class="empty">从菜单选择菜品，制作要求不同可分开点。</p>
            <div
              v-for="item in items"
              :key="JSON.stringify([item.dish.dishId, item.specialMark])"
              class="staff-line"
            >
              <div class="row">
                <b>{{ item.dish.name }}</b><b>{{ yuan(cents(item.dish) * item.amount) }}</b>
              </div>
              <p v-if="item.specialMark" class="mark">{{ item.specialMark }}</p>
              <div class="row">
                <span>{{ yuan(cents(item.dish)) }} / {{ item.dish.unitName || '份' }}</span>
                <el-button
                  circle
                  :aria-label="'清单减少' + item.dish.name + item.specialMark"
                  :disabled="sending"
                  @click="change(item.dish, -1, item.specialMark)"
                  >−</el-button
                >
                <strong>{{ item.amount }}</strong>
                <el-button
                  circle
                  :aria-label="'清单增加' + item.dish.name + item.specialMark"
                  :disabled="sending || item.amount >= 999"
                  @click="change(item.dish, 1, item.specialMark)"
                  >+</el-button
                >
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
    <p v-if="error" class="staff-error" role="alert">{{ error }}</p>
    <template #footer>
      <div class="row">
        <strong aria-live="polite">本轮 {{ yuan(total) }}</strong>
        <el-button :disabled="sending" @click="emit('close')">取消</el-button>
        <el-button
          type="primary"
          :disabled="!items.length || !!editing"
          :loading="sending"
          @click="submit"
        >
          {{ mode === 'new' ? '确认另开新单' : '确认加菜' }}
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.staff-menu {
  overflow-wrap: anywhere;
  line-height: 1.6;
}
header,
.chosen,
.staff-error {
  padding: 12px;
  border-radius: 10px;
}
header {
  background: var(--soft);
  color: var(--shade);
}
.panes {
  display: grid;
  grid-template-columns: 1.2fr 1fr;
  gap: 16px;
  margin-top: 12px;
}
section {
  display: flex;
  flex-direction: column;
  min-width: 0;
  height: min(50dvh, 450px);
}
.available {
  padding-block: 10px;
}
.chosen {
  background: #f4f7f9;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  text-align: left;
}
.row > :first-child {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.row .el-button {
  margin-left: 0;
}
.row .el-button.is-circle {
  font-size: 18px;
}
select {
  padding: 5px 8px;
  border-radius: 6px;
  border: 1px solid var(--el-border-color);
  color: inherit;
  background: white;
  max-width: 60%;
}
.scroller {
  overflow-y: auto;
  overscroll-behavior: contain;
  margin-top: 6px;
  padding-right: 4px;
}
.staff-dish,
.staff-line {
  padding: 10px 0;
  border-top: 1px solid var(--el-border-color);
}
.staff-line .row + .row,
.staff-line .mark + .row,
form .row {
  margin-top: 6px;
}
.staff-line .row > span,
.staff-dish p,
.empty {
  color: #657389;
  font-size: 13px;
}
.mark {
  color: #99500a;
}
.empty {
  padding: 16px 0;
}
.staff-error {
  background: #ffeeeb;
  color: #9e2f26;
}
form {
  margin-top: 10px;
}
strong {
  color: var(--shade);
  font-size: 16px;
}
@media (max-width: 680px) {
  .panes {
    grid-template-columns: 1fr;
    gap: 8px;
    margin-top: 4px;
  }
  header,
  .chosen,
  .staff-error {
    padding: 8px;
  }
  header {
    font-size: 13px;
  }
  .available {
    height: 30dvh;
    min-height: 160px;
    padding-block: 4px;
  }
  .chosen {
    height: 23dvh;
    min-height: 122px;
  }
  .row {
    gap: 6px;
  }
}
</style>
