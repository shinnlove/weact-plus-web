import { validatePreview } from './communityImage'
import type {
  Guide,
  GuideDraft,
  GuideEdit,
  GuideSelection,
  GuideStatus,
  MallGuide,
  Order,
  Profile,
} from '@weact/api'
import { branches, storeName, type Ledger } from './fixtures'
import { maskMember, memberById, requireActiveMember } from './members'
import { fail, field } from './productRules'

// 成交快照决定提成和评价资格。历史数据用 -1 表示没有专属导购。
export function orderGuideId(order: Pick<Order, 'storeId' | 'guideId'>) {
  const { storeId, guideId } = order
  return guideId && guideId !== '-1' && branches.some((store) => store.id === storeId) ? guideId : ''
}

type GuideRow = GuideDraft & GuideStatus & { id: string; createdAt: string }
type Binding = { customerId: string; storeId: string; guideId: string; selectedAt: string }
type Change = GuideSelection & {
  customerId: string
  storeId: string
  at: string
  source: 'customer' | 'disabled'
}

export type GuideState = { records: GuideRow[]; bindings: Binding[]; changes: Change[] }

// 保留原商城按店展示的顺序和导购 ID，避免已有订单失去关联。
const samples = [
  ['jinhua', '陈溪', '溪溪', '擅长羊毛大衣和通勤叠穿。'],
  ['jinhua', '方晴', '小晴', '为你挑选舒适的日常搭配。'],
  ['hangzhou', '林潇', '小林', '欢迎咨询针织单品与尺码。'],
  ['hangzhou', '徐宁', '阿宁', '擅长简约风格与商务造型。'],
  ['shanghai', '吴桐', '桐桐', '陪你挑选合身的风衣和外套。'],
  ['shanghai', '谢岚', '小岚', '擅长色彩与季节搭配。'],
]

function staff() {
  const now = Date.now()
  return samples.map<GuideRow>(([storeId, name, nickname, introduction], index) => ({
    id: storeId + '-' + ((index % 2) + 1),
    storeId,
    name,
    nickname,
    introduction,
    number: 'DG00' + (index + 1),
    phone: '1390000100' + (index + 1),
    sex: '未填写',
    birthday: '',
    level: index % 2 ? '中级' : '高级',
    role: index % 2 ? '普通导购' : '大堂经理',
    createdAt: new Date(now - (240 - index) * 86400000).toISOString(),
    active: true,
    version: 1,
  }))
}

export function seedGuides(fresh = false): GuideState {
  const records = staff()
  // 新演示可直接体验专属导购，升级账本不据历史订单推断顾客的选择。
  const bindings = fresh
    ? records.map(({ storeId, id }, index) => ({
        storeId,
        guideId: id,
        customerId: ['demo-customer', 'M1002', 'M1003', 'M1006', 'M1004', 'M1008'][index],
        selectedAt: new Date(Date.now() - (6 - index) * 3600000).toISOString(),
      }))
    : []
  return { records, bindings, changes: [] }
}

/** 仅为新演示的历史样例分配业绩。真实改名、换导购、停用都不能重写归属或重算提成。 */
export function seedGuideOrders(orders: Order[]) {
  const rows = staff()
  const counts = new Map<string, number>()
  for (const order of orders) {
    if (!order.number.startsWith('SC') || order.guideId || order.guideName) continue
    const team = rows.filter((r) => r.storeId === order.storeId)
    if (!team.length) continue
    const index = counts.get(order.storeId) ?? 0
    const guide = team[index % team.length]
    counts.set(order.storeId, index + 1)
    order.guideId = guide.id
    order.guideName = guide.name
    if (order.commission !== undefined) continue
    let cents = 0
    for (const line of order.items) {
      line.commission ??=
        line.productId === 'SC-26103'
          ? Math.round((Math.round(line.unitPrice * 100) * line.quantity * 5) / 100) / 100
          : 10 * line.quantity
      cents += Math.round(line.commission * 100)
    }
    order.commission = cents / 100
  }
  return orders
}

function state(db: Ledger) {
  return (db.guides ??= seedGuides())
}

function checkStore(storeId: string) {
  if (!branches.some((b) => b.id === storeId)) fail(404, '未找到该门店')
}

function canSee(actor: Profile, storeId: string) {
  return actor.scope === 'admin' || actor.storeId === storeId
}

function requirePermission(actor: Profile, key: 'guide:read' | 'guide:write') {
  if (!actor.permissions.includes(key)) fail(403, '当前账号没有该导购操作权限')
}

