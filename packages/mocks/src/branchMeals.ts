import { matchesBranchSearch } from './branchSearch'
import { cateringStore } from './catering'
import type { Ledger } from './fixtures'
import { fullyReturned, remaining, type MealState, type Round } from './meal'
import { paymentLocked } from './mealPayment'
import { detail } from './mealOrders'
import { fail } from './productRules'

type Store = { tenantId: string; branchId: string }
type Operator = Store & { userId: string }
export type MealEvent = Store & {
  orderId: string
  eventType: 'RECEIVED' | 'SERVED' | 'CASH_PAID'
  createdAt: number
}
type BillItem = { orderId: string; detailId: string; quantity: number; amountFen: number }
export type MealBill = Store & {
  operatorId: string
  customerId: string
  anchorOrderId: string
  sessionId: string
  requestKey: string
  fingerprint: string
  items: BillItem[]
  billId: string
  collectionId: string
  amountFen: number
  payMethod: number
}

const success = () => ({ errCode: 0, errMsg: 'ok' }) as const
const uuid = () => crypto.randomUUID().replaceAll('-', '')
const inStore = (a: Store) => (b: Store) => a.tenantId === b.tenantId && a.branchId === b.branchId
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const changed = (r: Round) => {
  r.modifiedAt = Math.max(Date.now(), (r.modifiedAt ?? r.orderTime) + 1)
}

function parameter(fields: URLSearchParams, name: string) {
  const raw = fields.get(name)
  if (raw === null) fail(400, '请检查 ' + name)
  return raw
}

function required(raw: string, field: string, limit: number) {
  const value = raw.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '')
  if (!value || raw.length > limit) fail(400, '请检查 ' + field)
  return value
}

function integer(raw: string) {
  const value = Number(raw)
  if (!/^[+-]?\d+$/.test(raw.trim()) || value < -2147483648 || value > 2147483647)
    fail(400, '参数必须为整数')
  return value
}

function one(orders: Round[], id: string) {
  const matches = orders.filter((r) => r.orderId === id)
  if (!matches.length) fail(404, '记录不存在')
  if (matches.length > 1) fail(409, '历史库中有重复记录，请核对')
  return matches[0]
}

function summary(r: Round) {
  return {
    ...(r.staffRequest ? { staffOrdered: true } : {}),
    ...(fullyReturned(r) ? { fullyReturned: true } : {}),
    order_id: r.orderId,
    receive_status: r.receiveStatus,
    is_payed: Number(r.isPayed),
    is_send: Number(r.isSend),
    pay_method: r.payMethod ?? 0,
    total_price: r.total,
  }
}

function list(orders: Round[], fields: URLSearchParams) {
  const page = integer(fields.get('page') || '1')
  const rows = integer(fields.get('rows') || '20')
  if (page < 1 || page > 100000 || rows < 1 || rows > 100) fail(400, '分页范围超出限制')
  const search = fields.get('searchcontent') ?? ''
  const matches = orders
    .filter((r) => matchesBranchSearch(r.visualNumber, search))
    .sort((a, b) => b.orderTime - a.orderTime || compare(b.orderId, a.orderId))
  return {
    total: matches.length,
    rows: matches.slice((page - 1) * rows, page * rows).map((r) => ({
      ...summary(r),
      visual_number: r.visualNumber,
      order_time: Math.floor(r.orderTime / 1000),
      consume_table_id: r.tableId,
      send_address: r.address,
      remark: r.remark ?? '',
      consume_subbranch_id: r.branchId,
      session_id: r.sessionId,
      round_no: r.roundNo,
      is_outsend: Number(r.delivery),
    })),
  }
}

// 整批先校验事件与状态，再一次写入；上齐针对整单，不逐菜修改。
function transition(state: MealState, orders: Round[], eventType: MealEvent['eventType']) {
  for (const r of orders) {
    if (state.events?.some((e) => inStore(r)(e) && e.orderId === r.orderId && e.eventType === eventType))
      fail(409, '餐单事件与当前状态不符，请核对原单')
  }
  for (const r of orders) {
    if (eventType === 'RECEIVED') r.receiveStatus = 1
    else if (eventType === 'SERVED') r.isSend = true
    else {
      r.isPayed = true
      r.payIndeed = r.total
    }
    changed(r)
    state.events ??= []
    state.events.push({
      tenantId: r.tenantId,
      branchId: r.branchId,
      orderId: r.orderId,
      eventType,
      createdAt: Date.now(),
    })
  }
  return success()
}

