import type {
  CouponCampaign,
  CouponCheck,
  CouponDiscount,
  CouponDraft,
  CouponOffer,
  CouponPreview,
  CouponRecord,
  CouponRedeem,
  CouponTicket,
  CouponWallet,
  Order,
  OrderLine,
  Profile,
} from '@weact/api'
import { validatePreview } from './communityImage'
import { onShelf } from './shelf'
import { matchesBranchSearch } from './branchSearch'
import { branches, type Ledger } from './fixtures'
import { fail, field } from './productRules'

// 活动、顾客领到的券相互独立。每张券只保存一笔消费凭据，线上线下共用同一个占用状态。
type Campaign = CouponDraft & { id: string; stopped?: boolean }
type Ticket = {
  id: string
  campaignId: string
  customerId: string
  storeId: string
  claimedAt: string
  code: string
  pin: string
  lockedBy?: string
  record?: CouponRecord
}
export interface CouponState {
  campaigns: Campaign[]
  tickets: Ticket[]
}

export function seedCoupons(): CouponState {
  const now = Date.now()
  const base = {
    startsAt: new Date(now - 86400000).toISOString(),
    endsAt: new Date(now + 90 * 86400000).toISOString(),
    limit: 100,
    productIds: [],
    ownStoreOnly: false,
    originalOnly: false,
  }
  return {
    campaigns: [
      {
        ...base,
        id: 'new',
        name: '金华新客礼',
        kind: 'cash',
        value: 50,
        threshold: 500,
        channel: 'both',
        storeIds: ['jinhua'],
      },
      {
        ...base,
        id: 'spring',
        name: '春日衣橱',
        kind: 'discount',
        value: 9,
        threshold: 299,
        channel: 'online',
        storeIds: [],
      },
      {
        ...base,
        id: 'store',
        name: '到店立减',
        kind: 'cash',
        value: 30,
        threshold: 300,
        channel: 'offline',
        storeIds: [],
      },
    ],
    tickets: [],
  }
}

function state(db: Ledger) {
  return (db.coupons ??= seedCoupons())
}

function activity(db: Ledger, id: string) {
  return state(db).campaigns.find((c) => c.id === id) ?? fail(404, '未找到优惠券活动')
}

function requireAdmin(actor: Profile) {
  if (actor.scope !== 'admin' || !actor.permissions.includes('coupon:manage'))
    fail(403, '仅有管理权限的云总店账号可管理优惠券活动')
}

function requireBranch(actor: Profile) {
  if (actor.scope !== 'subbranch' || !actor.permissions.includes('coupon:redeem'))
    fail(403, '仅有核销权限的分店账号可核销优惠券')
  validateStore(actor.storeId)
}

function validateStore(storeId: string, allowOnline = false) {
  if (allowOnline && storeId === 'online') return
  if (!branches.some((b) => b.id === storeId)) fail(404, '未找到该门店')
}

function inScope(ids: string[], id: string) {
  return !ids.length || ids.includes(id)
}

function describe(db: Ledger, campaign: Campaign, now: number): CouponCampaign {
  const { stopped, ...draft } = campaign
  const issued = state(db).tickets.filter((t) => t.campaignId === draft.id)
  const claimed = issued.length
  const people = new Map<string, NonNullable<CouponCampaign['recipients']>[number]>()
  for (const { customerId, storeId, claimedAt, record } of issued) {
    const row = people.get(customerId) ?? { customerId, storeId, claimedAt, count: 0, used: 0 }
    row.count++
    if (record) row.used++
    people.set(customerId, row)
  }
  let status: CouponCampaign['status'] = 'active'
  if (stopped) status = 'stopped'
  else if (!draft.daysAfterClaim && now < Date.parse(draft.startsAt)) status = 'upcoming'
  else if (!draft.daysAfterClaim && now >= Date.parse(draft.endsAt)) status = 'ended'
  else if (
    claimed + (draft.perClaim ?? 1) > draft.limit ||
    (draft.maxRecipients && people.size >= draft.maxRecipients)
  )
    status = 'exhausted'
  return {
    ...draft,
    productIds: [...draft.productIds],
    storeIds: [...draft.storeIds],
    status,
    recipients: [...people.values()].map((r) => ({
      ...r,
      name: db.members?.records.find((m) => m.id === r.customerId)?.name,
    })),
    claimed,
    locked: issued.filter((t) => t.lockedBy).length,
    used: issued.filter((t) => t.record).length,
  }
}

