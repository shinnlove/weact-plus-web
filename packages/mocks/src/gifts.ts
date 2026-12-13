import type {
  GiftBoard,
  GiftCampaign,
  GiftCheck,
  GiftClaim,
  GiftDraft,
  GiftIssue,
  GiftReceipt,
  GiftRecord,
  GiftWallet,
  Profile,
  VerifiedGift,
} from '@weact/api'
import { type Ledger } from './fixtures'
import { memberById, postGiftPoints, requireActiveMember } from './members'
import { fail, integer, validateUpload } from './productRules'

interface StoredClaim {
  memberId: string
  request: GiftClaim
  receipt: Omit<GiftReceipt, 'description' | 'image'>
  memberName: string
  cardNumber: string
  phone: string
  address: string
  operator?: string
}
export interface GiftState {
  activities: GiftCampaign[]
  claims: StoredClaim[]
  requests: { actor: string; requestId: string; id: string }[]
}

// 旧账本按需初始化，不给现有顾客补发积分、领取记录或商品库存。
function state(db: Ledger): GiftState {
  return (db.gifts ??= {
    activities: [
      {
        id: 'GA01',
        name: '素川帆布手提袋',
        description: '本色棉帆布，轻便耐用。凭兑换码到品牌服务台领取。',
        image: '',
        points: 120,
        total: 30,
        claimed: 0,
        active: true,
        version: 1,
      },
      {
        id: 'GA02',
        name: '羊毛衣物护理套装',
        description: '含便携衣刷和防尘收纳袋。凭兑换码到品牌服务台领取。',
        image: '',
        points: 260,
        total: 12,
        claimed: 0,
        active: true,
        version: 1,
      },
      {
        id: 'GA03',
        name: '冬日羊绒围巾礼盒',
        description: '暖灰色围巾配节日礼盒。领取前请联系品牌客服。',
        image: '',
        points: 600,
        total: 5,
        claimed: 0,
        active: true,
        version: 1,
      },
    ],
    claims: [],
    requests: [],
  })
}
function access(actor: Profile, write = true) {
  if (
    actor.scope !== 'admin' ||
    !actor.permissions.includes('member:read') ||
    !actor.permissions.includes('gift:read') ||
    (write && !actor.permissions.includes('gift:manage'))
  )
    fail(403, '无礼品活动权限')
}
function fields(data: unknown, keys: string[]) {
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    Object.keys(data).some((k) => !keys.includes(k)) ||
    keys.some((k) => !Object.hasOwn(data, k))
  )
    fail(400, '礼品请求字段不正确')
}
function request(id: string) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{8,80}$/.test(id)) fail(400, '请求编号格式错误')
}
function positive(value: number, label: string) {
  if (integer(value, label) < 1) fail(400, label + '必须为正整数')
}
function version(input: number, current: number) {
  if (!Number.isSafeInteger(input) || input < 1) fail(400, '请提供有效版本号')
  if (input !== current) fail(409, '信息已更新，请刷新后重试')
}
function random(length: number) {
  return Array.from(crypto.getRandomValues(new Uint8Array(length)), (v) =>
    v.toString(16).padStart(2, '0'),
  )
    .join('')
    .toUpperCase()
}
function find(ledger: GiftState, id: string) {
  return ledger.activities.find((a) => a.id === id) ?? fail(404, '未找到礼品活动')
}
function record(row: StoredClaim): GiftRecord {
  const { code, ...receipt } = row.receipt
  return {
    ...receipt,
    memberName: row.memberName,
    cardNumber: row.cardNumber,
    maskedPhone: row.phone.slice(0, 3) + '****' + row.phone.slice(-4),
    ...(row.operator && { operator: row.operator }),
  }
}
export function giftBoard(db: Ledger, actor: Profile): GiftBoard {
  access(actor, false)
  const ledger = state(db)
  return { activities: structuredClone(ledger.activities), claims: ledger.claims.map(record) }
}
export function createGift(db: Ledger, actor: Profile, data: GiftDraft): GiftCampaign {
  access(actor)
  fields(data, ['requestId', 'name', 'description', 'image', 'points', 'total'])
  request(data.requestId)
  positive(data.points, '所需积分')
  positive(data.total, '兑换数量')
  if (typeof data.name !== 'string' || !data.name.trim() || data.name.length > 60)
    fail(400, '请填写 1 至 60 字礼品名称')
  if (typeof data.description !== 'string' || data.description.length > 300)
    fail(400, '礼品描述最多 300 字')
  const campaign = {
    name: data.name.trim(),
    description: data.description.trim(),
    image: data.image === '' ? '' : validateUpload(data.image),
    points: data.points,
    total: data.total,
  }
  const ledger = state(db)
  const prior = ledger.requests.find((r) => r.actor === actor.username && r.requestId === data.requestId)
  if (prior) {
    const old = find(ledger, prior.id)
    if (Object.entries(campaign).some(([key, value]) => old[key as keyof typeof campaign] !== value))
      fail(409, '活动请求编号已使用')
    return structuredClone(old)
  }
  const created = { ...campaign, id: 'GA' + random(8), version: 1, active: true, claimed: 0 }
  ledger.activities.unshift(created)
  ledger.requests.push({ actor: actor.username, requestId: data.requestId, id: created.id })
  return structuredClone(created)
}
export function stopGift(db: Ledger, actor: Profile, id: string, expected: number) {
  access(actor)
  const gift = find(state(db), id)
  version(expected, gift.version)
  if (!gift.active) fail(409, '活动已停止')
  gift.active = false
  gift.version++
  return structuredClone(gift)
}
// 活动发布后仅可停止，凭证仍可显示原礼品图与领取说明。账本不重复存储图片。
function presentReceipt(ledger: GiftState, receipt: StoredClaim['receipt']): GiftReceipt {
  const { description, image } = find(ledger, receipt.giftId)
  return { ...receipt, description, image }
}
export function giftWallet(db: Ledger, customerId: string): GiftWallet {
  const { enabled, points } = memberById(db, customerId)
  const ledger = state(db)
  return structuredClone({
    balance: points,
    enabled,
    activities: ledger.activities.filter((g) => g.active),
    claims: ledger.claims
      .filter((c) => c.memberId === customerId)
      .map((c) => presentReceipt(ledger, c.receipt)),
  })
}
export function claimGift(db: Ledger, customerId: string, id: string, data: GiftClaim): GiftReceipt {
  fields(data, ['requestId', 'version', 'expectedPoints'])
  request(data.requestId)
  positive(data.expectedPoints, '所需积分')
  const ledger = state(db)
  const replay = ledger.claims.find(
    (c) => c.memberId === customerId && c.request.requestId === data.requestId,
  )
  if (replay) {
    if (
      replay.receipt.giftId !== id ||
      replay.request.version !== data.version ||
      replay.request.expectedPoints !== data.expectedPoints
    )
      fail(409, '请求编号已使用，请核对兑换历史')
    return presentReceipt(ledger, replay.receipt)
  }
  const member = requireActiveMember(db, customerId)
  const gift = find(ledger, id)
  version(data.version, gift.version)
  if (!gift.active || gift.claimed >= gift.total) fail(409, '活动已停止或名额已领完')
  if (gift.points !== data.expectedPoints) fail(409, '所需积分已变化，请刷新')
  const receipt: StoredClaim['receipt'] = {
    id: 'GF' + random(8),
    version: 1,
    giftId: id,
    name: gift.name,
    points: gift.points,
    claimedAt: new Date().toISOString(),
    code: random(5),
  }
  // 原子提交：先完成所有校验，再扣品牌积分、占用活动名额并留存凭证。无商品仓位变更。
  postGiftPoints(db, customerId, receipt.id, gift.points, receipt.claimedAt)
  gift.claimed++
  gift.version++
  ledger.claims.unshift({
    memberId: customerId,
    request: { ...data },
    receipt,
    memberName: member.name,
    phone: member.phone,
    address: member.address,
    cardNumber: member.cardNumber,
  })
  return presentReceipt(ledger, receipt)
}
function verified(db: Ledger, id: string, data: GiftCheck) {
  if (typeof data.code !== 'string' || !/^[0-9A-F]{10}$/.test(data.code))
    fail(400, '请输入 10 位礼品兑换码')
  const row = state(db).claims.find((c) => c.receipt.id === id) ?? fail(404, '未找到兑换记录')
  version(data.version, row.receipt.version)
  if (row.receipt.issuedAt) fail(409, '礼品已发放')
  if (row.receipt.code !== data.code) fail(400, '兑换码与当前记录不匹配')
  return row
}
export function checkGift(db: Ledger, actor: Profile, id: string, data: GiftCheck): VerifiedGift {
  access(actor)
  fields(data, ['code', 'version'])
  const row = verified(db, id, data)
  return { record: record(row), phone: row.phone, address: row.address }
}
export function issueGift(db: Ledger, actor: Profile, id: string, data: GiftIssue): GiftRecord {
  access(actor)
  fields(data, ['code', 'version', 'confirmed'])
  if (data.confirmed !== true) fail(400, '请先核实礼品交付')
  // 发放时重验兑换码和版本，停止活动或停用会员都不消除已经扣分的权益。
  const row = verified(db, id, data)
  row.receipt.issuedAt = new Date().toISOString()
  row.receipt.version++
  delete row.receipt.code
  row.operator = actor.name
  return record(row)
}