function fulfill(state: MealState, orders: Round[], raw: string, receive: boolean) {
  const ids = required(raw, 'orderlist', 3300).split(',')
  if (ids.length > 100) fail(400, '单次最多操作100笔订单')
  const pending = new Set<Round>()
  for (const id of [...new Set(ids)].sort()) {
    const r = one(orders, required(id, 'order_id', 32))
    if (fullyReturned(r)) fail(409, '本轮已全退，不能再接单或上菜')
    if (receive ? r.receiveStatus === 1 : r.isSend) continue
    if (!receive && r.receiveStatus !== 1) fail(409, '请先接单再完成出餐')
    pending.add(r)
  }
  return transition(state, [...pending], receive ? 'RECEIVED' : 'SERVED')
}

function collect(state: MealState, orders: Round[], open: boolean, fields: URLSearchParams) {
  const id = required(parameter(fields, 'order_id'), 'order_id', 32)
  const raw = fields.get('pay_method')
  const expected = raw ? integer(raw) : null
  if (id.includes(',')) fail(400, '单笔收款只能选择一张餐单')
  if (!open) fail(409, '当前门店不可收款')
  const r = one(orders, id)
  if (r.payMethod !== 1 && r.payMethod !== 3) fail(409, '仅可现场确认现金或银行卡收款')
  if (expected !== null && expected !== r.payMethod) fail(409, '餐单付款方式已变化，请重新核对')
  if (r.wxPay && r.wxPay.state !== 'CLOSED') fail(409, '存在未关闭的渠道支付，请先核对原支付')
  if (state.bills?.some((bill) => inStore(r)(bill) && bill.items.some((item) => item.orderId === id)))
    fail(409, '该餐单已合结，请勿重复收款')
  if (r.isPayed) return success()
  if (r.receiveStatus !== 1) fail(409, '请先接单再确认收款')
  if (r.delivery || !validBalance(r)) fail(409, '餐单应收、实收或状态异常，请重新核对')
  return transition(state, [r], 'CASH_PAID')
}

// v15 老快照没有 payIndeed，显式空值或非零实收都不可覆盖。
function validBalance(r: Round) {
  return (
    r.isPayed === false &&
    (r.payIndeed === undefined || r.payIndeed === 0) &&
    Number.isFinite(r.total) &&
    r.total > 0
  )
}

function fen(value: number) {
  const cents = Math.round(value * 100)
  if (!Number.isSafeInteger(cents) || cents / 100 !== value) fail(409, '餐单金额精度或合计超限')
  return cents
}

export type ReturnMealLine = {
  orderId: string
  lineId: string
  expectedAmount: number
  expectedTotalFen?: number
  quantity: number
  requestId: string
}
export type MealReturn = ReturnMealLine &
  Store & {
    operatorId: string
    amountFen: number
    createdAt: number
  }

function returnable(r: Round) {
  return !r.delivery && !!r.sessionId && !r.deleted && validBalance(r) && !paymentLocked(r)
}