export function coupons(db: Ledger, actor: Profile) {
  requireAdmin(actor)
  const now = Date.now()
  return state(db).campaigns.map((c) => describe(db, c, now))
}

function exactFields(input: object, allowed: string[]) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !allowed.includes(key))
  ) {
    fail(400, '优惠券请求字段有误')
  }
}

function timestamp(value: string) {
  const date = typeof value === 'string' ? Date.parse(value) : NaN
  // 排除无时区的本地时间，以及 Date.parse 会自动顺延的 2 月 30 日等日期。
  if (
    !Number.isFinite(date) ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
    new Date(value.slice(0, 10)).toISOString().slice(0, 10) !== value.slice(0, 10)
  ) {
    fail(400, '优惠券有效期格式不正确')
  }
  return date
}

function money(value: number, min = 0) {
  return (
    Number.isFinite(value) && value >= min && value <= 999999.99 && Number(value.toFixed(2)) === value
  )
}

function ids(values: string[], max: number, valid: (id: string) => boolean) {
  if (
    !Array.isArray(values) ||
    values.length > max ||
    new Set(values).size !== values.length ||
    !Array.from(values).every(valid)
  )
    fail(400, '请检查适用门店或商品是否有效且不重复')
  return [...values]
}

export function createCoupon(db: Ledger, actor: Profile, data: CouponDraft) {
  requireAdmin(actor)
  exactFields(data, [
    'name',
    'kind',
    'value',
    'threshold',
    'limit',
    'startsAt',
    'endsAt',
    'channel',
    'storeIds',
    'productIds',
    'ownStoreOnly',
    'originalOnly',
    'daysAfterClaim',
    'perClaim',
    'maxRecipients',
    'cover',
    'advertise',
    'instruction',
    'internalRemark',
  ])
  const { kind, value, threshold, limit, channel, ownStoreOnly, originalOnly } = data
  const name = field(data.name, '优惠券名称', 36)
  if (
    !['online', 'offline', 'both'].includes(channel) ||
    typeof ownStoreOnly !== 'boolean' ||
    typeof originalOnly !== 'boolean'
  )
    fail(400, '请检查优惠券使用范围')
  if (channel === 'offline' && Array.isArray(data.storeIds) && !data.storeIds.length)
    fail(400, '请选择线下适用门店')
  if (kind === 'cash') {
    if (!money(value, 0.01)) fail(400, '抵扣金额须为 0.01 至 999999.99 元，最多两位小数')
  } else if (kind === 'discount') {
    if (!Number.isFinite(value) || value < 0.1 || value > 9.9 || Number(value.toFixed(1)) !== value)
      fail(400, '折数须为 0.1 至 9.9，最多一位小数')
  } else if (kind === 'special') {
    if (!Number.isSafeInteger(value) || value <= 0 || value > 999999) fail(400, '特价须为正整数')
    if (!Array.isArray(data.productIds) || !data.productIds.length) fail(400, '特价券须绑定商品')
    if (typeof data.instruction !== 'string' || !data.instruction.trim())
      fail(400, '请填写特价券使用说明')
  } else fail(400, '请选择抵用券、折扣券或特价券')
  if (!money(threshold)) fail(400, '使用门槛须为 0 至 999999.99 元，最多两位小数')
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100000)
    fail(400, '发放数量须为 1 至 100000 的整数')
  const { perClaim = 1, maxRecipients = 0, cover } = data
  if (!Number.isSafeInteger(perClaim) || perClaim < 1 || perClaim > limit)
    fail(400, '每人领取张数必须是正整数且不超过总量')
  if (!Number.isSafeInteger(maxRecipients) || maxRecipients < 0 || maxRecipients > 100000)
    fail(400, '限领人数须为 0 至 100000 的整数')
  const { daysAfterClaim } = data
  if (
    daysAfterClaim !== undefined &&
    (!Number.isInteger(daysAfterClaim) || daysAfterClaim <= 0 || daysAfterClaim > 99999)
  )
    fail(400, '领券有效天数须为 1 至 99999 的整数')
  validatePreview(cover)
  const now = Date.now()
  const start = timestamp(data.startsAt)
  const end = timestamp(data.endsAt)
  if (end <= start || end <= now) fail(400, '结束时间须晚于开始时间和当前时间')
  const storeIds = ids(data.storeIds, branches.length, (id) => branches.some((b) => b.id === id))
  const productIds = ids(data.productIds, 500, (id) =>
    db.catalog.some((p) => p.id === id && !p.recycledAt),
  )
  const campaign: Campaign = {
    id: crypto.randomUUID(),
    name,
    kind,
    value,
    threshold,
    limit,
    channel,
    ownStoreOnly,
    originalOnly,
    ...(daysAfterClaim && { daysAfterClaim }),
    ...(perClaim !== 1 && { perClaim }),
    ...(maxRecipients !== 0 && { maxRecipients }),
    ...(cover && { cover }),
    ...(data.advertise !== undefined && { advertise: field(data.advertise, '宣传语', 255, false) }),
    ...(data.instruction !== undefined && {
      instruction: field(data.instruction, '使用说明', 255, false),
    }),
    ...(data.internalRemark !== undefined && {
      internalRemark: field(data.internalRemark, '内部备注', 300, false),
    }),
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(end).toISOString(),
    storeIds,
    productIds,
  }
  state(db).campaigns.unshift(campaign)
  return describe(db, campaign, now)
}

