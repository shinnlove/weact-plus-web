import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { MerchantApi, Movement, Profile } from '@weact/api'
import { stockOffice, type Decision } from './stockOffice'
import { message } from './useStock'

export const labels = {
  pending: '待收货',
  received: '已收货',
  cancelled: '已撤销',
  rejected: '已拒收',
} as const
export const tags = {
  pending: 'warning',
  received: 'success',
  cancelled: 'info',
  rejected: 'danger',
} as const
export function dateLabel(value: string) {
  const date = new Date(value)
  return Number.isFinite(date.getTime())
    ? date.toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }).slice(0, 16)
    : value
}

export function useMovementRows({ api, profile }: { api: MerchantApi; profile: Profile }) {
  const route = useRoute()
  const stock = stockOffice(api, profile)
  const rows = ref<Movement[]>([])
  const loading = ref(false),
    failure = ref(''),
    pending = ref('')
  const more = ref(false),
    onlyPending = ref(false)
  const detailId = computed(() => (typeof route.query.id === 'string' ? route.query.id : ''))
  let loaded = 0,
    version = 0
  async function load(append = false) {
    const request = ++version
    loading.value = true
    failure.value = ''
    let page = append ? loaded + 1 : 1
    const records = new Map((append ? rows.value : []).map((m) => [m.id, m]))
    try {
      // 按需翻页。打开带单号的链接时，查到该单或读到末页再展示结果。
      do {
        const result = await stock.ledger(page, onlyPending.value)
        if (request !== version) return
        const previous = records.size
        for (const row of result.rows) records.set(row.id, row)
        if (result.more && records.size === previous) throw Error('调拨记录未更新，请刷新重试')
        more.value = result.more
        loaded = page++
      } while (more.value && detailId.value && !records.has(detailId.value))
      rows.value = Array.from(records.values())
    } catch (error) {
      if (request === version) failure.value = message(error)
    } finally {
      if (request === version) loading.value = false
    }
  }
  onMounted(() => load())
  onUnmounted(() => {
    version++
  })
  watch(onlyPending, () => load())
  watch(detailId, (id) => {
    if (id && !rows.value.some((row) => row.id === id)) void load()
  })

  async function settle(row: Movement, decision: Decision) {
    if (pending.value || loading.value) return
    const admin = profile.scope === 'admin'
    const cancel = decision === 'cancelled',
      receive = decision === 'received'
    const action = cancel ? (admin ? '撤销分拨单' : '撤销调拨') : receive ? '确认收货' : '拒收'
    const description = receive
      ? '确认货物已到仓并核对无误？收货后计入可用库存。'
      : cancel
        ? '撤销后将恢复发货仓库存，请先确认货物未发出。'
        : '拒收后将退回发货仓，请先核对货物。'
    const total = row.lines.reduce((n, line) => n + line.quantity, 0)
    pending.value = row.id
    try {
      await ElMessageBox.confirm(
        row.id +
          ' · ' +
          row.sourceName +
          ' → ' +
          row.targetName +
          ' · ' +
          row.productName +
          ' × ' +
          total +
          '。' +
          description,
        action,
        {
          type: receive ? 'info' : 'warning',
          confirmButtonText: cancel && admin ? '确认撤销' : receive || cancel ? action : '确认拒收',
          cancelButtonText: '取消',
        },
      )
      const result = await stock.settle(row, decision)
      rows.value =
        onlyPending.value && detailId.value !== row.id
          ? rows.value.filter((m) => m.id !== row.id)
          : rows.value.map((m) => (m.id === row.id ? result : m))
      ElMessage.success(receive ? '收货成功，已更新库存' : labels[decision] + '，库存已退回发货仓')
    } catch (error) {
      if (error === 'cancel' || error === 'close') return
      ElMessage.error(message(error))
      await load()
    } finally {
      pending.value = ''
    }
  }
  return {
    rows,
    loading,
    failure,
    pending,
    detailId,
    more,
    onlyPending,
    load,
    settle,
    canCreate: stock.canCreate,
  }
}
