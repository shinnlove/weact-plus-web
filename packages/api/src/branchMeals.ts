import type { MealHistoryRow, MealOrderLine } from './catering'
import { spring, type WireOptions } from './trade'

export interface BranchMeal extends MealHistoryRow {
  nickname?: string | null
  pay_indeed?: number | null
  send_address: string | null
  remark: string | null
}

export interface BranchMealDetail {
  order: Pick<
    BranchMeal,
    | 'order_id'
    | 'receive_status'
    | 'is_payed'
    | 'is_send'
    | 'pay_method'
    | 'total_price'
    | 'fullyReturned'
  >
  rows: MealOrderLine[]
}

export interface BranchBill {
  sessionId: string
  orderIds: string[]
  amountFen: number
  payMethod: 1 | 3
  fingerprint: string
}

export interface BranchReceipt {
  billId: string
  collectionId: string
  amountFen: number
  payMethod: 1 | 3
}

export type StaffTarget = { orderId: string; mode: 'append' | 'new' }
export type StaffMenu = {
  tableId: string | null
  dishes: { dishId: string; category: string; name: string; unitName: string; unitPrice: number }[]
}
type StaffOrder = StaffTarget & {
  requestId: string
  tableId: string | null
  items: { dishId: string; amount: number; specialMark: string; unitPrice: number }[]
}
type StaffReturn = {
  orderId: string
  lineId: string
  expectedAmount: number
  expectedTotalFen: number
  quantity: number
  requestId: string
}
type StaffReceipt = { orderId: string; roundNo: number; amountFen: number }

type Saved = { errCode: 0; errMsg: 'ok' }
const orders = '/Subbranch/CateOrder/'
const bills = '/Subbranch/CateBill/'
const orderQuery = (id: string) => '?' + new URLSearchParams({ order_id: id })
const present = (v: unknown): v is string => typeof v === 'string' && !!v.trim()

function checkPreview(id: string, bill: BranchBill) {
  if (
    !present(bill.sessionId) ||
    !Array.isArray(bill.orderIds) ||
    !bill.orderIds.includes(id) ||
    !bill.orderIds.every(present) ||
    new Set(bill.orderIds).size !== bill.orderIds.length ||
    !Number.isSafeInteger(bill.amountFen) ||
    bill.amountFen <= 0 ||
    (bill.payMethod !== 1 && bill.payMethod !== 3) ||
    !present(bill.fingerprint) ||
    !/^[a-f0-9]{64}$/.test(bill.fingerprint)
  )
    throw new Error('合结预览与所选餐单不符，请重新核对。')
}