export function stopCoupon(db: Ledger, actor: Profile, id: string) {
  requireAdmin(actor)
  const campaign = activity(db, id)
  const now = Date.now()
  if (!['active', 'upcoming'].includes(describe(db, campaign, now).status))
    fail(409, '活动已结束、停发或领完，无法重复停发')
  campaign.stopped = true
  return describe(db, campaign, now)
}

function offer(db: Ledger, campaign: Campaign, now: number): CouponOffer {
  const { claimed, locked, used, limit, recipients, maxRecipients, internalRemark, ...publicFields } =
    describe(db, campaign, now)
  return publicFields
}

function validWindow(c: CouponDraft, t: Ticket) {
  if (!c.daysAfterClaim) return { startsAt: c.startsAt, endsAt: c.endsAt }
  return {
    startsAt: t.claimedAt,
    endsAt: new Date(Date.parse(t.claimedAt) + c.daysAfterClaim * 86400000).toISOString(),
  }
}
function presentTicket(db: Ledger, t: Ticket, now: number): CouponTicket {
  const { id, storeId, claimedAt, code, pin, lockedBy, record } = t
  const source = activity(db, t.campaignId)
  const campaign = { ...offer(db, source, now), ...validWindow(source, t) }
  const base = { id, storeId, claimedAt, campaign }
  if (record) {
    return {
      ...base,
      status: 'used',
      usedAt: record.usedAt,
      usedStoreId: record.storeId,
      ...(record.orderId && { orderId: record.orderId }),
    }
  }
  if (lockedBy) return { ...base, status: 'locked', orderId: lockedBy }
  if (now >= Date.parse(campaign.endsAt)) return { ...base, status: 'expired' }
  return { ...base, status: 'available', ...(campaign.channel !== 'online' && { code, pin }) }
}

export function wallet(db: Ledger, customerId: string, storeId: string): CouponWallet {
  validateStore(storeId, true)
  const now = Date.now()
  const rows = state(db)
  const mine = rows.tickets.filter((t) => t.customerId === customerId)
  const claimed = new Set(mine.map((t) => t.campaignId))
  return {
    campaigns: rows.campaigns
      .filter(
        (c) =>
          inScope(c.storeIds, storeId) &&
          (storeId !== 'online' || c.channel !== 'offline') &&
          !claimed.has(c.id),
      )
      .map((c) => offer(db, c, now))
      .filter((c) => c.status === 'active'),
    tickets: mine.map((t) => presentTicket(db, t, now)),
  }
}

function digits(size: number) {
  return Array.from(crypto.getRandomValues(new Uint16Array(size)), (v) => v % 10).join('')
}

