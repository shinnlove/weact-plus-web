<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { Loading as VanLoading, Popup as VanPopup } from 'vant'
import {
  ChevronRight,
  Coffee,
  Citrus,
  Croissant,
  MapPin,
  RefreshCw,
  X,
  Utensils,
  Plus,
  Minus,
  ShoppingBasket,
  ScanLine,
  ArrowRight,
  ReceiptText,
} from '@lucide/vue'
import type { CateDish, CateMenu, cateringClient } from '@weact/api'
import DishPicture from './DishPicture.vue'
import DishPrice from './DishPrice.vue'
import Scenery from './Scenery.vue'
import MealBasket from './MealBasket.vue'
import { useMealMenu } from './useMealMenu'
import { usePressAmount } from './usePressAmount'
import type { Addition } from './menuEntry'

const props = defineProps<{
  api: ReturnType<typeof cateringClient>
  eid: string
  branchId: string
  navId: string
  category: string
  tableId: string
  entryError: string
  example: boolean
  openCart: boolean
  addition?: Addition
}>()
const emit = defineEmits<{ history: []; submitted: [oid: string] }>()
const live = __WEACT_BACKEND__ === 'api'
function signIn() {
  const params = new URLSearchParams({
    e_id: props.eid,
    sid: props.branchId,
    returnTo: location.pathname + location.search + location.hash,
    force: 'true',
  })
  location.assign('/auth/login?' + params)
}
const menu = ref<CateMenu>()
const loading = ref(false)
const {
  pendingTable,
  session,
  cart,
  saving,
  cartError,
  access,
  readCart,
  finishScan,
  amount,
  custom,
  counts,
  total,
  save,
} = useMealMenu(props)
const badges = computed(() => counts(menu.value))
const { preview, press, cancel, stop, change } = usePressAmount(amount, save)
const basketOpen = ref(false)
const basketButton = ref<HTMLButtonElement>()
async function openBasket() {
  if (!cart.value || saving.value || loading.value) return
  cartError.value = ''
  // 本店菜单可能刚刚变更，失效菜品也必须能进入餐车移除。
  loading.value = true
  await readCart()
  loading.value = false
  if (cart.value && session.value && menu.value) basketOpen.value = true
}
async function closeBasket() {
  basketOpen.value = false
  await refresh()
  basketButton.value?.focus({ preventScroll: true })
}

const failure = ref('')
const page = ref<HTMLElement>()
const activeId = ref('')
const positions = new Map<string, number>()
const categoryIcon = (id: string) =>
  props.example
    ? ({ 'cafe-espresso': Coffee, 'cafe-special': Citrus, 'cafe-bake': Croissant }[id] ?? Utensils)
    : Utensils

const categories = computed(() => {
  const list = menu.value?.categories ?? []
  // 旧版菜单允许父分类直接挂菜。Java 在返回子分类之外还会返回父分类名下的菜品。
  if (
    props.navId &&
    menu.value?.dishes.some((d) => d.categoryId === props.navId) &&
    !list.some((c) => c.nav_id === props.navId)
  )
    return [{ nav_id: props.navId, nav_name: '本类菜品', father_nav_id: '-1' }, ...list]
  return list
})
const selected = computed(() => categories.value.find((c) => c.nav_id === activeId.value))
const dishes = computed(() => menu.value?.dishes.filter((d) => d.categoryId === activeId.value) ?? [])

const show = ref(false)
const dish = ref<CateDish>()
const detailError = ref('')
const mark = ref('')
const portions = ref<number | string>(1)
const edited = ref(false)
const currentAmount = computed(() => (dish.value ? amount(dish.value.dishid, mark.value) : 0))
watch(mark, () => {
  if (!edited.value) portions.value = currentAmount.value || 1
})
function stepPortions(delta: number) {
  portions.value = Number(portions.value) + delta
  edited.value = true
}
async function saveDish() {
  if (!dish.value || typeof portions.value !== 'number' || portions.value < 1) return
  if (await save(dish.value.dishid, portions.value, mark.value)) dismiss()
}