// 本地演示动作，未接入任何 Java 退菜或退款路径。明细定位到具体轮次和做法。
export function applyMealReturn(db: Ledger, actor: Operator, input: ReturnMealLine) {
  const { orderId, lineId, quantity, expectedAmount, expectedTotalFen, requestId } = input
  if (
    !/^[!-~]{1,64}$/.test(requestId ?? '') ||
    !orderId?.trim() ||
    !lineId?.trim() ||
    !Number.isSafeInteger(quantity) ||
    !Number.isSafeInteger(expectedAmount) ||
    quantity <= 0 ||
    quantity > expectedAmount
  )
    fail(400, '请核对退菜明细和份数')
  const store = cateringStore(db, actor.tenantId, actor.branchId)
  if (!actor.userId || !store?.grant || !store.open) fail(403, '门店不可用或服务授权已失效')
  const state = db.meals
  if (!state) fail(404, '记录不存在')
  const own = inStore(actor)
  const previous = state.returns?.find((x) => own(x) && x.requestId === requestId)
  if (previous) {
    if (
      previous.operatorId !== actor.userId ||
      previous.orderId !== orderId ||
      previous.lineId !== lineId ||
      previous.quantity !== quantity ||
      previous.expectedTotalFen !== expectedTotalFen ||
      previous.expectedAmount !== expectedAmount
    )
      fail(409, '请求标识已用于其他退菜操作')
    return
  }
  const r = one(state.orders.filter(own), orderId)
  if (
    !returnable(r) ||
    !state.sessions.some((s) => own(s) && s.sessionId === r.sessionId && s.userId === r.userId) ||
    state.bills?.some((b) => own(b) && b.items.some((i) => i.orderId === orderId))
  )
    fail(409, '仅可退本店未结账且无进行中支付的堂食菜品')
  const matches = r.lines.filter((l) => l.detailId === lineId)
  if (matches.length !== 1) fail(409, '请核对本轮的原菜品明细')
  const line = matches[0]
  if (remaining(line) !== expectedAmount) fail(409, '菜品份数已变化，请重新核对')
  let total = 0
  for (const l of r.lines) {
    if (!Number.isSafeInteger(l.amount) || l.amount < 1 || l.price < 0) fail(409, '原单明细无效')
    total += fen(l.price) * remaining(l)
    if (!Number.isSafeInteger(total)) fail(409, '餐单金额超限')
  }
  if (total !== fen(r.total)) fail(409, '餐单与菜品明细金额不符，请核对原单')
  if (expectedTotalFen !== undefined && expectedTotalFen !== total)
    fail(409, '本单应收已变化，请重新核对')
  const amountFen = fen(line.price) * quantity
  line.returnedAmount = (line.returnedAmount ?? 0) + quantity
  r.total = (total - amountFen) / 100
  changed(r)
  line.modifiedAt = r.modifiedAt
  state.returns ??= []
  state.returns.push({
    tenantId: r.tenantId,
    branchId: r.branchId,
    operatorId: actor.userId,
    orderId,
    lineId,
    requestId,
    quantity,
    expectedAmount,
    expectedTotalFen,
    amountFen,
    createdAt: Date.now(),
  })
}

// CateBillService.appendFields 用 UTF-8 字节长度加冒号，与顾客的 cart_token 编码不同。
async function fingerprint(values: (string | number | null)[]) {
  const encoder = new TextEncoder()
  const input = values
    .map((v) => (v === null ? '-1:' : encoder.encode(String(v)).length + ':' + v))
    .join('')
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input))
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')
}

