import type { MealRow } from '@weact/api'
import { cateringStore, type CateringState } from './catering'
import type { Ledger } from './fixtures'
import { fail } from './productRules'

export type Guest = { tenantId: string; userId: string; deviceId: string; memberLevel: number }
type Scope = Pick<Guest, 'tenantId' | 'userId'> & { branchId: string }
type Recipe = { dishId: string; amount: number; specialMark: string }
export type Round = Scope & {
  orderId: string
  visualNumber: string
  orderTime: number
  memberLevel?: number
  staffRequest?: { operatorId: string; requestId: string; content: string }
  modifiedAt?: number
  remark?: string
  address: string
  delivery: boolean
  tableId: string | null
  orderedTableId: string | null
  sessionId: string | null
  roundNo: number | null
  receiveStatus: number
  isSend: boolean
  isPayed: boolean
  // v15 已生成的餐单缺省按未选方式、未收款、无渠道占用、顾客可见读取。
  payMethod?: number
  payIndeed?: number
  wxPay?: import('./mealPayment').MockWechatPayment
  customerHidden?: boolean
  deleted: boolean
  total: number
  lines: (Recipe & {
    detailId: string
    // amount、price 为原始快照。退菜只累计退回份数。
    returnedAmount?: number
    name: string | null
    unitName: string | null
    price: number
    modifiedAt?: number
  })[]
}
type Dining = Scope & { sessionId: string; tableId: string | null; roundCount: number }

export type MealState = {
  carts: (Scope & Recipe & { cartId: string })[]
  orders: Round[]
  sessions: Dining[]
  // 兼容旧演示账本。分店事件与合结明细不透传给顾客。
  events?: import('./branchMeals').MealEvent[]
  returns?: import('./branchMeals').MealReturn[]
  bills?: import('./branchMeals').MealBill[]
  selections: (Scope & { deviceId: string; tableId: string; expiresAt: number })[]
  moves: (Scope & {
    sessionId: string | null
    legacyOrderId: string | null
    previousTableId: string | null
    tableId: string
  })[]
  requests: (Scope & {
    key: string
    orderId: string
    tableId: string
    address: string
    cartToken: string
  })[]
}

const id = () => crypto.randomUUID().replaceAll('-', '')
const belongs = (s: Scope) => (r: Scope) =>
  r.tenantId === s.tenantId && r.userId === s.userId && r.branchId === s.branchId
const ok = () => ({ errCode: 0, errMsg: 'ok' }) as const
const confirmed = (newOrderId: string) => ({ ...ok(), data: { newOrderId } })
const trimmed = (s: string) => s.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '')
const invalidId = (s: string) => s.length > 32 || trimmed(s) !== s
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// MealCartService.fingerprint 对每个值按 UTF-8 字节数加四字节大端前缀。
// DB 的 price / member_price 是 DECIMAL(18,2)，Java BigDecimal 保留末尾零。
async function fingerprint(s: Scope, rows: MealRow[]) {
  const encoder = new TextEncoder()
  const values = [s.tenantId, s.userId, s.branchId]
  for (const r of rows)
    values.push(
      r.cart_id,
      r.cate_id,
      r.cate_name ?? '',
      r.unit_name ?? '',
      r.special_mark,
      String(r.amount),
      r.unit_price == null ? 'null' : r.unit_price.toFixed(2),
    )
  const parts = values.map((v) => encoder.encode(v))
  const message = new Uint8Array(parts.reduce((n, b) => n + 4 + b.length, 0))
  const length = new DataView(message.buffer)
  let offset = 0
  for (const part of parts) {
    length.setUint32(offset, part.length)
    message.set(part, offset + 4)
    offset += 4 + part.length
  }
  const hash = await crypto.subtle.digest('SHA-256', message)
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
}

function lookup(store: CateringState | null, dishId: string) {
  const menu = store?.menu
  const dish = menu?.dishes.find((d) => d.dishId === dishId)
  const available = !!(
    menu?.rootNavId &&
    dish?.onShelf &&
    !dish.soldOut &&
    menu.categories.some((c) => c.categoryId === dish.categoryId && c.enabled)
  )
  return { dish, available }
}

function priceRow(
  store: CateringState | null,
  memberLevel: number,
  line: Recipe & { cartId: string },
): MealRow {
  const { dish, available } = lookup(store, line.dishId)
  const price = dish?.price ?? null
  const member = dish?.memberPrice ?? null
  const unit = memberLevel > 0 && member !== null && member > 0 ? member : price
  return {
    cart_id: line.cartId,
    cate_id: line.dishId,
    cate_name: dish?.name ?? null,
    unit_name: dish?.unitName ?? null,
    price,
    member_price: member,
    unit_price: unit,
    amount: line.amount,
    special_mark: line.specialMark,
    available: available && unit !== null && unit >= 0,
  }
}