let requestSequence = 0
const closeButton = ref<HTMLButtonElement>()
let lastFocus: HTMLElement | undefined
watch(show, (visible) => {
  if (!visible) requestSequence++
})
function dismiss() {
  if (!saving.value) show.value = false
}
async function select(id: string) {
  if (page.value && activeId.value) positions.set(activeId.value, page.value.scrollTop)
  activeId.value = id
  await nextTick()
  if (page.value) page.value.scrollTop = positions.get(id) ?? 0
}
async function refresh() {
  if (loading.value || saving.value) return
  cancel()
  cartError.value = ''
  if (props.entryError || !props.eid) {
    failure.value = props.entryError || '缺少菜单所属企业，请从门店入口重新打开。'
    return
  }
  loading.value = true
  failure.value = ''
  try {
    const result = await props.api.menu(props.eid, props.branchId, props.navId)
    if (!Array.isArray(result.categories) || !Array.isArray(result.dishes)) throw Error('菜单数据不可用')
    if (props.category && !result.categories.some((c) => c.nav_id === props.category))
      throw Object.assign(new Error('分类不属于当前门店'), { status: 404 })
    menu.value = result
    const next = selected.value?.nav_id ?? (props.category || categories.value[0]?.nav_id || '')
    if (next !== activeId.value) await select(next)
    await readCart()
  } catch (e) {
    menu.value = undefined
    const status = (e as { status?: number }).status
    failure.value =
      status === 404
        ? '本店菜单或分类暂不可用。'
        : status === 400
          ? '请核对企业和门店编号。'
          : '菜单加载失败，请稍后重试。'
  } finally {
    loading.value = false
  }
}
async function view(item: CateDish, event: Event) {
  if (loading.value || saving.value) return
  cartError.value = ''
  lastFocus = event.currentTarget as HTMLElement
  const current = ++requestSequence
  show.value = true
  dish.value = undefined
  detailError.value = ''
  try {
    const result = await props.api.detail(props.eid, props.branchId, item.dishid)
    if (current !== requestSequence || !show.value) return
    if (result.dishid !== item.dishid) throw Error('菜品数据不一致')
    dish.value = result
    mark.value = ''
    edited.value = false
    portions.value = amount(item.dishid) || 1
    // 分店可能刚改过价，回到列表也沿用最新的菜品信息。
    if (menu.value) {
      const index = menu.value.dishes.findIndex((d) => d.dishid === result.dishid)
      if (index !== -1) menu.value.dishes[index] = result
    }
  } catch (e) {
    if (current !== requestSequence || !show.value) return
    const unavailable = (e as { status?: number }).status === 404
    detailError.value = unavailable
      ? '这道菜暂不可用，请返回菜单查看其他菜品。'
      : '菜品详情加载失败，请稍后重试。'
    if (unavailable) void refresh()
  }
}
function returned() {
  lastFocus?.focus({ preventScroll: true })
}
onMounted(async () => {
  document.title = props.example ? '山岚咖啡 · 金华店' : '门店菜单'
  await refresh()
  if (props.openCart && cart.value && session.value && menu.value) basketOpen.value = true
})
</script>
<template>
  <main id="page_allMenu" class="cafe center" :inert="show || basketOpen">
    <header class="cafe-cover">
      <Scenery />
      <div class="identity">
        <p class="wordmark">{{ example ? 'SHANLAN COFFEE' : 'MENU' }}</p>
        <h1>{{ example ? '山岚咖啡' : '门店菜单' }}</h1>
        <span v-if="branchId && !failure" class="store"
          ><MapPin :size="14" aria-hidden="true" />{{ example ? '金华店' : branchId }}</span
        >
      </div>
    </header>
    <div class="bar">
      <h2>{{ addition ? '追加菜品' : '门店菜单' }}</h2>
      <span v-if="menu && cart?.selectedTableId" class="table-name"
        ><ScanLine :size="14" aria-hidden="true" />{{ cart.selectedTableId }} 桌</span
      >
      <span v-else-if="menu && addition?.table" class="table-name">上次 {{ addition.table }} 桌</span>
      <button
        v-if="eid && !entryError && !pendingTable"
        class="order-shortcut"
        type="button"
        :disabled="saving"
        @click="emit('history')"
      >
        <ReceiptText :size="15" aria-hidden="true" />我的订单
      </button>
      <button
        type="button"
        aria-label="刷新菜单"
        @click="refresh"
        :disabled="loading || saving"
        class="refresh"
      >
        <RefreshCw :size="14" aria-hidden="true" />刷新
      </button>
    </div>
    <section v-if="menu && pendingTable && session" class="scan-card">
      <div class="scan-symbol"><ScanLine :size="26" aria-hidden="true" /></div>
      <h3>确认就餐位置</h3>
      <p>{{ example ? '山岚咖啡 · 金华店' : branchId }}</p>
      <strong>{{ pendingTable }} 桌</strong>
      <p>确认换桌后，本次用餐中未付款、尚未上齐的餐单将送往新桌。</p>
      <p v-if="cartError" role="alert" class="menu-warning">{{ cartError }}</p>
      <button class="confirm-seat" :disabled="saving" @click="finishScan(true)">
        确认使用 {{ pendingTable }} 桌
      </button>
      <button class="skip-seat" :disabled="saving" @click="finishScan(false)">跳过</button>
    </section>
    <section v-else-if="categories.length" class="menu">
      <nav id="navBar" aria-label="菜品分类" class="category-list">
        <dl>
          <dd
            v-for="category in categories"
            :key="category.nav_id"
            :categoryId="category.nav_id"
            :class="{ active: activeId === category.nav_id }"
          >
            <button
              type="button"
              :aria-label="category.nav_name"
              :aria-description="
                badges.get(category.nav_id) ? '已点' + badges.get(category.nav_id) + '款' : undefined
              "
              :aria-pressed="activeId === category.nav_id"
              @click="select(category.nav_id)"
            >
              <component
                :is="categoryIcon(category.nav_id)"
                aria-hidden="true"
                :size="22"
                :stroke-width="1.6"
              />
              <span>{{ category.nav_name }}</span>
              <span class="category-count" v-if="badges.get(category.nav_id)" aria-hidden="true">{{
                badges.get(category.nav_id)
              }}</span>
            </button>
          </dd>
        </dl>
      </nav>
      <section id="infoSection" ref="page" class="dishes" aria-label="菜品列表" :aria-busy="loading">
        <article id="pInfo">
          <div class="dish-heading">
            <h3>{{ selected?.nav_name }}</h3>
            <span>{{ dishes.length }} 款</span>
          </div>
          <dl
            v-for="item in dishes"
            :dishid="item.dishid"
            :key="item.dishid"
            class="dish-row"
            :class="{ 'can-order': cart, 'with-amount': amount(item.dishid) }"
          >
            <dt>
              <button
                type="button"
                class="dish dataIn"
                :data-dish="item.dishid"
                :aria-label="item.dName"
                :aria-describedby="'cost-' + item.dishid"
                aria-haspopup="dialog"
                @click="view(item, $event)"
              >
                <DishPicture :dish="item" />
                <span class="dish-info">
                  <span class="dish-title"
                    ><b>{{ item.dName }}</b
                    ><ChevronRight :size="15" aria-hidden="true"
                  /></span>
                  <span class="dish-summary" v-if="item.dDescribe">{{ item.dDescribe }}</span>
                  <span class="dish-meta" v-if="(item.dIsHot ?? 0) > 0 || item.dSubCount">
                    <span v-if="(item.dIsHot ?? 0) > 0">人气</span>
                    <span class="dpNum" v-if="item.dSubCount">{{ item.dSubCount }} 人点过</span>
                  </span>
                  <span v-if="custom(item.dishid)" class="custom-count"
                    >另有 {{ custom(item.dishid) }} 份指定做法</span
                  >
                  <DishPrice :id="'cost-' + item.dishid" :dish="item" />
                </span>
              </button>
            </dt>
            <dd
              v-if="cart"
              class="menu-stepper btn"
              @pointerup="stop"
              @pointercancel="cancel"
              @contextmenu.prevent
            >
              <template v-if="amount(item.dishid)">
                <button
                  type="button"
                  :aria-label="'减少' + item.dName"
                  class="minus"
                  :disabled="saving || loading"
                  @pointerdown="press(item.dishid, -1, $event)"
                  @click="change(item.dishid, -1)"
                >
                  <Minus :size="16" />
                </button>
                <span :class="{ preview: preview?.id === item.dishid }" aria-live="polite">{{
                  preview?.id === item.dishid ? preview.quantity : amount(item.dishid)
                }}</span>
              </template>
              <button
                type="button"
                :aria-label="'增加' + item.dName"
                class="add"
                :disabled="saving || loading || amount(item.dishid) >= 999"
                @pointerdown="press(item.dishid, 1, $event)"
                @click="change(item.dishid, 1)"
              >
                <Plus :size="18" />
              </button>
            </dd>
          </dl>
          <p class="empty" v-if="!dishes.length">本分类暂无可点菜品</p>
        </article>
      </section>
    </section>
    <div class="notice" v-else-if="failure" role="alert">
      <Utensils :size="27" aria-hidden="true" />
      <p>{{ failure }}</p>
      <button type="button" @click="refresh" v-if="eid && !entryError">重试</button>
    </div>
    <div class="notice" v-else-if="!loading" role="status">
      <Utensils :size="27" aria-hidden="true" />
      <p>当前没有可点的菜品</p>
    </div>
    <div v-if="loading" class="notice" :class="{ updating: menu }" role="status">
      <VanLoading color="#35634e" size="21px" />正在更新菜单…
    </div>
    <footer class="basket-dock footFix footLeft" v-if="menu && (cart || access)">
      <p v-if="cartError && !show" class="menu-warning" role="alert">{{ cartError }}</p>
      <button
        v-if="cart"
        ref="basketButton"
        class="basket-button btn_change"
        :disabled="saving || loading"
        aria-label="我的餐车"
        aria-haspopup="dialog"
        @click="openBasket"
      >
        <span class="basket-emblem"
          ><ShoppingBasket :size="22" aria-hidden="true" /><b v-if="cart.rows.length">{{
            cart.rows.length
          }}</b></span
        >
        <span class="basket-total" v-if="cart.rows.length && total !== null"
          ><small>¥</small>{{ total }}</span
        >
        <span class="basket-hint" v-else>{{ cart.rows.length ? '请核对菜品' : '餐车还是空的' }}</span>
        <span class="basket-action">我的餐车 <ArrowRight :size="16" aria-hidden="true" /></span>
      </button>
      <button
        v-else-if="
          live && eid && branchId && ['登录后可点餐', '请使用本店的顾客账号点餐'].includes(access)
        "
        type="button"
        class="access-note"
        @click="signIn"
      >
        {{ access }} · 前往登录
      </button>
      <p v-else class="access-note">{{ access }}</p>
    </footer>
  </main>
  <MealBasket
    v-if="basketOpen && session && cart && menu"
    :api="api"
    :branch-id="branchId"
    :cart="cart"
    :addition="addition"
    :menu="menu"
    :session="session"
    :example="example"
    @history="emit('history')"
    @submitted="emit('submitted', $event)"
    @update="cart = $event"
    @close="closeBasket"
  />
  <VanPopup
    v-model:show="show"
    teleport="body"
    class="dish-detail"
    position="bottom"
    round
    :duration="0.22"
    :close-on-click-overlay="!saving"
    aria-modal="true"
    aria-label="菜品详情"
    @opened="closeButton?.focus({ preventScroll: true })"
    @closed="returned"
    @keydown.esc="dismiss"
  >
    <button type="button" class="close" ref="closeButton" aria-label="关闭详情" @click="dismiss">
      <X :size="19" aria-hidden="true" />
    </button>
    <template v-if="dish">
      <DishPicture :dish="dish" large />
      <div class="details content">
        <h2>{{ dish.dName }}</h2>
        <DishPrice :dish="dish" />
        <h3 v-if="dish.dTaste" class="dish-meta">口味 · {{ dish.dTaste }}</h3>
        <p class="dish-meta" v-if="(dish.dIsHot ?? 0) > 0 || dish.dSubCount">
          <span v-if="(dish.dIsHot ?? 0) > 0">人气</span>
          <span v-if="dish.dSubCount">{{ dish.dSubCount }} 人点过</span>
        </p>
        <p v-if="dish.dDescribe" class="description">{{ dish.dDescribe }}</p>
        <form v-if="cart" class="dish-form" @submit.prevent="saveDish">
          <label
            >制作要求<input
              v-model="mark"
              name="special_mark"
              placeholder="选填，不同做法分开计数"
              maxlength="255"
              :disabled="saving"
          /></label>
          <p class="quantity-note" v-if="currentAmount">
            餐车已有 {{ currentAmount }} 份，保存后改为填写的份数。
          </p>
          <div class="edit-actions">
            <div class="edit-count">
              <button
                type="button"
                aria-label="减少份数"
                :disabled="saving || Number(portions) <= 1"
                @click="stepPortions(-1)"
              >
                <Minus :size="18" />
              </button>
              <input
                v-model.number="portions"
                name="o2uNum"
                aria-label="份数"
                inputmode="numeric"
                type="number"
                min="1"
                max="999"
                step="1"
                required
                :disabled="saving"
                @input="edited = true"
              />
              <button
                type="button"
                aria-label="增加份数"
                :disabled="saving || Number(portions) >= 999"
                @click="stepPortions(1)"
              >
                <Plus :size="18" />
              </button>
            </div>
            <button type="submit" class="add-order" :disabled="saving">保存到餐车</button>
          </div>
        </form>
        <p class="menu-warning" role="alert" v-if="cartError">{{ cartError }}</p>
      </div>
    </template>
    <div v-else-if="detailError" class="notice" role="alert">{{ detailError }}</div>
    <div v-else class="notice" role="status">
      <VanLoading color="#35634e" size="24px" />正在加载详情…
    </div>
  </VanPopup>
</template>
