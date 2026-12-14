import type { MealHistoryRow, MealOrderDetail } from '@weact/api'
import { cateringStore } from './catering'
import type { Ledger } from './fixtures'
import { fullyReturned, remaining, type Guest, type MealState, type Round } from './meal'
import { paymentLocked } from './mealPayment'
import { fail } from './productRules'

const root = '/CateIndustry/CateOrder/'
const ok = () => ({ errCode: 0, errMsg: 'ok' }) as const
const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
function parameter(fields: URLSearchParams, key: string) {
  return fields.get(key) ?? fail(400, '缺少参数 ' + key)
}

function integer(raw: string) {
  if (!/^[+-]?\d+$/.test(raw.trim())) fail(400, '参数必须为整数')
  return Number(raw)
}

function status(order: Round) {
  return {
    ...(order.staffRequest ? { staffOrdered: true } : {}),
    ...(fullyReturned(order) ? { fullyReturned: true } : {}),
    order_id: order.orderId,
    total_price: order.total,
    receive_status: order.receiveStatus,
    is_outsend: Number(order.delivery),
    is_payed: Number(order.isPayed),
    is_send: Number(order.isSend),
    pay_method: order.payMethod ?? 0,
  }
}

// CateDaoMapper.listCateordermainForHistory 查企业内的本人订单，跨店分页。
// 按原始毫秒排序，返回值按 FLOOR(UNIX_TIMESTAMP(order_time)) 转为秒。
function history(owned: Round[], fields: URLSearchParams) {
  const page = integer(fields.get('page') || '1')
  const rows = integer(fields.get('rows') || '20')
  if (rows < 1 || rows > 100 || page < 1 || page > 100000) fail(400, '分页范围超出限制')
  return {
    rows: owned
      .filter((r) => !r.customerHidden)
      .sort((a, b) => b.orderTime - a.orderTime || byId(b.orderId, a.orderId))
      .slice((page - 1) * rows, page * rows)
      .map((r): MealHistoryRow => ({
        ...status(r),
        visual_number: r.visualNumber,
        order_time: Math.floor(r.orderTime / 1000),
        consume_table_id: r.tableId,
        consume_subbranch_id: r.branchId,
        session_id: r.sessionId,
        round_no: r.roundNo,
      })),
  }
}

export function detail(db: Ledger, order: Round, allowReturns = false): MealOrderDetail {
  const menu = cateringStore(db, order.tenantId, order.branchId)?.menu
  return {
    order: { ...status(order), cus_mark_del: Number(!!order.customerHidden) },
    // 旧单没有名称或单位快照时才查本店菜品，价格始终来自成交明细。
    rows: [...order.lines]
      .sort((a, b) => byId(a.detailId, b.detailId))
      .map((line) => {
        const dish = menu?.dishes.find((d) => d.dishId === line.dishId)
        return {
          cate_id: line.dishId,
          cate_name: line.name ?? dish?.name ?? null,
          unit_name: line.unitName ?? dish?.unitName ?? null,
          price: line.price,
          amount: remaining(line),
          ...(line.returnedAmount ? { returnedAmount: line.returnedAmount } : {}),
          ...(allowReturns && remaining(line) > 0 ? { returnLineId: line.detailId } : {}),
          special_mark: line.specialMark,
        }
      }),
  }
}

// MealCartService.restore 从原请求识别旧无店餐车，按店、顾客、菜号和做法合并。
// 所有行校验通过后才替换餐车。退回时允许停售，下一次提交仍要重核在售状态。
function restore(state: MealState, order: Round) {
  const { tenantId, userId, orderId } = order
  const request = state.requests.find((r) => r.tenantId === tenantId && r.orderId === orderId)
  const branchId = request?.cartToken || order.staffRequest ? order.branchId : ''
  if (branchId == null || !order.lines.length) fail(409, '餐单缺少可恢复的明细')
  const carts = state.carts.map((row) => ({ ...row }))
  for (const item of order.lines) {
    const { dishId } = item
    const amount = remaining(item)
    if (amount === 0 && item.returnedAmount) continue
    const specialMark = item.specialMark ?? ''
    const matches = carts.filter(
      (r) =>
        r.tenantId === tenantId &&
        r.userId === userId &&
        r.branchId === branchId &&
        r.dishId === dishId &&
        r.specialMark === specialMark,
    )
    if (matches.length > 1) fail(409, '同一做法存在重复餐车行，请先核对')
    if (!Number.isInteger(amount) || amount < 1 || amount > 999) fail(409, '原餐单数量无效')
    const row = matches[0]
    if (row) {
      if (!Number.isInteger(row.amount) || row.amount < 1 || row.amount > 999 - amount)
        fail(409, '退回份数超限，请先调整餐车')
      row.amount += amount
    } else {
      carts.push({
        tenantId,
        userId,
        branchId,
        cartId: crypto.randomUUID().replaceAll('-', ''),
        dishId,
        amount,
        specialMark,
      })
    }
  }
  state.carts = carts
}

export function mealOrderRequest(db: Ledger, actor: Guest, path: string, fields: URLSearchParams) {
  const state = db.meals
  const owned = (state?.orders ?? []).filter(
    (r) => r.tenantId === actor.tenantId && r.userId === actor.userId && !r.deleted,
  )
  if (path === root + 'historyOrder') return history(owned, fields)
  const cancel = path === root + 'orderCancel'
  const pay = path === root + 'payMethodConfirm'
  const oid = parameter(fields, cancel || pay ? 'order_id' : 'oid')
  const method = pay ? integer(parameter(fields, 'method')) : 0
  if (pay && (method < 1 || method > 3)) fail(400, '支付方式为现金、微信或银行卡')
  const matches = owned.filter((r) => r.orderId === oid)
  if (!state || !matches.length) fail(404, '记录不存在')
  if (matches.length > 1) fail(409, '历史库中有重复记录，请核对')
  const order = matches[0]
  if (path === root + 'orderInfo') return detail(db, order)

  if (fullyReturned(order)) {
    if (path === root + 'editOrderCheck') return { errCode: 10000, errMsg: '本轮菜品已全部退回' }
    fail(409, '本轮菜品已全部退回')
  }
  const canCancel = !order.isPayed && (order.delivery || order.receiveStatus === 0)
  const currentMethod = order.payMethod ?? 0
  if (path === root + 'editOrderCheck') {
    const editable = !order.isPayed && (canCancel || currentMethod === 0) && !paymentLocked(order)
    return editable ? ok() : ({ errCode: 10000, errMsg: '订单不能被编辑' } as const)
  }
  if (pay) {
    if (order.delivery && method !== 2) fail(409, '外送餐单请使用微信付款')
    if (currentMethod === method) return ok()
    if (order.isPayed || paymentLocked(order)) fail(409, '支付已完成或存在未关闭的渠道支付')
    // 选择现场收款或微信只登记方式，实际到账由收款确认或渠道回执更新。
    order.payMethod = method
    order.modifiedAt = Math.max(Date.now(), (order.modifiedAt ?? order.orderTime) + 1)
    return ok()
  }
  if (cancel || path === root + 'delOrder') {
    const complete = order.isPayed && order.isSend && order.receiveStatus === 1
    if (!canCancel && (cancel || !complete)) fail(409, '当前订单状态不可取消或隐藏')
    if (canCancel && paymentLocked(order)) fail(409, '存在未关闭的渠道支付，请先核对原支付')
    if (cancel) restore(state, order)
    // delOrder 对已完成餐单只写 cus_mark_del，不删除收款与历史事实。
    order.deleted = canCancel
    order.customerHidden = true
    return ok()
  }
  return fail(404, '未找到餐单操作')
}