function snapshot(state: MealState, actor: Operator, orderId: string) {
  const own = inStore(actor)
  const dining = state.orders.filter((r) => own(r) && !r.deleted && !r.delivery)
  const anchor = dining.find((r) => r.orderId === orderId)
  const session =
    anchor &&
    state.sessions.find((s) => own(s) && s.sessionId === anchor.sessionId && s.userId === anchor.userId)
  if (!session?.sessionId?.trim() || !session.userId?.trim()) fail(404, '找不到本店可定位用餐的原单')
  const { sessionId, userId, roundCount } = session
  // 不能按桌号、手机号聚合，也不能提前过滤其他顾客或未接单的异常行。
  const orders = dining
    .filter((r) => r.sessionId === sessionId && r.isPayed !== true && !fullyReturned(r))
    .sort((a, b) => compare(a.orderId, b.orderId))
  if (!orders.length) fail(409, '当前用餐没有待收餐单')
  const payMethod = orders[0].payMethod
  if (payMethod !== 1 && payMethod !== 3) fail(409, '需先为全部餐单选择现金或线下刷卡')

  const fields: (string | number | null)[] = [
    actor.tenantId,
    actor.branchId,
    sessionId,
    userId,
    roundCount,
    payMethod,
  ]
  const items: BillItem[] = []
  let amountFen = 0
  for (const r of orders) {
    if (r.userId !== userId || r.receiveStatus !== 1 || r.payMethod !== payMethod)
      fail(409, '所有餐单须属于同一顾客、已接单且付款方式相同')
    if (!validBalance(r)) fail(409, '原单应收或实收异常，请先核对')
    const orderFen = fen(r.total)
    let balance = orderFen
    const modified = r.modifiedAt === undefined ? r.orderTime : r.modifiedAt
    if (!r.lines?.length || !Number.isSafeInteger(modified)) fail(409, '原单缺少有效菜品明细，请先核对')
    for (const line of [...r.lines].sort((a, b) => compare(a.detailId, b.detailId))) {
      const lineTime = line.modifiedAt === undefined ? r.orderTime : line.modifiedAt
      if (
        !line.detailId?.trim() ||
        !line.dishId?.trim() ||
        !Number.isSafeInteger(line.amount) ||
        line.amount <= 0 ||
        !Number.isFinite(line.price) ||
        line.price < 0 ||
        !Number.isSafeInteger(lineTime)
      )
        fail(409, '原单缺少有效菜品明细，请先核对')
      const quantity = remaining(line)
      if (!quantity) continue
      const unitFen = fen(line.price)
      const lineFen = unitFen * quantity
      amountFen += lineFen
      if (!Number.isSafeInteger(amountFen)) fail(409, '餐单金额精度或合计超限')
      balance -= lineFen
      fields.push(
        r.orderId,
        r.tableId,
        orderFen,
        modified,
        line.detailId,
        line.dishId,
        unitFen,
        quantity,
        lineTime,
      )
      items.push({
        orderId: r.orderId,
        detailId: line.detailId,
        quantity,
        amountFen: lineFen,
      })
    }
    if (balance !== 0) fail(409, '餐单与菜品明细金额不符，请核对原单')
  }
  if (!orders.some((r) => r.orderId === orderId)) fail(409, '所选餐单已不在待收范围内')
  // 与逐单收款有意不同，合结拒绝任何历史渠道台账，包括 CLOSED。
  if (orders.some((r) => r.wxPay)) fail(409, '存在渠道支付记录，请先核对原支付')
  return { sessionId, userId, orders, payMethod, amountFen, items, fields }
}

function receipt({ billId, collectionId, amountFen, payMethod }: MealBill) {
  return { billId, collectionId, amountFen, payMethod }
}

async function counter(
  state: MealState,
  actor: Operator,
  open: () => boolean,
  confirm: boolean,
  fields: URLSearchParams,
  key: string,
) {
  const orderId = parameter(fields, 'order_id')
  if (!orderId.trim() || orderId.length > 32) fail(400, '请提供有效的原餐单编号')
  const expected = confirm ? parameter(fields, 'fingerprint') : ''
  const method = confirm ? integer(parameter(fields, 'pay_method')) : null
  if (
    confirm &&
    (!/^[a-f0-9]{64}$/.test(expected) || !/^[!-~]{1,64}$/.test(key) || (method !== 1 && method !== 3))
  )
    fail(400, '请核对预览指纹、请求键和现场收款方式')
  if (!open()) fail(403, '当前门店不可用')

  const previous = () => {
    const saved = state.bills?.find((b) => inStore(actor)(b) && b.requestKey === key)
    if (
      saved &&
      (saved.operatorId !== actor.userId ||
        saved.anchorOrderId !== orderId ||
        saved.fingerprint !== expected ||
        saved.payMethod !== method)
    )
      fail(409, '该请求键已用于另一笔合结')
    return saved
  }
  const saved = confirm && previous()
  if (saved) return receipt(saved)
  const start = snapshot(state, actor, orderId)
  const digest = await fingerprint(start.fields)
  if (!confirm) {
    return {
      sessionId: start.sessionId,
      orderIds: start.orders.map((r) => r.orderId),
      amountFen: start.amountFen,
      payMethod: start.payMethod,
      fingerprint: digest,
    }
  }

  // Web Locks 串行化跨标签页写入；摘要计算期间同一内存账本若也被调用，仍须复核。
  if (!open()) fail(403, '当前门店不可用')
  const replay = previous()
  if (replay) return receipt(replay)
  const latest = snapshot(state, actor, orderId)
  if (
    digest !== expected ||
    latest.payMethod !== method ||
    latest.fields.length !== start.fields.length ||
    latest.fields.some((v, i) => v !== start.fields[i])
  )
    fail(409, '待收餐单或付款方式有变化，请重新预览')
  const bill: MealBill = {
    tenantId: actor.tenantId,
    branchId: actor.branchId,
    operatorId: actor.userId,
    customerId: latest.userId,
    anchorOrderId: orderId,
    sessionId: latest.sessionId,
    requestKey: key,
    fingerprint: digest,
    items: latest.items,
    billId: uuid(),
    collectionId: uuid(),
    amountFen: latest.amountFen,
    payMethod: latest.payMethod,
  }
  transition(state, latest.orders, 'CASH_PAID')
  state.bills ??= []
  state.bills.push(bill)
  return receipt(bill)
}