// 旧无店餐车与本店餐车分开读写。缺失或停售菜仍保留原行供移除。
async function quote(
  state: MealState,
  s: Scope,
  store: CateringState | null,
  memberLevel: number,
  cartBranch = s.branchId,
) {
  const rows: MealRow[] = state.carts
    .filter(belongs({ ...s, branchId: cartBranch }))
    .sort((a, b) => compare(a.dishId, b.dishId) || compare(a.cartId, b.cartId))
    .map((line) => {
      return priceRow(store, memberLevel, line)
    })
  return { rows, cartToken: await fingerprint(s, rows) }
}

function setLine(
  state: MealState,
  s: Scope,
  store: CateringState | null,
  form: URLSearchParams,
  lastOnly: boolean,
) {
  const dishId = form.get('dishid') ?? ''
  const specialMark = trimmed(form.get('special_mark') ?? '')
  if (!dishId.trim() || dishId.length > 32 || specialMark.length > 255) fail(400, '请核对菜品和制作要求')
  const raw = lastOnly ? '0' : (form.get('o2uNum')?.trim() ?? '')
  const amount = Number(raw)
  if (!/^[+-]?\d+$/.test(raw) || amount < 0 || amount > 999) fail(400, '单项点餐数量应为 0 至 999')
  const own = belongs(s)
  const line = state.carts.find((r) => own(r) && r.dishId === dishId && r.specialMark === specialMark)
  if (amount === 0) {
    if (line && (!lastOnly || line.amount === 1)) state.carts.splice(state.carts.indexOf(line), 1)
  } else {
    if (s.branchId && !store?.open) fail(409, '请选择营业中的门店')
    if (!lookup(store, dishId).available) fail(409, '菜品不在当前菜单或已停止供应')
    if (line) line.amount = amount
    else state.carts.push({ ...s, cartId: id(), dishId, amount, specialMark })
  }
  return { code: 0 }
}

// 设备的扫码选择会过期。堂食是否结束只看本店本人的餐单状态。
function selected(state: MealState, s: Scope, deviceId: string) {
  if (!deviceId?.trim()) fail(401, '请先登录')
  const own = belongs(s)
  return (
    state.selections.find((r) => own(r) && r.deviceId === deviceId && r.expiresAt > Date.now())
      ?.tableId ?? ''
  )
}

export function remaining(line: Round['lines'][number]) {
  const count = line.returnedAmount ?? 0
  if (!Number.isSafeInteger(count) || count < 0 || count > line.amount)
    fail(409, '退菜数量异常，请核对原单')
  return line.amount - count
}

export function fullyReturned(order: Round) {
  return (
    !!order.lines?.length && order.lines.every((line) => !!line.returnedAmount && remaining(line) === 0)
  )
}

function currentDining(state: MealState, s: Scope) {
  const own = belongs(s)
  // 本次确认的堂食规则。已付未上齐留在厨房待办，不能参与新点单或跟随新单换桌。
  const dineIn = state.orders.filter(
    (r) => own(r) && !r.delivery && !r.deleted && !r.isPayed && !fullyReturned(r),
  )
  if (dineIn.some((r) => r.wxPay?.state === 'SUCCESS')) fail(409, '微信已付款，请先查单核对收款结果')
  const active = dineIn.filter((r) => r.sessionId !== null)
  const pending = active.filter((r) => !r.isSend)
  if (!active.length)
    return { session: null, pending, legacy: dineIn.filter((r) => r.sessionId === null && !r.isSend) }
  const session = state.sessions.find((r) => own(r) && r.sessionId === active[0].sessionId)
  if (!session) fail(409, '找不到本店对应的用餐记录')
  if (active.some((r) => r.sessionId !== session.sessionId))
    fail(409, '存在多次未结束的用餐，请联系门店核对')
  if (pending.some((r) => r.tableId !== session.tableId))
    fail(409, '待送餐单的桌号不一致，请联系门店核对')
  return { session, pending, legacy: [] }
}

function relocate(state: MealState, s: Scope, session: Dining, pending: Round[], tableId: string) {
  if (tableId === session.tableId) return
  state.moves.push({
    ...s,
    sessionId: session.sessionId,
    legacyOrderId: null,
    previousTableId: session.tableId,
    tableId,
  })
  session.tableId = tableId
  for (const order of pending) {
    order.tableId = tableId
    order.modifiedAt = Math.max(Date.now(), (order.modifiedAt ?? order.orderTime) + 1)
  }
}

