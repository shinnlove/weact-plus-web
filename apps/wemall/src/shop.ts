import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { showToast } from 'vant'
import {
  createMallClient,
  type MallProduct,
  type MallSelection,
  type MallGuide,
  type Store,
} from '@weact/api'
import { customerSession, shopLink, currentShop } from './live/context'
import type { ShopApi } from './live'
import { errorText } from './format'

export const demo = __WEACT_BACKEND__ !== 'api'
export let api: ShopApi
let prefix = 'weact:wemall:demo:'
export async function profileCenter() {
  if (__WEACT_BACKEND__ === 'api') return (await import('./live/member')).readProfile(currentShop())
  return api.memberCenter()
}
export async function connect() {
  if (__WEACT_BACKEND__ === 'api') {
    const session = await customerSession()
    if (!session) return false
    prefix = 'weact:wemall:live:' + session.key + ':'
    api = (await import('./live')).liveMall(session.context)
    return true
  }
  let adapter
  if (__WEACT_BACKEND__ === 'offline') {
    adapter = (await import('@weact/mocks')).offlineAdapter('wemall')
  } else if (__WEACT_BACKEND__ === 'msw') {
    await (await import('@weact/mocks/worker')).startWorker('wemall')
  }
  api = createMallClient({ token: () => 'wemall-demo', adapter, mock: true })
  return true
}

type Item = MallSelection['items'][number]
type CartLine = Item & { name: string; color: string; size: string }
type CheckoutDraft = { storeId: string; items: Item[]; fromCart: boolean; requestId: string }
const local = (field: string, id: string) => prefix + field + ':' + encodeURIComponent(id)
function savedList<T>(key: string, valid: (entry: T) => boolean): T[] {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(data) ? data.filter(valid) : []
  } catch {
    return []
  }
}
function validItem(line: Item) {
  return (
    !!line &&
    !!line.cartid &&
    typeof line.productId === 'string' &&
    typeof line.skuId === 'string' &&
    Number.isSafeInteger(line.quantity) &&
    line.quantity > 0
  )
}
function restoreDraft(): CheckoutDraft | undefined {
  try {
    const data = JSON.parse(sessionStorage.getItem(prefix + 'checkout') || 'null')
    if (
      data &&
      typeof data.storeId === 'string' &&
      typeof data.requestId === 'string' &&
      Array.isArray(data.items) &&
      data.items.length &&
      data.items.every(validItem)
    )
      return data
  } catch {
    /* A fresh checkout replaces stale or incomplete selections. */
  }
}
function saveList(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    showToast('浏览器存储不足，当前修改只在本次访问有效')
  }
}
export const available = (p: MallProduct) => p.skus.reduce((sum, sku) => sum + sku.stock, 0)
export const productPath = (id: string) => '/product/' + encodeURIComponent(id)
export const orderPath = (id: string) => '/orders/' + encodeURIComponent(id)

