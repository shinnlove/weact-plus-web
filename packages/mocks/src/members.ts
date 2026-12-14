import { validatePreview } from './communityImage'
import type {
  BranchMember,
  Member,
  MemberCenter,
  MemberDraft,
  MemberProfile,
  MemberProgram,
  MemberStatus,
  MemberUpdate,
  Order,
  PointsAdjustment,
  PointsEntry,
  Profile,
  ProfileUpdate,
  Redemption,
} from '@weact/api'
import { branches, cloud, mallStores, type Ledger, type StockedProduct } from './fixtures'
import { fail } from './productRules'
import { onShelf } from './shelf'

/** 会员按品牌唯一。归属店决定查询权限，购买门店变化不会创建独立的积分账户。 */
export interface MemberState {
  program: MemberProgram
  records: Member[]
  entries: (PointsEntry & { memberId: string; orderId?: string })[]
}

const hour = 60 * 60 * 1000
const profiles = ['name', 'nickname', 'phone', 'gender', 'birthday', 'email', 'address']
const draftFields = [...profiles, 'storeId', 'cardNumber', 'manualLevel']
const labels: Record<PointsEntry['type'], string> = {
  opening: '期初积分',
  gift: '礼品兑换',
  adjust: '品牌调整',
  earn: '订单签收',
  refund: '退款冲回',
  redeem: '积分兑换',
  return: '兑换退回',
}

function storeName(id: string) {
  if (id === cloud) return '直属总店'
  return branches.find((store) => store.id === id)?.name ?? fail(400, '请选择有效的归属门店')
}

function levelFor(program: MemberProgram, member: Pick<Member, 'manualLevel' | 'points'>) {
  const { tiers } = program
  const tier =
    member.manualLevel === null
      ? (tiers
          .slice()
          .reverse()
          .find((t) => !t.removed && member.points >= t.minPoints) ?? tiers[0])
      : tiers[member.manualLevel - 1]
  return { level: tier.level, levelName: tier.name }
}

function post(
  state: MemberState,
  member: Member,
  line: Omit<PointsEntry, 'id' | 'balance'> & { orderId?: string },
) {
  const balance = member.points + line.delta
  if (!Number.isSafeInteger(balance)) fail(409, '积分余额超出可用范围')
  state.entries.unshift({ ...line, memberId: member.id, id: crypto.randomUUID(), balance })
  member.points = balance
  Object.assign(member, levelFor(state.program, member))
  member.version++
}

/** 以原签收流水作为冲回依据，不能把已包含件数的行积分再乘一遍件数。 */
function postOrder(state: MemberState, order: Order, type: 'earn' | 'refund', at: string) {
  const member = state.records.find((m) => m.id === order.customerId)
  if (!member) return
  const entries = state.entries.filter((e) => e.memberId === member.id && e.orderId === order.id)
  if (entries.some((e) => e.type === type)) return
  const credit = type === 'earn' ? order.rewardPoints : entries.find((e) => e.type === 'earn')?.delta
  if (!credit || !Number.isSafeInteger(credit) || credit < 0) return
  post(state, member, {
    type,
    at,
    reason: labels[type],
    operator: '订单系统',
    orderId: order.id,
    orderNumber: order.number,
    delta: type === 'earn' ? credit : -credit,
  })
}