function forUpdate(db: Ledger, actor: Profile, id: string, version: number) {
  requirePermission(actor, 'guide:write')
  const row = state(db).records.find((r) => r.id === id && canSee(actor, r.storeId))
  if (!row) fail(404, '未找到该导购')
  if (!Number.isSafeInteger(version) || version <= 0) fail(400, '导购版本号无效')
  if (row.version !== version) fail(409, '导购资料已变化，请刷新重试')
  return row
}

function exact(data: object, keys: string[]) {
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    Object.keys(data).length !== keys.length ||
    !keys.every((key) => Object.hasOwn(data, key))
  )
    fail(400, '导购请求字段不正确')
}

const draftKeys = [
  'storeId',
  'number',
  'name',
  'nickname',
  'phone',
  'sex',
  'birthday',
  'level',
  'role',
  'introduction',
]

function details(db: Ledger, actor: Profile, data: GuideDraft, original?: GuideRow): GuideDraft {
  validatePreview(data.avatar)
  const { storeId, sex, birthday, level, role } = data
  if (!canSee(actor, storeId)) fail(403, '分店只能维护本店导购')
  if (original && original.storeId !== storeId) fail(400, '不能修改导购所属门店')
  checkStore(storeId)
  const name = field(data.name, '姓名', 20)
  const nickname = field(data.nickname, '昵称', 20, false)
  const introduction = field(data.introduction, '导购简介', 120, false)
  const number = field(data.number, '工号', 20)
  if (!/^[a-zA-Z0-9_-]+$/.test(number)) fail(400, '工号仅支持英文字母、数字、横线和下划线')
  const phone = field(data.phone, '手机号', 11)
  if (!/^1[3-9]\d{9}$/.test(phone)) fail(400, '请填写 11 位手机号码')
  if (
    !['普通', '中级', '高级'].includes(level) ||
    !['普通导购', '大堂经理'].includes(role) ||
    !['男', '女', '未填写'].includes(sex)
  )
    fail(400, '请检查导购等级、类型及性别')
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
  if (
    typeof birthday !== 'string' ||
    (birthday &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(birthday) ||
        !Number.isFinite(Date.parse(birthday)) ||
        new Date(birthday).toISOString().slice(0, 10) !== birthday ||
        birthday > today))
  )
    fail(400, '生日须为有效日期且不能晚于今天')
  // 停用后仍保留原工号和手机号，防止复用后历史订单归属混淆。
  if (
    state(db).records.some(
      (g) => g.id !== original?.id && (g.number === number.toUpperCase() || g.phone === phone),
    )
  )
    fail(409, '该导购工号或手机号已存在')
  return {
    storeId,
    name,
    nickname,
    ...(data.avatar !== undefined && { avatar: data.avatar }),
    number: number.toUpperCase(),
    phone,
    sex,
    birthday,
    level,
    role,
    introduction,
  }
}