export function branchMealClient(options: WireOptions) {
  const request = spring(options, (session) => {
    if (session.role !== 'BRANCH' || !session.userId || !session.tenantId)
      throw Object.assign(new Error('请使用分店账号登录。'), { status: 403 })
  })

  async function save(action: string, form: Record<string, string>) {
    const result = await request<Saved>(orders + action, new URLSearchParams(form))
    if (result.errCode !== 0 || result.errMsg !== 'ok')
      throw new Error('未取得餐单操作确认，请刷新并核对餐单状态。')
    return result
  }

  return {
    async staffIdentity(userId: string, branchId: string, tenantId: string) {
      const session = await request<{
        authenticated: boolean
        role: string
        userId: string
        tenantId: string
        branchId: string
      }>('/auth/status')
      if (
        !session.authenticated ||
        session.role !== 'BRANCH' ||
        session.userId !== userId ||
        session.branchId !== branchId ||
        session.tenantId !== tenantId
      )
        throw new Error('登录账号已变化，请重新进入。')
    },
    staffMenu({ orderId, mode }: StaffTarget) {
      const query = new URLSearchParams({ order_id: orderId, mode })
      return request<StaffMenu>(orders + 'staffMenu?' + query)
    },
    async staffOrder({ orderId, mode, tableId, items, requestId }: StaffOrder) {
      const form = new URLSearchParams({ orderId, mode, tableId: tableId ?? '' })
      let total = 0
      items.forEach(({ dishId, amount, unitPrice, specialMark }, i) => {
        const prefix = 'items[' + i + '].'
        form.set(prefix + 'dishId', dishId)
        form.set(prefix + 'amount', String(amount))
        form.set(prefix + 'unitPrice', String(unitPrice))
        form.set(prefix + 'specialMark', specialMark)
        total += Math.round(unitPrice * 100) * amount
      })
      const result = await request<StaffReceipt>(orders + 'staffOrder', form, requestId)
      if (
        !present(result.orderId) ||
        !Number.isSafeInteger(result.roundNo) ||
        result.roundNo < 1 ||
        result.amountFen !== total ||
        (mode === 'new' && result.roundNo !== 1)
      )
        throw new Error('代点回执与预览不符，请核对原单。')
      return result
    },
    async returnLine({
      orderId,
      lineId,
      expectedAmount,
      expectedTotalFen,
      quantity,
      requestId,
    }: StaffReturn) {
      const form = new URLSearchParams({
        orderId,
        lineId,
        expectedAmount: String(expectedAmount),
        expectedTotalFen: String(expectedTotalFen),
        quantity: String(quantity),
      })
      const result = await request<StaffReceipt>(orders + 'returnLine', form, requestId)
      if (result.orderId !== orderId || !Number.isSafeInteger(result.amountFen) || result.amountFen < 0)
        throw new Error('退菜回执异常，请核对原单。')
      return result
    },
    list(page = 1, rows = 20, search = '') {
      const query = new URLSearchParams({ page: String(page), rows: String(rows) })
      if (search) query.set('searchcontent', search)
      const path = search ? 'conditionSearchOrder' : 'read'
      return request<{ total: number; rows: BranchMeal[] }>(orders + path + '?' + query)
    },
    async detail(id: string) {
      const detail = await request<BranchMealDetail>(orders + 'getOrderDetail' + orderQuery(id))
      if (detail.order?.order_id !== id || !Array.isArray(detail.rows))
        throw new Error('餐单详情与所选餐单不符，请刷新。')
      return detail
    },
    newCount: () => request<{ errCode: 0; newordernumber: number }>(orders + 'checkNewOrder'),
    receive: (ids: string[]) => save('orderReceiveConfirm', { orderlist: ids.join(',') }),
    serve: (ids: string[]) => save('sendAllConfirm', { orderlist: ids.join(',') }),
    remark: (id: string, remark: string) => save('remarkOrder', { oid: id, remark }),
    collect(id: string, method: 1 | 3) {
      if (method !== 1 && method !== 3) throw new Error('仅可确认现金或线下刷卡。')
      return save('orderPayedConfirm', { order_id: id, pay_method: String(method) })
    },
    async preview(id: string) {
      const bill = await request<BranchBill>(bills + 'preview' + orderQuery(id))
      checkPreview(id, bill)
      return bill
    },
    async confirm(id: string, bill: BranchBill, key: string) {
      checkPreview(id, bill)
      if (!present(key) || !/^[!-~]{1,64}$/.test(key)) throw new Error('合结请求标识无效。')
      const { fingerprint, payMethod, amountFen } = bill
      // 金额和应收餐单集合由服务端按用餐记录重算，客户端只回传原预览指纹。
      const form = new URLSearchParams({ order_id: id, fingerprint, pay_method: String(payMethod) })
      const receipt = await request<BranchReceipt>(bills + 'confirm', form, key)
      if (
        !present(receipt.billId) ||
        !present(receipt.collectionId) ||
        receipt.amountFen !== amountFen ||
        receipt.payMethod !== payMethod
      )
        throw new Error('合结回执与预览不符，请核对收款记录，切勿重复收款。')
      return receipt
    },
  }
}