export function claimCoupon(db: Ledger, customerId: string, id: string, storeId: string) {
  validateStore(storeId, true)
  const campaign = activity(db, id)
  const now = Date.now()
  const { tickets } = state(db)
  if (storeId === 'online' && campaign.channel === 'offline') fail(403, '到店券仅限实体分店领取')
  if (!inScope(campaign.storeIds, storeId)) fail(403, '本店不在领券范围内')
  if (tickets.some((t) => t.campaignId === id && t.customerId === customerId))
    fail(
      409,
      campaign.perClaim ? '每位顾客限领一次，请查看我的优惠券' : '每位顾客限领一张，请查看我的优惠券',
    )
  if (describe(db, campaign, now).status !== 'active') fail(409, '优惠券已领完或不在发放期内')
  const codes = new Set(tickets.map((t) => t.code))
  const batch = Array.from({ length: campaign.perClaim ?? 1 }, (): Ticket => {
    let code = digits(10)
    while (codes.has(code)) code = digits(10)
    codes.add(code)
    return {
      id: crypto.randomUUID(),
      campaignId: id,
      customerId,
      storeId,
      claimedAt: new Date(now).toISOString(),
      code,
      pin: digits(6),
    }
  })
  // 整批生成成功才入账。领取响应仍为首张券，钱包刷新后显示全部凭证。
  state(db).tickets = batch.concat(tickets)
  return presentTicket(db, batch[0], now)
}

function ownTicket(db: Ledger, customerId: string, id: string) {
  return (
    state(db).tickets.find((t) => t.customerId === customerId && t.id === id) ??
    fail(404, '未找到自己的优惠券')
  )
}

type Line = Pick<OrderLine, 'productId' | 'quantity' | 'unitPrice'>
const cents = (value: number) => Math.round(value * 100)

/** 只累计满足条件的商品行。运费不计门槛，不参与优惠。停发和领完只限制发券。 */
function price(
  db: Ledger,
  t: Ticket,
  storeId: string,
  channel: CouponRecord['channel'],
  items: Line[],
): CouponDiscount {
  if (t.record) fail(409, '优惠券已使用')
  if (t.lockedBy) fail(409, '优惠券已被待付款订单锁定')
  const c = activity(db, t.campaignId)
  const now = Date.now()
  const valid = validWindow(c, t)
  if (now < Date.parse(valid.startsAt) || now >= Date.parse(valid.endsAt))
    fail(409, '优惠券不在有效期内')
  if (c.channel !== 'both' && c.channel !== channel)
    fail(409, channel === 'online' ? '此券仅限门店核销' : '此券仅限线上使用')
  if (!inScope(c.storeIds, storeId) || (c.ownStoreOnly && t.storeId !== storeId))
    fail(403, '此优惠券不适用于本店')
  let eligible = 0
  let specialSaving = 0
  for (const item of items) {
    if (!inScope(c.productIds, item.productId)) continue
    const p = db.catalog.find((p) => p.id === item.productId)
    if (!p || !onShelf(p, storeId) || p.price !== item.unitPrice)
      fail(409, '商品已下架或改价，请重新确认')
    if (c.originalOnly && p.originalPrice && item.unitPrice < p.originalPrice) continue
    eligible += cents(item.unitPrice) * item.quantity
    if (c.kind === 'special')
      specialSaving += Math.max(0, cents(item.unitPrice) - cents(c.value)) * item.quantity
  }
  if (!eligible) fail(409, c.originalOnly ? '仅限指定范围的正价商品' : '未包含优惠券适用商品')
  if (eligible < cents(c.threshold)) fail(409, '适用商品金额未满 ' + c.threshold + ' 元')
  // 折后价统一按分四舍五入，优惠仅抵扣符合条件的部分，至少保留 1 分实付。
  const saving =
    c.kind === 'special'
      ? specialSaving
      : c.kind === 'cash'
        ? cents(c.value)
        : eligible - Math.round((eligible * Math.round(c.value * 10)) / 100)
  const amount = Math.min(saving, eligible - 1)
  if (amount < 1) fail(409, '适用商品金额过低，无法抵扣')
  return { id: t.id, name: c.name, amount: amount / 100 }
}

export function discountCoupon(
  db: Ledger,
  customerId: string,
  storeId: string,
  couponId: string,
  items: OrderLine[],
) {
  validateStore(storeId, true)
  return price(db, ownTicket(db, customerId, couponId), storeId, 'online', items)
}

