import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import type { MerchantApi, Movement, Profile, Sku } from '@weact/api'
import { links } from './navigation'
import { stockOffice, type Destination, type StockItem } from './stockOffice'

type Props = { api: MerchantApi; profile: Profile }
export const hasProducts = (profile: Profile) => links(profile.menus).some((m) => m.path === '/products')
export const message = (error: unknown) =>
  error instanceof Error ? error.message : '请求失败，请刷新后重试'

export function useStock({ api, profile }: Props) {
  const stock = stockOffice(api, profile)
  const admin = profile.scope === 'admin'
  const back = hasProducts(profile) ? '/products' : '/dashboard'
  const route = useRoute()
  const router = useRouter()
  const products = ref<StockItem[]>([])
  const targets = ref<Destination[]>([])
  const productId = ref('')
  const targetId = ref<string>()
  const quantities = ref<Record<string, string>>({})
  const note = ref('')
  const loading = ref(false),
    submitting = ref(false)
  const loadError = ref(''),
    submitError = ref('')
  const receipts = ref<Movement[]>([])
  const page = ref(1),
    term = ref(''),
    more = ref(false)
  const product = computed(() => products.value.find((p) => p.id === productId.value))
  const target = computed(() => targets.value.find((s) => s.id === targetId.value))
  const accepts = (id: string) => !target.value?.accepts || target.value.accepts.includes(id)

  async function choose(id: string) {
    productId.value = id
    quantities.value = {}
    note.value = ''
    submitError.value = ''
    receipts.value = []
    targets.value = []
    targetId.value = undefined
    if (product.value) targets.value = await stock.destinations(product.value)
  }
  async function load(next = page.value, query = term.value, requested = productId.value) {
    if (loading.value || submitting.value) return
    loading.value = true
    loadError.value = ''
    try {
      const data = await stock.catalog(query, next)
      page.value = next
      term.value = query
      products.value = data.items
      more.value = data.more
      const selected = requested
        ? data.items.find((p) => p.id === requested)
        : (admin ? undefined : data.items.find((p) => p.skus.some((s) => s.stock > 0))) || data.items[0]
      await choose(selected?.id || '')
      if (requested && !selected) submitError.value = '未找到指定商品，请重新选择。'
    } catch (error) {
      loadError.value = message(error)
    } finally {
      loading.value = false
    }
  }
  function followQuery() {
    const requested = typeof route.query.productId === 'string' ? route.query.productId : ''
    if (requested && requested === productId.value) return
    void load(1, requested, requested)
  }
  onMounted(followQuery)
  watch(() => route.query.productId, followQuery)
  async function changeProduct(id: string) {
    if (loading.value || submitting.value || id === productId.value) return
    loading.value = true
    try {
      await choose(id)
      if (admin) await router.replace({ query: { ...route.query, productId: id } })
    } catch (error) {
      loadError.value = message(error)
    } finally {
      loading.value = false
    }
  }
  const validAmount = (sku: Sku) => {
    const raw = quantities.value[sku.id]?.trim() || '0'
    const num = Number(raw)
    return (
      /^\d+$/.test(raw) &&
      Number.isSafeInteger(num) &&
      (num === 0 || (num <= sku.stock && accepts(sku.id)))
    )
  }
  const rows = computed(() =>
    (product.value?.skus || []).map((sku) => ({
      sku,
      quantity: Number(quantities.value[sku.id] || 0),
      valid: validAmount(sku),
    })),
  )
  const invalid = computed(() => rows.value.some((r) => !r.valid))
  const lines = computed(() =>
    rows.value
      .filter((r) => r.valid && r.quantity > 0)
      .map(({ sku, quantity }) => ({ skuId: sku.id, quantity })),
  )
  const total = computed(() => lines.value.reduce((n, l) => n + l.quantity, 0))
  const ready = computed(
    () =>
      stock.canCreate &&
      !!target.value &&
      !invalid.value &&
      total.value > 0 &&
      !loading.value &&
      !submitting.value &&
      !receipts.value.length,
  )
  const selectNumber = (event: FocusEvent) => {
    if (event.target instanceof HTMLInputElement) event.target.select()
  }
  async function submit() {
    if (!ready.value || !product.value || !target.value) return
    const item = product.value
    submitting.value = true
    submitError.value = ''
    const saved: Movement[] = []
    try {
      await stock.dispatch(
        { productId: item.id, targetId: target.value.id, lines: lines.value, note: note.value.trim() },
        (m) => saved.push(m),
      )
      receipts.value = saved
    } catch (error) {
      // Java 逐规格落单。若后续请求失败，仅未确认的数量可再次提交。
      for (const receipt of saved)
        for (const line of receipt.lines) {
          const sku = item.skus.find((s) => s.id === line.skuId)
          if (sku) {
            sku.stock -= line.quantity
            if (receipt.status === 'pending') sku.outbound += line.quantity
          }
          delete quantities.value[line.skuId]
        }
      submitError.value =
        (saved.length ? '已成功出库 ' + saved.map((m) => m.id).join('、') + '，请核对其余规格。' : '') +
        message(error)
    } finally {
      submitting.value = false
    }
    if (admin && saved.length && receipts.value.length && route.path === '/allocate') {
      ElMessage.success('分拨单已提交 ' + saved.map((m) => m.id).join('、'))
      await router.replace({
        path: '/movements',
        query: { id: saved.length === 1 ? saved[0].id : undefined },
      })
    }
  }
  return {
    stock,
    products,
    product,
    productId,
    targetId,
    target,
    targets,
    quantities,
    note,
    rows,
    invalid,
    lines,
    total,
    ready,
    term,
    page,
    more,
    receipts,
    loading,
    submitting,
    loadError,
    submitError,
    load,
    changeProduct,
    selectNumber,
    submit,
    validAmount,
    accepts,
    back,
  }
}