export function seedMembers(orders: Order[]): MemberState {
  const state: MemberState = {
    program: {
      version: 1,
      cardName: '素川会员卡',
      theme: 'ink',
      benefits: '各门店共享会员积分。订单签收后返分，整单退款后冲回。各等级可查看相应的积分换购专区。',
      tiers: [
        { level: 1, name: '初见', minPoints: 0, benefit: '新品上架提醒、一级积分换购' },
        { level: 2, name: '知己', minPoints: 500, benefit: '专属导购搭配建议、二级积分换购' },
        { level: 3, name: '挚友', minPoints: 1500, benefit: '新品优先试穿、三级积分换购' },
      ],
    },
    records: [],
    entries: [],
  }
  const seeds: [string, string, number][] = [
    ['顾客小禾', 'jinhua', 300],
    ['叶舟', 'jinhua', 860],
    ['许宁', 'hangzhou', 1800],
    ['周桐', 'shanghai', 100],
    ['梁乐', cloud, 2800],
    ['韩雨', 'hangzhou', 680],
    ['金盈', 'jinhua', 1880],
    ['苏琳', 'shanghai', 210],
  ]
  // 第一次升级时，以最早的历史订单为界，保证期初积分在交易流水之前入账。
  const first = orders.reduce((at, order) => Math.min(at, Date.parse(order.createdAt) || at), Date.now())
  seeds.forEach(([name, storeId, points], index) => {
    const createdAt = new Date(first - (180 - index * 10) * 24 * hour).toISOString()
    const record: Member = {
      id: index === 0 ? 'demo-customer' : 'M' + (1001 + index),
      name,
      nickname: index === 0 ? '小禾' : '',
      phone: '1380006' + (1001 + index),
      gender: '保密',
      birthday: '',
      email: '',
      address: '',
      enabled: true,
      storeId,
      storeName: storeName(storeId),
      source: index % 2 ? 'offline' : 'online',
      cardNumber: 'SC2026' + (1001 + index),
      createdAt,
      version: 0,
      manualLevel: null,
      points: 0,
      level: 1,
      levelName: '',
    }
    state.records.push(record)
    post(state, record, {
      type: 'opening',
      at: createdAt,
      delta: points,
      reason: labels.opening,
      operator: '系统',
    })
  })
  // v04 没有会员账本。按真实发生顺序补记签收及其后退款，不把申请或未签收退款当成已发分。
  const events: { order: Order; type: 'earn' | 'refund'; at: string }[] = []
  for (const order of orders) {
    if (!order.customerId || !order.rewardPoints) continue
    const signedAt = order.signedAt ?? order.history.find((h) => h.message.startsWith('确认收货'))?.at
    const signed =
      order.status === 'completed' ||
      (['refund_pending', 'refunded'].includes(order.status) &&
        order.refund?.previousStatus === 'completed')
    if (!signedAt || !signed) continue
    events.push({ order, type: 'earn', at: signedAt })
    if (order.status === 'refunded')
      events.push({ order, type: 'refund', at: order.refund?.resolvedAt ?? signedAt })
  }
  events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  for (const event of events) postOrder(state, event.order, event.type, event.at)
  return state
}

function state(db: Ledger) {
  return (db.members ??= seedMembers(db.orders))
}

/** 与订单写入共用一次账本提交。禁用会员也须允许已付款订单履约或退款。 */
export function syncOrderPoints(db: Ledger, order: Order) {
  if (!order.customerId) return
  if (order.status === 'completed' && order.signedAt) {
    postOrder(state(db), order, 'earn', order.signedAt)
  } else if (order.status === 'refunded' && order.refund?.previousStatus === 'completed') {
    postOrder(state(db), order, 'refund', order.refund.resolvedAt ?? new Date().toISOString())
  }
}

function lookup(db: Ledger, id: string) {
  return state(db).records.find((m) => m.id === id) ?? fail(404, '未找到该会员')
}

export function memberById(db: Ledger, customerId: string): Member {
  return structuredClone(lookup(db, customerId))
}

export function requireActiveMember(db: Ledger, customerId: string) {
  const current = memberById(db, customerId)
  if (!current.enabled) fail(403, '会员已停用，请联系门店')
  return current
}

/** 退分以原兑换流水为准。即使会员已停用或商品规则已改，也可取消未交付的兑换单。 */
export function postRedemptionPoints(
  db: Ledger,
  customerId: string,
  order: Pick<Redemption, 'id' | 'points'>,
  type: 'redeem' | 'return',
  at: string,
  operator: string,
) {
  const member = lookup(db, customerId)
  const ledger = state(db)
  const entries = ledger.entries.filter((e) => e.orderId === order.id)
  if (!Number.isSafeInteger(order.points) || order.points <= 0) fail(409, '兑换积分异常')
  if (type === 'redeem') {
    if (!member.enabled) fail(403, '会员已停用，请联系门店')
    if (entries.length) fail(409, '兑换单已记账')
    if (member.points < order.points) fail(409, '可用积分不足')
  } else if (
    entries.length !== 1 ||
    entries[0].type !== 'redeem' ||
    entries[0].memberId !== customerId ||
    entries[0].delta !== -order.points
  ) {
    fail(409, '积分已退回或原兑换流水异常，请核对')
  }
  post(ledger, member, {
    type,
    at,
    operator,
    reason: labels[type],
    orderId: order.id,
    orderNumber: order.id,
    delta: type === 'redeem' ? -order.points : order.points,
  })
}