export function lockCoupon(db: Ledger, order: Order) {
  if (!order.coupon) return
  const ticket = ownTicket(db, order.customerId ?? '', order.coupon.id)
  const discount = price(db, ticket, order.storeId, 'online', order.items)
  if (discount.amount !== order.coupon.amount) fail(409, '优惠金额已更新，请重新确认订单')
  ticket.lockedBy = order.id
}

function reservation(db: Ledger, order: Order, coupon: CouponDiscount) {
  const ticket = ownTicket(db, order.customerId ?? '', coupon.id)
  if (ticket.lockedBy !== order.id || ticket.record) fail(409, '优惠券锁定状态异常，请核对订单')
  return ticket
}

export function releaseCoupon(db: Ledger, order: Order) {
  if (!order.coupon) return
  const ticket = reservation(db, order, order.coupon)
  delete ticket.lockedBy
}

// 以提交时成功锁券为准，支付时跨过活动截止点也能按原价款成交。退款保留消费记录。
export function useCoupon(db: Ledger, order: Order) {
  if (!order.coupon) return
  const ticket = reservation(db, order, order.coupon)
  ticket.record = {
    serialSuffix: ticket.code.slice(-4),
    customerId: ticket.customerId,
    ...order.coupon,
    channel: 'online',
    campaignId: ticket.campaignId,
    storeId: order.storeId,
    orderId: order.id,
    usedAt: new Date().toISOString(),
    operator: '微商城',
    remark: '',
  }
  delete ticket.lockedBy
}

const checkFields = ['code', 'pin', 'productId', 'quantity', 'pri']

function offline(db: Ledger, actor: Profile, data: CouponCheck) {
  requireBranch(actor)
  const { storeId } = actor
  const { code, pin, productId, quantity } = data
  if (
    typeof code !== 'string' ||
    !/^\d{10}$/.test(code) ||
    typeof pin !== 'string' ||
    !/^\d{6}$/.test(pin)
  )
    fail(400, '请输入 10 位券号和 6 位密码')
  const ticket =
    state(db).tickets.find((t) => t.code === code && t.pin === pin) ?? fail(404, '券号或密码有误')
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99)
    fail(400, '核销数量须为 1 至 99 的整数')
  const product =
    db.catalog.find(
      (p) => p.id === productId && !p.recycledAt && p.byStore[storeId] && p.branchActive[storeId],
    ) ?? fail(404, '请选择本店在售商品')
  if (data.pri !== undefined && data.pri !== 0 && data.pri !== 1) fail(400, '请选择正价或折扣价')
  if (data.pri === 0 && activity(db, ticket.campaignId).originalOnly) fail(409, '仅限正价商品')
  const discount = price(db, ticket, storeId, 'offline', [
    { productId, quantity, unitPrice: product.price },
  ])
  const subtotal = cents(product.price) * quantity
  const preview: CouponPreview = {
    ...discount,
    subtotal: subtotal / 100,
    payable: (subtotal - cents(discount.amount)) / 100,
  }
  return { ticket, preview, product }
}

export function checkCoupon(db: Ledger, actor: Profile, data: CouponCheck) {
  exactFields(data, checkFields)
  return offline(db, actor, data).preview
}

/** 线下商品已由 POS 成交。核销时重新验券计价，仅登记消费，不重复扣减库存。 */
export function redeemCoupon(db: Ledger, actor: Profile, data: CouponRedeem): CouponRecord {
  exactFields(data, [...checkFields, 'expectedPayable', 'remark'])
  const { ticket, preview, product } = offline(db, actor, data)
  const remark = field(data.remark, '消费备注', 120, false)
  if (data.expectedPayable !== preview.payable) fail(409, '实付金额有变化，请重新验券')
  const { id, name, amount, subtotal } = preview
  ticket.record = {
    serialSuffix: ticket.code.slice(-4),
    customerId: ticket.customerId,
    id,
    name,
    amount,
    campaignId: ticket.campaignId,
    channel: 'offline',
    ...(data.pri !== undefined && { pri: data.pri }),
    storeId: actor.storeId,
    operator: actor.name,
    usedAt: new Date().toISOString(),
    remark,
    productName: product.name,
    quantity: data.quantity,
    subtotal,
  }
  return { ...ticket.record }
}