export const useShop = defineStore('wemall', () => {
  const sheet = ref<'' | 'guide' | 'store'>('')
  const loading = ref(false)
  const ready = ref(false)
  const failure = ref('')
  const stores = ref<Store[]>([])
  const storeId = ref('')
  const store = computed(() => stores.value.find((s) => s.id === storeId.value))
  const online = computed(() => storeId.value === 'online')
  const guides = ref<MallGuide[]>([])
  const guide = computed(() => guides.value.find((g) => g.selected))
  const guideId = computed(() => guide.value?.id || '')
  const products = ref<MallProduct[]>([])
  const likes = ref<string[]>([])
  const cart = ref<CartLine[]>([])
  const count = computed(() => cart.value.reduce((sum, line) => sum + line.quantity, 0))
  const draft = ref(restoreDraft())
  const catalog = computed(() => new Map(products.value.map((p) => [p.id, p])))
  const cartRows = computed(() =>
    cart.value.map((line) => {
      const product = catalog.value.get(line.productId)
      const sku = product?.skus.find((s) => s.id === line.skuId)
      const limit = sku?.stock || 0
      return { line, product, sku, limit, valid: line.quantity <= limit }
    }),
  )

  let refreshId = 0
  async function readCart(id: string): Promise<CartLine[]> {
    return (await api.trade.cart(id)).map((row) => ({
      cartid: row.cart_id,
      productId: row.product_id,
      skuId: row.sku_id,
      quantity: row.amount,
      name: row.product_name,
      color: row.product_color,
      size: row.product_size,
    }))
  }
  async function refresh() {
    const id = storeId.value
    const revision = ++refreshId
    const [result, rows] = await Promise.all([api.products(id), readCart(id)])
    if (id === storeId.value && revision === refreshId) {
      cart.value = rows
      products.value = result.filter((p) => p.storeId === id)
    }
  }
  async function loadStore(id: string) {
    const [items, rows, sales] = await Promise.all([
      api.products(id),
      readCart(id),
      id === 'online' ? [] : api.guides(id),
    ])
    const assigned = sales.filter((g) => g.storeId === id)
    refreshId++
    products.value = items.filter((p) => p.storeId === id)
    guides.value = assigned
    likes.value = savedList<string>(local('favorites', id), (v) => typeof v === 'string')
    cart.value = rows
    storeId.value = id
    localStorage.setItem(prefix + 'store', id)
  }
  async function start() {
    loading.value = true
    failure.value = ''
    try {
      stores.value = await api.stores()
      if (!stores.value.length) throw new Error('暂无可选门店')
      const id = demo ? localStorage.getItem(prefix + 'store') || 'jinhua' : stores.value[0].id
      await loadStore((stores.value.find((s) => s.id === id) || stores.value[0]).id)
      ready.value = true
    } catch (e) {
      failure.value = errorText(e)
    } finally {
      loading.value = false
    }
  }
  async function switchStore(id: string) {
    if (loading.value) return
    loading.value = true
    failure.value = ''
    try {
      if (!demo && id !== storeId.value) {
        location.assign(shopLink(id))
        return
      }
      if (id !== storeId.value) await loadStore(id)
      sheet.value = ''
    } catch (e) {
      failure.value = errorText(e)
    } finally {
      loading.value = false
    }
  }
  // v04 仅在本机记录的导购作为提示。停用、解绑后不恢复，未经确认也不自动绑定。
  function previousGuide(id: string, rows: MallGuide[]) {
    if (rows.some((g) => g.hasPreference || g.selected)) return
    const prev = localStorage.getItem(local('guide', id))
    return rows.find((g) => g.storeId === id && g.id === prev)
  }
  function syncGuides(id: string, rows: MallGuide[]) {
    if (id === storeId.value) guides.value = rows.filter((g) => g.storeId === id)
  }
  function toggleLike(id: string) {
    const liked = likes.value.includes(id)
    likes.value = liked ? likes.value.filter((v) => v !== id) : [id, ...likes.value]
    saveList(local('favorites', storeId.value), likes.value)
    showToast(liked ? '已取消收藏' : '已加入我的收藏')
  }
  async function add(product: MallProduct, skuId: string, quantity: number) {
    const store = storeId.value
    const sku = product.skus.find((s) => s.id === skuId)
    if (!sku || product.storeId !== store) return
    const result = await api.trade.add(store, product.id, skuId, quantity)
    if (storeId.value !== store) return
    const line = {
      cartid: result.cart_id,
      quantity: result.amount,
      productId: product.id,
      skuId,
      name: result.product_name,
      color: sku.color,
      size: sku.size,
    }
    cart.value = [line, ...cart.value.filter((r) => r.cartid !== line.cartid)]
    return line
  }
  async function remove(line: Item) {
    await api.trade.remove(storeId.value, line.cartid!)
    cart.value = cart.value.filter((r) => r.cartid !== line.cartid)
  }
  async function update(line: Item, amount: number) {
    await api.trade.update(storeId.value, line.cartid!, amount)
    line.quantity = amount
  }
  function checkout(items: Item[], fromCart: boolean) {
    const requestId =
      'h5-' +
      Array.from(crypto.getRandomValues(new Uint32Array(4)), (v) =>
        v.toString(16).padStart(8, '0'),
      ).join('')
    draft.value = {
      storeId: storeId.value,
      items: items.map(({ cartid, productId, skuId, quantity }) => ({
        cartid,
        productId,
        skuId,
        quantity,
      })),
      requestId,
      fromCart,
    }
    sessionStorage.setItem(prefix + 'checkout', JSON.stringify(draft.value))
  }
  function finish(submitted: CheckoutDraft) {
    if (submitted.storeId === storeId.value)
      cart.value = cart.value.filter((r) => !submitted.items.some((i) => i.cartid === r.cartid))
    draft.value = undefined
    sessionStorage.removeItem(prefix + 'checkout')
    void refresh().catch(() => showToast('库存暂未刷新，请稍后重试'))
  }
  return {
    stores,
    storeId,
    online,
    store,
    guides,
    guide,
    guideId,
    sheet,
    loading,
    ready,
    failure,
    products,
    cart,
    cartRows,
    count,
    catalog,
    likes,
    draft,
    start,
    refresh,
    switchStore,
    previousGuide,
    syncGuides,
    toggleLike,
    add,
    remove,
    update,
    checkout,
    finish,
  }
})