export function postGiftPoints(
  db: Ledger,
  customerId: string,
  receiptId: string,
  points: number,
  at: string,
) {
  const member = lookup(db, customerId)
  if (!member.enabled) fail(403, '会员已停用，请联系门店')
  if (!Number.isSafeInteger(points) || points < 1 || member.points < points) fail(409, '可用积分不足')
  const ledger = state(db)
  if (ledger.entries.some((e) => e.orderId === receiptId)) fail(409, '该礼品已记账')
  post(ledger, member, {
    type: 'gift',
    delta: -points,
    orderId: receiptId,
    orderNumber: receiptId,
    reason: labels.gift,
    operator: '顾客本人',
    at,
  })
}

function access(actor: Profile, permission = 'member:read') {
  if (
    actor.scope !== 'admin' ||
    !actor.permissions.includes('member:read') ||
    !actor.permissions.includes(permission)
  )
    fail(403, '当前账号无此会员管理权限')
}

export function maskMember(m: Member): BranchMember {
  const { id, level, levelName, points, enabled, createdAt, source, storeId, storeName } = m
  return {
    id,
    level,
    levelName,
    points,
    enabled,
    createdAt,
    source,
    storeId,
    storeName,
    name: Array.from(m.name)[0] + '**',
    phone: m.phone.slice(0, 3) + '****' + m.phone.slice(-4),
    cardNumber:
      m.cardNumber.length <= 6 ? '******' + m.cardNumber.slice(-2) : '****' + m.cardNumber.slice(-4),
  }
}

export function members(db: Ledger, actor: Profile): (Member | BranchMember)[] {
  if (!actor.permissions.includes('member:read')) fail(403, '无会员查询权限')
  const { records } = state(db)
  return actor.scope === 'admin'
    ? structuredClone(records)
    : records.filter((m) => m.storeId === actor.storeId).map(maskMember)
}

export function member(db: Ledger, actor: Profile, id: string) {
  access(actor)
  return memberById(db, id)
}

function checkFields(input: unknown, allowed: string[]) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !allowed.includes(key))
  )
    fail(400, '请求字段不正确')
}

function text(value: string, label: string, max: number, optional = false) {
  if (typeof value !== 'string' || (!optional && !value.trim()) || value.length > max)
    fail(400, '请检查' + label + '，最多 ' + max + ' 字')
  return value.trim()
}

function checkVersion(input: { version: number }, current: { version: number }) {
  if (!Number.isSafeInteger(input.version) || input.version < 1) fail(400, '请提供有效版本号')
  if (input.version !== current.version) fail(409, '信息已更新，请刷新后重试')
}

function checkProfile(db: Ledger, input: MemberProfile, id?: string): MemberProfile {
  const { gender, phone } = input
  if (typeof phone !== 'string' || !/^1[3-9]\d{9}$/.test(phone)) fail(400, '请填写 11 位手机号')
  if (state(db).records.some((m) => m.id !== id && m.phone === phone)) fail(409, '手机号已使用')
  if (gender !== '男' && gender !== '女' && gender !== '保密') fail(400, '请选择性别')
  const birthday = text(input.birthday, '生日', 10, true)
  if (birthday) {
    const date = new Date(birthday + 'T00:00:00Z')
    const today = new Date(Date.now() + 8 * hour).toISOString().slice(0, 10)
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(birthday) ||
      !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== birthday ||
      birthday > today
    )
      fail(400, '生日应为有效日期，不能晚于今天')
  }
  const email = text(input.email, '邮箱', 100, true)
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, '邮箱格式不正确')
  return {
    name: text(input.name, '姓名', 30),
    nickname: text(input.nickname, '昵称', 30, true),
    phone,
    gender,
    birthday,
    email,
    address: text(input.address, '地址', 200, true),
  }
}

