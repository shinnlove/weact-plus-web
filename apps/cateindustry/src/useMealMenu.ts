import { computed, ref } from 'vue'
import type { cateringClient, CateMenu, MealCart, MealSession } from '@weact/api'
import { clearTableParameter } from './menuEntry'

export function useMealMenu(props: {
  api: ReturnType<typeof cateringClient>
  eid: string
  branchId: string
  tableId: string
}) {
  const { api, eid, branchId } = props
  const session = ref<MealSession>()
  const cart = ref<MealCart>()
  const pendingTable = ref(props.tableId)
  const saving = ref(false)
  const cartError = ref('')
  const access = ref('')

  async function readCart() {
    access.value = ''
    if (!branchId) {
      access.value = '请从门店入口进入点餐'
      return
    }
    try {
      const actor = await api.session()
      if (!actor.authenticated || actor.role !== 'CUSTOMER' || !actor.userId || actor.tenantId !== eid) {
        session.value = undefined
        cart.value = undefined
        access.value = actor.authenticated ? '请使用本店的顾客账号点餐' : '登录后可点餐'
        return
      }
      session.value = actor
      // 待确认的扫码链接不允许写餐车，跳过也不应清掉先前的桌号。
      if (!pendingTable.value) cart.value = await api.cart(branchId)
    } catch (error) {
      session.value = undefined
      cart.value = undefined
      access.value =
        (error as { status?: number }).status === 401 ? '登录后可点餐' : '点餐信息读取失败，请刷新菜单'
    }
  }

  async function finishScan(accept: boolean) {
    if (saving.value || !pendingTable.value || !session.value) return
    saving.value = true
    cartError.value = ''
    try {
      if (accept) await api.scanTable(branchId, pendingTable.value)
      pendingTable.value = ''
      clearTableParameter()
      await readCart()
    } catch (e) {
      cartError.value = e instanceof Error ? e.message : '桌号确认失败，请重试。'
    } finally {
      saving.value = false
    }
  }

  const rows = computed(() => cart.value?.rows ?? [])
  const amount = (id: string, mark = '') =>
    rows.value.find((row) => row.cate_id === id && row.special_mark === mark.trim())?.amount ?? 0
  const custom = (id: string) =>
    rows.value
      .filter((row) => row.cate_id === id && row.special_mark)
      .reduce((sum, row) => sum + row.amount, 0)
  // 角标按可售菜品种数统计。同菜两种制作要求算一款，餐车中依然是两行。
  function counts(menu?: CateMenu) {
    const ids = new Set(
      rows.value.filter((row) => row.amount > 0 && row.available).map((row) => row.cate_id),
    )
    const groups = new Map<string, number>()
    for (const item of menu?.dishes ?? [])
      if (ids.has(item.dishid)) groups.set(item.categoryId, (groups.get(item.categoryId) ?? 0) + 1)
    return groups
  }
  const total = computed(() => {
    let cents = 0
    for (const row of rows.value) {
      if (!row.available || row.unit_price === null || !Number.isFinite(row.unit_price)) return null
      cents += Math.round(row.unit_price * 100) * row.amount
    }
    return (cents / 100).toFixed(2).replace(/\.00$/, '')
  })

  async function save(id: string, quantity: number, mark = '') {
    if (!cart.value || saving.value || !Number.isInteger(quantity) || quantity < 0 || quantity > 999)
      return false
    saving.value = true
    cartError.value = ''
    try {
      if (quantity === 0) await api.removeLast(branchId, id, mark)
      else await api.setQuantity(branchId, id, quantity, mark.trim())
      cart.value = await api.cart(branchId)
      // Java 的 removeLast 仅在仍剩一份时删除，过期操作也可能返回 code=0。
      if (amount(id, mark) !== quantity) {
        cartError.value = '餐车已变化，请核对最新份数。'
        return false
      }
      return true
    } catch (e) {
      cartError.value = e instanceof Error ? e.message : '餐车更新失败，请刷新重试。'
      await readCart()
      return false
    } finally {
      saving.value = false
    }
  }
  return {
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
  }
}