export function couponRecords(db: Ledger, actor: Profile): CouponRecord[] {
  if (actor.scope === 'admin') requireAdmin(actor)
  else requireBranch(actor)
  return state(db)
    .tickets.flatMap(({ record }) =>
      record && (actor.scope === 'admin' || actor.storeId === record.storeId) ? [{ ...record }] : [],
    )
    .sort((a, b) => b.usedAt.localeCompare(a.usedAt))
}

/** 分店线下登记和存量演示共用一张顾客券。没有商品报价、验券或额外扣库存请求。 */
export function branchCouponRequest(
  db: Ledger,
  actor: Profile,
  method: string,
  req: { path: string; body?: string; contentType?: string },
) {
  requireBranch(actor)
  const { pathname, searchParams: fields } = new URL(req.path, 'https://weact.invalid')
  const operation = pathname.slice('/Subbranch/CouponEnroll/'.length)
  if (!['read', 'conditionSearchRecord', 'useCoupon'].includes(operation)) fail(404, '未找到该接口')
  if (method !== 'POST' && !(method === 'GET' && operation !== 'useCoupon')) fail(405, '请求方法不正确')
  if (method === 'POST' && req.body) {
    if (!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.contentType || ''))
      fail(400, '请使用表单提交')
    for (const [key, value] of new URLSearchParams(req.body)) fields.append(key, value)
  }
  function integer(key: string, fallback: number) {
    const raw = fields.get(key)
    if (!raw) return fallback
    if (!/^[+-]?\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) fail(400, '请检查 ' + key)
    return Number(raw)
  }
  const { tickets } = state(db)
  if (operation !== 'useCoupon') {
    const page = integer('page', 1)
    const rows = integer('rows', 20)
    if (page < 1 || page > 100000 || rows < 1 || rows > 100) fail(400, '分页范围超出限制')
    const search = fields.get('searchcontent') ?? ''
    const matches = tickets
      .flatMap(({ record, customerId, claimedAt }) =>
        record?.storeId === actor.storeId && matchesBranchSearch(record.name, search)
          ? [
              {
                customercoupon_id: record.id,
                coupon_name: record.name,
                customer_id: customerId,
                get_time: Math.floor(Date.parse(claimedAt) / 1000),
                used_time: Math.floor(Date.parse(record.usedAt) / 1000),
                used_for: record.remark,
                used_remark: record.operator,
              },
            ]
          : [],
      )
      .sort(
        (a, b) => b.used_time - a.used_time || b.customercoupon_id.localeCompare(a.customercoupon_id),
      )
    return { total: matches.length, rows: matches.slice((page - 1) * rows, page * rows) }
  }

  function required(key: string, max: number, fallback = '') {
    const value = fields.get(key) || fallback
    if (!value.trim() || value.length > max) fail(400, '请检查 ' + key)
    return value.trim()
  }
  const code = required('csn', 32)
  const pin = required('cps', 32)
  const original = integer('pri', 0) === 1
  const matching = tickets.filter((t) => t.code === code && t.pin === pin)
  if (!matching.length) fail(404, '记录不存在')
  if (matching.length > 1) fail(409, '历史库中有重复记录，请核对')
  const ticket = matching[0]
  const campaign = activity(db, ticket.campaignId)
  const now = Math.floor(Date.now() / 1000)
  const start = Math.floor(
    Date.parse(campaign.daysAfterClaim ? ticket.claimedAt : campaign.startsAt) / 1000,
  )
  const end = campaign.daysAfterClaim
    ? start + campaign.daysAfterClaim * 86400 - 1
    : Math.floor(Date.parse(campaign.endsAt) / 1000)
  if (ticket.record || ticket.lockedBy || campaign.channel === 'online' || now < start || now > end)
    fail(409, '优惠券当前不可线下使用')
  if (campaign.ownStoreOnly && actor.storeId !== ticket.storeId) fail(409, '仅限领券门店')
  if (!inScope(campaign.storeIds, actor.storeId)) fail(409, '当前门店不在适用范围')
  if (campaign.originalOnly && !original) fail(409, '仅限正价商品')
  ticket.record = {
    id: ticket.id,
    campaignId: ticket.campaignId,
    customerId: ticket.customerId,
    name: campaign.name,
    channel: 'offline',
    storeId: actor.storeId,
    operator: actor.username,
    remark: required('usf', 255, '购物'),
    usedAt: new Date(now * 1000).toISOString(),
  }
  return { status: 1, msg: '优惠券使用成功' }
}