function checkDraft(db: Ledger, input: MemberDraft, current?: Member): MemberDraft {
  const profile = checkProfile(db, input, current?.id)
  const { manualLevel, storeId } = input
  if (
    manualLevel !== null &&
    (![1, 2, 3].includes(manualLevel) || state(db).program.tiers[manualLevel - 1].removed)
  )
    fail(400, '请选择有效的会员等级')
  storeName(storeId)
  const cardNumber =
    text(input.cardNumber, '会员卡号', 32, true).toUpperCase() ||
    current?.cardNumber ||
    'SC' + crypto.randomUUID().slice(0, 8).toUpperCase()
  if (!/^[A-Z0-9-]{4,32}$/.test(cardNumber)) fail(400, '会员卡号为 4 至 32 位字母、数字或连字符')
  if (state(db).records.some((m) => m.id !== current?.id && m.cardNumber === cardNumber))
    fail(409, '会员卡号已使用')
  return { ...profile, cardNumber, manualLevel, storeId }
}

export function createMember(db: Ledger, actor: Profile, input: MemberDraft): Member {
  access(actor, 'member:write')
  checkFields(input, draftFields)
  const draft = checkDraft(db, input)
  const created: Member = {
    ...draft,
    id: 'M' + crypto.randomUUID(),
    source: 'offline',
    createdAt: new Date().toISOString(),
    storeName: storeName(draft.storeId),
    version: 1,
    enabled: true,
    points: 0,
    ...levelFor(state(db).program, { manualLevel: draft.manualLevel, points: 0 }),
  }
  state(db).records.unshift(created)
  return structuredClone(created)
}

function editable(db: Ledger, id: string, input: { version: number }) {
  const current = lookup(db, id)
  checkVersion(input, current)
  if (!current.enabled) fail(409, '会员已停用，请先启用')
  return current
}

export function updateMember(db: Ledger, actor: Profile, id: string, input: MemberUpdate): Member {
  access(actor, 'member:write')
  checkFields(input, [...draftFields, 'version'])
  const current = editable(db, id, input)
  const draft = checkDraft(db, input, current)
  Object.assign(current, draft, { storeName: storeName(draft.storeId) })
  Object.assign(current, levelFor(state(db).program, current))
  current.version++
  return structuredClone(current)
}

export function setMemberStatus(db: Ledger, actor: Profile, id: string, input: MemberStatus): Member {
  access(actor, 'member:write')
  checkFields(input, ['version', 'enabled'])
  const current = lookup(db, id)
  checkVersion(input, current)
  if (typeof input.enabled !== 'boolean') fail(400, '请选择有效的会员状态')
  if (input.enabled === current.enabled) fail(409, '会员状态未变化')
  current.enabled = input.enabled
  current.version++
  return structuredClone(current)
}

function entriesFor(db: Ledger, id: string, admin: boolean): PointsEntry[] {
  return state(db)
    .entries.filter((entry) => entry.memberId === id)
    .map(({ memberId, orderId, operator, reason, ...entry }) => ({
      ...entry,
      ...(admin ? { operator, reason } : { reason: labels[entry.type] }),
    }))
}

export function memberPoints(db: Ledger, actor: Profile, id: string) {
  access(actor, 'member:points')
  lookup(db, id)
  return entriesFor(db, id, true)
}

export function adjustPoints(db: Ledger, actor: Profile, id: string, input: PointsAdjustment) {
  access(actor, 'member:points')
  checkFields(input, ['version', 'delta', 'reason'])
  const current = editable(db, id, input)
  const { delta } = input
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 999999)
    fail(400, '请填写 -999999 至 999999 的非零整数')
  if (delta < 0 && current.points + delta < 0) fail(409, '可用积分不足')
  post(state(db), current, {
    type: 'adjust',
    at: new Date().toISOString(),
    operator: actor.name,
    reason: text(input.reason, '调整原因', 200),
    delta,
  })
  return structuredClone(current)
}