function scan(
  state: MealState,
  s: Scope,
  store: CateringState | null,
  deviceId: string,
  tableId: string,
) {
  if (!trimmed(s.branchId) || s.branchId.length > 32) fail(400, '请检查 subbranch_id')
  if (!trimmed(tableId) || tableId.length > 32) fail(400, '请检查 table_id')
  if (!store?.open) fail(404, '记录不存在')
  if (!deviceId?.trim()) fail(401, '请先登录')
  const { session, pending, legacy } = currentDining(state, s)
  if (session) relocate(state, s, session, pending, tableId)
  else {
    if (legacy.length > 1) fail(409, '存在多笔待送历史餐单，请联系门店核对')
    const old = legacy[0]
    if (old && old.tableId !== tableId) {
      state.moves.push({
        ...s,
        sessionId: null,
        legacyOrderId: old.orderId,
        previousTableId: old.tableId,
        tableId,
      })
      old.tableId = tableId
      old.modifiedAt = Math.max(Date.now(), (old.modifiedAt ?? old.orderTime) + 1)
    }
  }
  const own = belongs(s)
  const now = Date.now()
  state.selections = state.selections.filter(
    (r) => r.expiresAt > now && !(own(r) && r.deviceId === deviceId),
  )
  state.selections.push({ ...s, deviceId, tableId, expiresAt: now + 30 * 60_000 })
  return ok()
}

function attach(state: MealState, s: Scope, requested: string, order: Round) {
  const { session, pending } = currentDining(state, s)
  const current = session ?? { ...s, sessionId: id(), tableId: null, roundCount: 0 }
  if (requested.trim() && requested !== current.tableId) {
    if (current.tableId !== null) fail(409, '当前用餐桌号不同，请先扫码换桌')
    relocate(state, s, current, pending, requested)
  }
  if (!session) state.sessions.push(current)
  order.sessionId = current.sessionId
  order.roundNo = ++current.roundCount
  order.orderedTableId = order.tableId = current.tableId
}

// 顾客和店员经同一处按成交价冻结明细，分配用餐记录和轮次。此处不接触任何人的餐车。
function placeRound(
  state: MealState,
  s: Scope,
  tableId: string,
  address: string,
  rows: MealRow[],
  memberLevel: number,
) {
  let cents = 0
  const lines = rows.map((r) => {
    const price = r.unit_price
    if (
      !r.available ||
      price === null ||
      !Number.isFinite(price) ||
      price > 9999999.99 ||
      Number(price.toFixed(2)) !== price ||
      !Number.isInteger(r.amount) ||
      r.amount < 1 ||
      r.amount > 999
    )
      fail(409, '菜品已停售、价格或数量无效，请刷新餐车')
    cents += Math.round(price * 100) * r.amount
    if (!Number.isSafeInteger(cents)) fail(409, '餐单合计超限')
    return {
      detailId: id(),
      dishId: r.cate_id,
      name: r.cate_name,
      unitName: r.unit_name,
      price,
      amount: r.amount,
      specialMark: r.special_mark,
    }
  })
  const orderId = id()
  const orderTime = Date.now()
  const order: Round = {
    ...s,
    memberLevel,
    orderId,
    orderTime,
    visualNumber: String(orderTime) + orderId.slice(0, 6),
    address,
    delivery: !!address,
    tableId,
    orderedTableId: null,
    sessionId: null,
    roundNo: null,
    receiveStatus: 0,
    isPayed: false,
    isSend: false,
    payMethod: 0,
    payIndeed: 0,
    customerHidden: false,
    deleted: false,
    total: cents / 100,
    lines,
  }
  if (!order.delivery) attach(state, s, tableId, order)
  state.orders.push(order)
  return order
}