function present(db: Ledger, actor: Profile, row: GuideRow): Guide {
  const writable = actor.permissions.includes('guide:write')
  const fullName = actor.scope === 'admin' && writable
  const customerName = (name: string) => (fullName ? name : Array.from(name)[0] + '**')
  const customers = state(db)
    .bindings.filter((b) => b.guideId === row.id && b.storeId === row.storeId)
    .map(({ customerId, selectedAt }) => {
      const member = memberById(db, customerId)
      return {
        customerId,
        selectedAt,
        name: fullName ? member.name : maskMember(member).name,
      }
    })
    .sort((a, b) => b.selectedAt.localeCompare(a.selectedAt))

  const orders = db.orders
    .filter((o) => o.storeId === row.storeId && orderGuideId(o) === row.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const completed = orders.filter((o) => o.status === 'completed')
  const sum = (key: 'paidAmount' | 'commission') =>
    completed.reduce((total, o) => total + Math.round((o[key] ?? 0) * 100), 0) / 100
  return {
    ...row,
    ...(!writable && { phone: row.phone.slice(0, 3) + '****' + row.phone.slice(-4), birthday: '' }),
    storeName: storeName(row.storeId),
    customers,
    completedCount: completed.length,
    sales: sum('paidAmount'),
    commission: sum('commission'),
    recentOrders: orders
      .slice(0, 3)
      .map(({ number, createdAt, customer, status, paidAmount, commission }) => ({
        number,
        createdAt,
        customer: customerName(customer),
        status,
        paidAmount,
        commission: commission ?? 0,
      })),
  }
}

export function guides(db: Ledger, actor: Profile): Guide[] {
  requirePermission(actor, 'guide:read')
  return state(db)
    .records.filter((g) => canSee(actor, g.storeId))
    .map((g) => present(db, actor, g))
}

export function createGuide(db: Ledger, actor: Profile, data: GuideDraft) {
  requirePermission(actor, 'guide:write')
  exact(data, data?.avatar !== undefined ? [...draftKeys, 'avatar'] : draftKeys)
  const row: GuideRow = {
    ...details(db, actor, data),
    id: crypto.randomUUID(),
    active: true,
    version: 1,
    createdAt: new Date().toISOString(),
  }
  state(db).records.push(row)
  return present(db, actor, row)
}

export function updateGuide(db: Ledger, actor: Profile, id: string, data: GuideEdit) {
  exact(data, [...draftKeys, 'version', ...(data?.avatar !== undefined ? ['avatar'] : [])])
  const row = forUpdate(db, actor, id, data.version)
  Object.assign(row, details(db, actor, data, row), { version: row.version + 1 })
  return present(db, actor, row)
}

export function setGuideActive(db: Ledger, actor: Profile, id: string, data: GuideStatus) {
  exact(data, ['active', 'version'])
  const row = forUpdate(db, actor, id, data.version)
  if (typeof data.active !== 'boolean') fail(400, '导购状态无效')
  if (row.active === data.active) fail(409, '导购状态未变化')
  if (!data.active) {
    const table = state(db)
    const at = new Date().toISOString()
    table.bindings = table.bindings.filter((b) => {
      if (b.storeId !== row.storeId || b.guideId !== id) return true
      table.changes.push({
        customerId: b.customerId,
        storeId: b.storeId,
        at,
        guideId: '',
        previousGuideId: id,
        source: 'disabled',
      })
      return false
    })
  }
  row.active = data.active
  row.version++
  return present(db, actor, row)
}

function preference(db: Ledger, customerId: string, storeId: string) {
  const table = state(db)
  const mine = (b: { customerId: string; storeId: string }) =>
    b.customerId === customerId && b.storeId === storeId
  const binding = table.bindings.find(mine)
  return { binding, hasPreference: !!binding || table.changes.some(mine) }
}

/** 商城按白名单展示本店在职导购，不下发手机号、生日、工号、业绩及其他顾客信息。 */
export function mallGuides(db: Ledger, customerId: string, storeId: string): MallGuide[] {
  if (storeId === 'online') return []
  checkStore(storeId)
  const { binding, hasPreference } = preference(db, customerId, storeId)
  return state(db)
    .records.filter((row) => row.storeId === storeId && row.active)
    .map(({ id, name, nickname, level, role, introduction, version, avatar }) => ({
      ...(avatar && { avatar }),
      id,
      name,
      nickname,
      level,
      role,
      introduction,
      storeId,
      version,
      hasPreference,
      selected: binding?.guideId === id,
      ...(binding?.guideId === id && { selectedAt: binding.selectedAt }),
    }))
}

/** 同一顾客可以在不同门店分别绑定导购。选、换、解绑只改当前店，记录旧归属。 */
export function selectGuide(db: Ledger, customerId: string, storeId: string, data: GuideSelection) {
  if (storeId === 'online') fail(400, '线上云总店没有导购')
  checkStore(storeId)
  requireActiveMember(db, customerId)
  exact(data, ['guideId', 'previousGuideId'])
  const { guideId, previousGuideId } = data
  for (const id of [guideId, previousGuideId]) {
    if (typeof id !== 'string' || id.trim() !== id || id.length > 80) fail(400, '导购编号无效')
  }
  const table = state(db)
  const { binding, hasPreference } = preference(db, customerId, storeId)
  if ((binding?.guideId ?? '') !== previousGuideId) fail(409, '专属导购已更换，请刷新重试')
  if (hasPreference && previousGuideId === guideId) fail(409, '请勿重复选择同一导购')
  if (guideId && !table.records.some((g) => g.storeId === storeId && g.id === guideId && g.active))
    fail(400, '请选择本店在职导购')
  const at = new Date().toISOString()
  if (binding) table.bindings.splice(table.bindings.indexOf(binding), 1)
  if (guideId) table.bindings.push({ customerId, storeId, guideId, selectedAt: at })
  table.changes.push({ customerId, storeId, guideId, previousGuideId, at, source: 'customer' })
  return mallGuides(db, customerId, storeId)
}