export function memberProgram(db: Ledger, actor: Profile): MemberProgram {
  access(actor)
  return structuredClone(state(db).program)
}

export function updateMemberProgram(db: Ledger, actor: Profile, input: MemberProgram) {
  access(actor, 'member:program')
  checkFields(input, ['version', 'cardName', 'theme', 'benefits', 'tiers', 'cover', 'privilegeImage'])
  validatePreview(input.cover)
  validatePreview(input.privilegeImage)
  const current = state(db)
  checkVersion(input, current.program)
  if (!['ink', 'gold', 'jade'].includes(input.theme)) fail(400, '请选择会员卡样式')
  if (!Array.isArray(input.tiers) || input.tiers.length !== 3) fail(400, '请完整配置三级会员')
  const names = new Set<string>()
  const tiers = Array.from(input.tiers, (tier, index) => {
    checkFields(tier, ['level', 'name', 'minPoints', 'benefit', 'removed'])
    if (tier.removed !== undefined && typeof tier.removed !== 'boolean') fail(400, '等级状态有误')
    if (tier.removed && current.records.some((m) => m.level === tier.level))
      fail(409, '请先调整正在使用此等级的会员')
    if (tier.removed && tier.level === 1) fail(409, '自动定级需要保留一级会员')
    const { level, minPoints } = tier
    if (
      level !== index + 1 ||
      !Number.isInteger(minPoints) ||
      minPoints > 999999 ||
      (index === 0 ? minPoints !== 0 : minPoints <= input.tiers[index - 1].minPoints)
    )
      fail(400, '一级门槛须为零，二、三级门槛须为严格递增的整数且不超过 999999')
    const name = text(tier.name, '等级名称', 50)
    if (names.has(name)) fail(400, '等级名称不能重复')
    names.add(name)
    return {
      ...(tier.removed && { removed: true }),
      level,
      name,
      minPoints,
      benefit: text(tier.benefit, '等级权益', 5000),
    }
  })
  current.program = {
    version: current.program.version + 1,
    ...(input.cover && { cover: input.cover }),
    ...(input.privilegeImage && { privilegeImage: input.privilegeImage }),
    cardName: text(input.cardName, '会员卡名称', 30),
    benefits: text(input.benefits, '会员权益', 10000),
    theme: input.theme,
    tiers,
  }
  for (const record of current.records) {
    const tier = levelFor(current.program, record)
    if (record.level !== tier.level || record.levelName !== tier.levelName)
      Object.assign(record, tier, { version: record.version + 1 })
  }
  return structuredClone(current.program)
}

export function exchangePoints(product: StockedProduct, level: Member['level']) {
  if (product.score_onshelf === 0 || !product.exchangeEnabled) return
  const rule = product.exchangeRules?.find((r) => r.enabled && r.level === level)
  if (rule && Number.isInteger(rule.points) && rule.points > 0 && rule.points <= 999999999)
    return rule.points
}

export function memberCenter(db: Ledger, customerId: string): MemberCenter {
  const current = memberById(db, customerId)
  const exchangeOffers: MemberCenter['exchangeOffers'] = []
  // 与商城货架保持一致，云库和未授权门店不能出现在换购专区。
  for (const product of db.catalog) {
    const points = exchangePoints(product, current.level)
    if (!points) continue
    for (const { id: storeId } of mallStores) {
      if (onShelf(product, storeId)) exchangeOffers.push({ storeId, productId: product.id, points })
    }
  }
  return {
    member: current,
    program: structuredClone(state(db).program),
    entries: entriesFor(db, customerId, false),
    exchangeOffers,
  }
}

export function updateProfile(db: Ledger, customerId: string, input: ProfileUpdate) {
  checkFields(input, [...profiles, 'version'])
  const current = editable(db, customerId, input)
  const profile = checkProfile(db, input, customerId)
  Object.assign(current, profile)
  current.version++
  return memberCenter(db, customerId)
}