// 请求记录保存的是提交时的原始桌号，后续换桌不能改变同键重试的判定。
async function checkout(
  state: MealState,
  s: Scope,
  store: CateringState | null,
  actor: Guest,
  form: URLSearchParams,
  key: string,
) {
  const cartToken = form.get('cart_token') ?? ''
  const address = form.get('send_address') ?? ''
  let tableId = form.get('table_id') ?? ''
  if (!form.has('subbranch_id') || !key) fail(400, '请核对门店、桌号、外送地址和提交凭证')
  if (!address && (cartToken || !tableId)) {
    const current = selected(state, s, actor.deviceId)
    if (!cartToken) tableId = current
    else if (current && current !== tableId) fail(409, '桌号已变更，请重新核对本轮点单')
  }
  if (
    !s.branchId.trim() ||
    invalidId(s.branchId) ||
    invalidId(tableId) ||
    address.length > 255 ||
    (address && (!address.trim() || tableId)) ||
    !/^[!-~]{1,64}$/.test(key) ||
    (cartToken && !/^[0-9a-f]{64}$/.test(cartToken))
  )
    fail(400, '请核对门店、桌号、外送地址和提交凭证')

  const previous = state.requests.find(
    (r) => r.tenantId === s.tenantId && r.userId === s.userId && r.key === key,
  )
  if (previous) {
    if (
      previous.branchId !== s.branchId ||
      previous.tableId !== tableId ||
      previous.address !== address ||
      previous.cartToken !== cartToken
    )
      fail(409, '同一请求键对应不同的餐车、门店或送餐信息')
    return confirmed(previous.orderId)
  }
  if (!store?.open) fail(409, '请选择营业中的门店')
  const own = belongs(s)
  // 仅本店可定位到用餐记录的堂食放开待接限制。外送和无归属的历史单保持原规则。
  if (
    state.orders.some(
      (r) =>
        own(r) &&
        !r.deleted &&
        !r.isPayed &&
        !fullyReturned(r) &&
        r.receiveStatus === 0 &&
        (address || r.delivery || !r.sessionId),
    )
  )
    fail(409, '本店还有未支付且未接收的餐单，请先处理')
  // 仅演示的显式追加键。先处理同键重放，再在写锁内校验会话，避免顾客挑菜时门店已结账。
  if (key.startsWith('extra.')) {
    const target = /^extra\.([a-f0-9]{32})\.[a-f0-9]{24}$/.exec(key)
    if (!target || address) fail(400, '请核对本轮追加信息')
    if (currentDining(state, s).session?.sessionId !== target[1])
      fail(409, '本次用餐已结束，请返回我的订单核对，重新点餐将开新单。')
  }
  const cartBranch = cartToken ? s.branchId : ''
  const cart = await quote(state, s, store, actor.memberLevel, cartBranch)
  if (!cart.rows.length) fail(409, '餐车为空，请确认当前门店')
  if (cartToken && cart.cartToken !== cartToken) fail(409, '餐车内容或价格已变化，请刷新后重新确认')

  const { orderId } = placeRound(state, s, tableId, address, cart.rows, actor.memberLevel)
  const original = belongs({ ...s, branchId: cartBranch })
  state.carts = state.carts.filter((r) => !original(r))
  state.requests.push({ ...s, orderId, key, tableId, address, cartToken })
  return confirmed(orderId)
}

// 调用方在同一份账本快照上串行处理并仅在成功后持久化。身份、设备、等级来自会话。
export async function mealRequest(
  db: Ledger,
  actor: Guest,
  path: string,
  form: URLSearchParams,
  key: string,
) {
  const s = { tenantId: actor.tenantId, userId: actor.userId, branchId: form.get('subbranch_id') ?? '' }
  const state: MealState = db.meals ?? {
    carts: [],
    orders: [],
    sessions: [],
    selections: [],
    moves: [],
    requests: [],
  }
  const store = cateringStore(db, s.tenantId, s.branchId)
  if (path === '/CateIndustry/CateCart/myCateCart' || path === '/CateIndustry/CateCart/myCateCart2') {
    const selectedTableId = s.branchId ? selected(state, s, actor.deviceId) : ''
    if (invalidId(s.branchId)) fail(400, '请核对门店编号')
    return { ...(await quote(state, s, store, actor.memberLevel)), selectedTableId }
  }
  let result
  if (path === '/CateIndustry/CateOrder/orderConfirm')
    result = await checkout(state, s, store, actor, form, key)
  else if (path === '/CateIndustry/MenuView/checkScanTable')
    result = scan(state, s, store, actor.deviceId, form.get('table_id') ?? '')
  else {
    if (invalidId(s.branchId)) fail(400, '请核对门店编号')
    if (path === '/CateIndustry/CateCart/clearCateCart') {
      const own = belongs(s)
      state.carts = state.carts.filter((r) => !own(r))
      result = ok()
    } else if (
      path === '/CateIndustry/MenuView/updateCateNumber' ||
      path === '/CateIndustry/MenuView/removeCateOrder'
    ) {
      result = setLine(state, s, store, form, path.endsWith('/removeCateOrder'))
    } else fail(404, '未找到餐饮入口')
  }
  db.meals = state
  return result
}

// 门店代点仅用于演示。不得拿店员身份调用顾客接口，不按桌号猜测顾客或操作顾客餐车。
export type StaffTarget = { orderId: string; mode: 'append' | 'new' }
export type StaffMeal = StaffTarget & {
  tableId: string | null
  requestId: string
  items: (Recipe & { unitPrice: number })[]
}
type Staff = { tenantId: string; branchId: string; userId: string }