function visibleOrders(orders: Round[], actor: Store) {
  const own = inStore(actor)
  return orders.filter((r) => own(r) && !r.deleted && (!r.delivery || r.isPayed))
}

// 对应 PHP 的 wechatuserinfo.nickname 与 cateordermain.pay_indeed。仅用于演示，
// 不给 Java 的餐单列表增添字段，也不把订单总价当作已实收金额。
const demoGuests = [{ tenantId: 'demo-cafe', userId: 'cafe-guest', nickname: '小岚' }]
export function mealFacts(db: Ledger, actor: Store, orderIds: string[]) {
  const requested = new Set(orderIds)
  const facts = new Map<string, { nickname?: string; paid?: number }>()
  for (const row of visibleOrders(db.meals?.orders ?? [], actor)) {
    if (!requested.has(row.orderId)) continue
    if (facts.has(row.orderId)) fail(409, '历史库中有重复记录，请核对')
    const guest = demoGuests.find((g) => g.tenantId === row.tenantId && g.userId === row.userId)
    const paid = row.payIndeed
    facts.set(row.orderId, {
      nickname: guest?.nickname,
      paid: typeof paid === 'number' && Number.isFinite(paid) && paid >= 0 ? paid : undefined,
    })
  }
  return facts
}

// HTTP 方法、会话权限、跨窗口锁及成功后的账本持久化由分店路由统一处理。
export async function branchMealRequest(
  db: Ledger,
  actor: Operator,
  path: string,
  fields: URLSearchParams,
  key: string,
) {
  if (!actor?.tenantId?.trim() || !actor.branchId?.trim() || !actor.userId?.trim())
    fail(
      403,
      path.startsWith('/Subbranch/CateBill/') ? '请使用门店账号办理合结' : '仅本店操作员可确认收款',
    )
  const state: MealState = db.meals ?? {
    carts: [],
    orders: [],
    sessions: [],
    selections: [],
    moves: [],
    requests: [],
  }
  const open = () => !!cateringStore(db, actor.tenantId, actor.branchId)?.open
  if (path === '/Subbranch/CateBill/preview' || path === '/Subbranch/CateBill/confirm')
    return counter(state, actor, open, path.endsWith('/confirm'), fields, key)

  const visible = visibleOrders(state.orders, actor)
  switch (path) {
    case '/Subbranch/CateOrder/read':
    case '/Subbranch/CateOrder/conditionSearchOrder':
      return list(visible, fields)
    case '/Subbranch/CateOrder/checkNewOrder':
      return {
        errCode: 0,
        newordernumber: visible.filter((r) => r.receiveStatus === 0 && !fullyReturned(r)).length,
      }
    case '/Subbranch/CateOrder/getOrderDetail': {
      const r = one(visible, parameter(fields, 'order_id'))
      return { order: summary(r), rows: detail(db, r, open() && returnable(r)).rows }
    }
    case '/Subbranch/CateOrder/remarkOrder': {
      const id = parameter(fields, 'oid')
      const remark = parameter(fields, 'remark')
      if (remark.length > 255) fail(400, '备注过长')
      const r = one(visible, id)
      if ((r.remark ?? '') !== remark) {
        r.remark = remark
        changed(r)
      }
      return success()
    }
    case '/Subbranch/CateOrder/orderReceiveConfirm':
    case '/Subbranch/CateOrder/sendAllConfirm':
      return fulfill(
        state,
        visible,
        parameter(fields, 'orderlist'),
        path.endsWith('/orderReceiveConfirm'),
      )
    case '/Subbranch/CateOrder/orderPayedConfirm':
      return collect(state, visible, open(), fields)
    default:
      fail(404, '未找到分店餐单入口')
  }
}
