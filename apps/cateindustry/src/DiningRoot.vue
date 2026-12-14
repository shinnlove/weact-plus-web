<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { cateringClient } from '@weact/api'
import App from './App.vue'
import MealOrders from './MealOrders.vue'
import { menuEntry, type Addition } from './menuEntry'

const props = defineProps<{
  api: ReturnType<typeof cateringClient>
  entry: ReturnType<typeof menuEntry>
}>()

// 保留微动的菜单 / 餐车 / 历史 / 详情路径语义。独立 HTML 使用 hash，
// 联合演示的 srcdoc 不改宿主地址。扫码参数只由入口处理一次。
const root = '/CateOrder/'
const initial = props.entry.initialRoute
const context = new URLSearchParams()
if (props.entry.eid) context.set('e_id', props.entry.eid)
if (props.entry.branchId) context.set('subbranch_id', props.entry.branchId)
if (props.entry.navId) context.set('nav_id', props.entry.navId)
if (props.entry.category) context.set('category', props.entry.category)
const store = ref(props.entry.branchId)
const first = ref(true)
const submitted = ref(false)
const basket = ref(false)
const addition = ref<Addition>()
const current = ref(parse(initial))
function parse(route: string) {
  const [path, query] = route.split('?')
  const q = new URLSearchParams(query)
  const key = q.get('oid') || ''
  const oid = path === root + 'orderInfo' && key.trim() === key && key.length <= 32 ? key : ''
  const n = Number(q.get('page'))
  const page = Number.isSafeInteger(n) && n > 0 && n <= 100000 ? n : 1
  return { orders: path === root + 'historyOrder' || path === root + 'orderInfo', oid, page }
}
const menu = computed(() => ({
  ...props.entry,
  branchId: store.value,
  tableId: first.value ? props.entry.tableId : '',
  navId: store.value === props.entry.branchId ? props.entry.navId : '',
  category: store.value === props.entry.branchId ? props.entry.category : '',
  example:
    props.entry.eid === 'demo-cafe' && store.value === 'cafe-jinhua' && __WEACT_BACKEND__ !== 'api',
}))
function enter(route: string, replace = false) {
  submitted.value = false
  first.value = false
  current.value = parse(route)
  if (location.protocol === 'about:') return
  const hash = '#' + route
  if (location.hash === hash) return
  const url = new URL(location.href)
  url.hash = hash
  // 从历史餐单返回其他门店时，不能让扫码入口原有 sid、分类与新店的 hash 冲突。
  if (store.value !== props.entry.branchId) {
    for (const key of ['sid', 'subbranch_id', 'nav_id', 'nav', 'category', 'tid', 'table_id'])
      url.searchParams.delete(key)
  }
  try {
    if (replace) history.replaceState(null, '', url)
    else history.pushState(null, '', url)
  } catch {
    location.hash = hash
  }
}
function orders(page = 1) {
  const q = new URLSearchParams(context)
  q.set('page', String(page))
  enter(root + 'historyOrder?' + q)
}
function detail(oid: string, page = 1) {
  const q = new URLSearchParams(context)
  q.set('oid', oid)
  q.set('page', String(page))
  enter(root + 'orderInfo?' + q)
}
function confirmed(oid: string) {
  detail(oid)
  submitted.value = true
}
function setBranch(branchId: string) {
  if (store.value === branchId) return
  store.value = branchId
  if (branchId) context.set('subbranch_id', branchId)
  else context.delete('subbranch_id')
  context.delete('nav_id')
  context.delete('category')
  if (menu.value.navId) context.set('nav_id', menu.value.navId)
  if (menu.value.category) context.set('category', menu.value.category)
}
function backToMenu(withBasket = false, branchId?: string, previous?: Addition) {
  addition.value = previous
  basket.value = withBasket
  if (branchId) setBranch(branchId)
  enter('/MenuView/menu?' + context, withBasket)
}
function sync() {
  const entry = menuEntry(__WEACT_BACKEND__ !== 'api')
  if (!entry.entryError && entry.eid === props.entry.eid) setBranch(entry.branchId)
  addition.value = undefined
  submitted.value = false
  first.value = false
  basket.value = false
  current.value = parse(location.hash.slice(1))
}
onMounted(() => window.addEventListener('hashchange', sync))
onBeforeUnmount(() => window.removeEventListener('hashchange', sync))
</script>

<template>
  <MealOrders
    v-if="current.orders && !entry.entryError && (!first || !entry.tableId)"
    :key="current.oid + '-' + current.page"
    :api="api"
    :oid="current.oid"
    :submitted="submitted"
    :page="current.page"
    :eid="entry.eid"
    :branch-id="store"
    :example="menu.example"
    @history="orders"
    @detail="detail"
    @menu="(branch?: string) => backToMenu(false, branch)"
    @basket="(branch?: string) => backToMenu(true, branch)"
    @extra="(branch, previous) => backToMenu(false, branch, previous)"
  />
  <App
    v-else
    :key="store"
    :api="api"
    :eid="menu.eid"
    :branch-id="menu.branchId"
    :nav-id="menu.navId"
    :category="menu.category"
    :table-id="menu.tableId"
    :entry-error="menu.entryError"
    :example="menu.example"
    :open-cart="basket"
    :addition="addition"
    @submitted="confirmed"
    @history="orders"
  />
</template>