function staffTarget(db: Ledger, staff: Staff, target: StaffTarget) {
  const { tenantId, branchId } = staff
  const store = cateringStore(db, tenantId, branchId)
  if (!staff.userId || !store?.grant || !store.open) fail(403, '门店不可用或服务授权已失效')
  const state = db.meals
  if (!state) fail(404, '找不到原餐单')
  const origins = state.orders.filter(
    (r) =>
      r.tenantId === tenantId &&
      r.branchId === branchId &&
      r.orderId === target.orderId &&
      !r.deleted &&
      !r.delivery,
  )
  if (origins.length !== 1) fail(404, '找不到本店堂食原单')
  const origin = origins[0]
  const s = { tenantId, branchId, userId: origin.userId }
  const session = state.sessions.find((r) => belongs(s)(r) && r.sessionId === origin.sessionId)
  if (!s.userId || !session || fullyReturned(origin)) fail(409, '请从有效的堂食餐单操作')
  const current = currentDining(state, s).session
  if (target.mode === 'append') {
    if (origin.isPayed || current?.sessionId !== origin.sessionId)
      fail(409, '原餐单已结账，请核对后另开新单')
  } else if (target.mode === 'new') {
    if (!origin.isPayed || current) fail(409, '顾客还有未结餐单，请从未结餐单加菜')
  } else fail(400, '请核对点餐方式')
  return { state, store, s, memberLevel: origin.memberLevel ?? 0, tableId: session.tableId }
}

export function staffMenu(db: Ledger, staff: Staff, target: StaffTarget) {
  const { store, memberLevel, tableId } = staffTarget(db, staff, target)
  const dishes = store.menu.dishes.flatMap((d) => {
    const row = priceRow(store, memberLevel, {
      cartId: '',
      dishId: d.dishId,
      amount: 1,
      specialMark: '',
    })
    if (!row.available || row.unit_price == null) return []
    const category = store.menu.categories.find((c) => c.categoryId === d.categoryId)!.name
    return [
      { dishId: d.dishId, name: d.name, unitName: d.unitName, unitPrice: row.unit_price, category },
    ]
  })
  return { tableId, dishes }
}

export function placeStaffMeal(db: Ledger, staff: Staff, input: StaffMeal) {
  const { orderId, mode, requestId, tableId, items } = input
  if (!/^[!-~]{1,64}$/.test(requestId ?? '') || !Array.isArray(items) || !items.length)
    fail(400, '请选择要点的菜品')
  const content = JSON.stringify([
    orderId,
    mode,
    tableId,
    items.map((i) => [i.dishId, i.amount, i.specialMark, i.unitPrice]),
  ])
  const previous = db.meals?.orders.find(
    (r) =>
      r.tenantId === staff.tenantId &&
      r.branchId === staff.branchId &&
      r.staffRequest?.requestId === requestId,
  )
  if (previous?.staffRequest) {
    if (previous.staffRequest.operatorId !== staff.userId || previous.staffRequest.content !== content)
      fail(409, '该请求标识已用于其他代点')
    return { orderId: previous.orderId, roundNo: previous.roundNo! }
  }
  const target = staffTarget(db, staff, input)
  if (tableId !== target.tableId) fail(409, '桌号已变更，请重新核对')
  const { state, store, s, memberLevel } = target
  const rows: MealRow[] = []
  for (const item of items) {
    if (
      typeof item.dishId !== 'string' ||
      !item.dishId ||
      typeof item.specialMark !== 'string' ||
      trimmed(item.specialMark).length > 255 ||
      !Number.isSafeInteger(item.amount) ||
      item.amount < 1 ||
      item.amount > 999
    )
      fail(400, '请核对菜品、制作要求和份数')
    const row = priceRow(store, memberLevel, {
      cartId: '',
      dishId: item.dishId,
      amount: item.amount,
      specialMark: trimmed(item.specialMark),
    })
    if (!row.available || row.unit_price !== item.unitPrice)
      fail(409, '菜品供应或价格已变化，请重新选菜')
    const same = rows.find((r) => r.cate_id === row.cate_id && r.special_mark === row.special_mark)
    if (same) same.amount += row.amount
    else rows.push(row)
  }
  const round = placeRound(state, s, tableId ?? '', '', rows, memberLevel)
  round.staffRequest = { operatorId: staff.userId, requestId, content }
  return { orderId: round.orderId, roundNo: round.roundNo! }
}
