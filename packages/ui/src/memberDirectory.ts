import type {
  BranchMember,
  Member,
  MemberDraft,
  MemberLevel,
  MemberProgram,
  MerchantApi,
  Profile,
} from '@weact/api'
import { officeRequest } from './liveOffice'
import { isoTime, officeStores, pageSize, type Page } from './directoryOffice'

type MemberInfo = Omit<Member, 'points' | 'level' | 'manualLevel' | 'source' | 'version'> & {
  account?: string
  manualLevel: number | null
  level: number
  version?: number
  points?: number
  source?: BranchMember['source']
}
export type MemberRow = MemberInfo | BranchMember
export type MemberForm = Omit<MemberDraft, 'manualLevel'> & { manualLevel: number | null }
export type MemberTierRow = {
  id: string
  level: number
  name: string
  benefit: string
  minConsumption: number
}
export type Program = MemberProgram | { tiers: MemberTierRow[]; mode: 'consumption' }
export type MemberSearch = {
  term: string
  field: string
  store: string
  source: string
  level?: number
  gender: string
  joined: string[] | null
  birthday: string[] | null
}
export type Purchase = {
  orderId: string
  number: string
  branchId: string
  orderedAt: string
  paid: number
  refunded: number
  stage: number
  afterSale: number
}
type Customer = {
  customer_id: string
  customer_name?: string
  nick_name?: string
  account?: string
  member_level: number
  level_name?: string
  original_membercard?: string
  contact_number?: string
  email?: string
  customer_address?: string
  birthday?: string | number
  sex?: string
  subbranch_name?: string
  subordinate_shop?: string
  login_suspended: boolean
  register_time?: number
}
type Level = {
  member_level_id: string
  level_name: string
  level: number
  description?: string
  min_consumption: number
}
const customers = '/Admin/CustomerRequest/'
const membership = '/Admin/MemberInfoRequest/'

function normalize(row: Customer, channel?: string): MemberInfo {
  const shop = row.subordinate_shop || '-1'
  const direct = shop === '-1'
  const card = row.original_membercard || ''
  const date = row.birthday ? new Date(row.birthday) : undefined
  // 有微信身份的会员也可以有实体卡。不能按“无卡”推断入会渠道。
  return {
    id: row.customer_id,
    name: row.customer_name || '',
    nickname: row.nick_name || '',
    account: row.account || '',
    cardNumber: card,
    source: channel === 'online' ? 'online' : card && card !== '-1' ? 'offline' : undefined,
    createdAt: isoTime(row.register_time),
    phone: row.contact_number || '',
    address: row.customer_address || '',
    email: row.email || '',
    birthday:
      date && Number.isFinite(date.getTime())
        ? date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' })
        : '',
    gender: row.sex === '男' || row.sex === '女' ? row.sex : '保密',
    enabled: !row.login_suspended,
    level: row.member_level ?? 0,
    manualLevel: row.member_level ?? 0,
    levelName: row.level_name || (row.member_level ? row.member_level + ' 级' : '普通会员'),
    storeId: direct ? 'cloud' : shop,
    storeName: row.subbranch_name || (direct ? '直属总店' : shop),
  }
}
export const memberSearchFields: Record<string, string> = {
  customer_name: '姓名',
  nick_name: '昵称',
  contact_number: '手机号',
  original_membercard: '会员卡号',
  customer_id: '会员编号',
  email: '邮箱',
  customer_address: '地址',
}

async function queryMembers(page: number, q: MemberSearch) {
  const params = new URLSearchParams({ page: String(page), rows: String(pageSize) })
  if (Object.hasOwn(memberSearchFields, q.field) && q.term.trim()) params.set(q.field, q.term.trim())
  if (q.store) params.set('subordinate_shop', q.store === 'cloud' ? '-1' : q.store)
  if (q.source) params.set('channel', q.source)
  if (q.level != null) params.set('member_level', String(q.level))
  if (q.gender) params.set('sex', q.gender === '男' ? '1' : '2')
  if (q.joined?.length) {
    params.set('register_timeStart', q.joined[0])
    params.set('register_timeEnd', q.joined[1])
  }
  if (q.birthday?.length) {
    params.set('birthdayStart', q.birthday[0])
    params.set('birthdayEnd', q.birthday[1])
  }
  const data = await officeRequest<Page<Customer>>(customers + 'read?' + params)
  return { rows: data.rows.map((r) => normalize(r, q.source)), total: data.total }
}
async function readProgram(): Promise<Program> {
  const tiers: MemberTierRow[] = []
  for (let i = 1; ; i++) {
    const data = await officeRequest<Page<Level>>(membership + 'allMemberLevel?rows=100&page=' + i)
    tiers.push(
      ...data.rows.map((t) => ({
        id: t.member_level_id,
        level: t.level,
        name: t.level_name,
        benefit: t.description || '',
        minConsumption: t.min_consumption,
      })),
    )
    if (!data.rows.length || tiers.length >= data.total) break
  }
  return { tiers, mode: 'consumption' }
}
async function saveMember(
  data: MemberForm,
  login: { account: string; password: string },
  existing?: MemberInfo,
) {
  const body = new URLSearchParams({
    cnam: data.name,
    nick: data.nickname,
    cpho: data.phone,
    clev: String(data.manualLevel ?? 0),
    shop: data.storeId === 'cloud' ? '-1' : data.storeId,
    card: data.cardNumber,
    cadd: data.address,
    cbir: data.birthday,
    csex: data.gender === '男' ? '1' : data.gender === '女' ? '2' : '0',
    mail: data.email,
  })
  if (existing) body.set('cnum', existing.id)
  else {
    if (
      !/^[A-Za-z0-9_@.+-]{1,50}$/.test(login.account) ||
      login.password.length < 8 ||
      new TextEncoder().encode(login.password).length > 72
    )
      throw Error('请核对登录账号并设置至少 8 个字符、最多 72 字节的独立口令')
    body.set('cacc', login.account)
    body.set('cpas', login.password)
  }
  const reply = await officeRequest<{ status: number }>(
    customers + (existing ? 'editCustomerConfirm' : 'addCustomerConfirm'),
    body,
  )
  if (reply.status !== 1) throw Error('会员未保存，请刷新核对')
}

const accountActions = {
  async remove(id: string) {
    const r = await officeRequest<{ success: boolean }>(
      customers + 'del',
      new URLSearchParams({ customer_id: id }),
    )
    if (!r.success) throw Error('档案不存在或已经删除')
  },
  async saveTier(t: MemberTierRow) {
    if (
      !t.name.trim() ||
      !Number.isInteger(t.level) ||
      t.level < 0 ||
      !Number.isInteger(t.minConsumption) ||
      t.minConsumption < 0
    )
      throw Error('请核对等级名称、级别与消费门槛')
    const body = new URLSearchParams({
      lv: String(t.level),
      ln: t.name.trim(),
      bd: t.benefit,
      mc: String(t.minConsumption),
      ef: t.id ? '1' : '0',
      mp: t.id,
    })
    const r = await officeRequest<{ status: number }>(membership + 'setLevelConfirm', body)
    if (r.status !== 1) throw Error('等级未保存')
  },
  async removeTier(id: string) {
    const r = await officeRequest<{ status: number }>(
      membership + 'delLevelConfirm',
      new URLSearchParams({ mp: id }),
    )
    if (r.status !== 1) throw Error('等级未删除')
  },
  purchases(id: string, page: number) {
    return officeRequest<Purchase[]>(
      customers + 'purchases?' + new URLSearchParams({ customerId: id, page: String(page) }),
    )
  },
  async activity(page: number) {
    const rows = await officeRequest<{ customer_id: string; nick_name?: string; last_active: number }[]>(
      customers + 'activeRead?page=' + page + '&rows=20',
    )
    return rows.map((r) => ({ id: r.customer_id, name: r.nick_name || '—', at: isoTime(r.last_active) }))
  },
}

// 两套数据源共用会员列表、详情、编辑和等级抽屉。仅将实际具备的账户操作提供给页面。
export function memberDirectory(
  api: MerchantApi,
  profile: Profile,
  remote = __WEACT_BACKEND__ === 'api',
) {
  const granted = (key: string) => profile.permissions.includes(key)
  const admin = profile.scope === 'admin'
  const accounts = remote && admin && granted('members') ? accountActions : undefined
  return {
    accounts,
    read: remote ? !!accounts : granted('member:read'),
    write: remote ? !!accounts : admin && granted('member:write'),
    configure: remote ? !!accounts : admin && granted('member:program'),
    points: !remote && admin && granted('member:points'),
    stores: remote ? officeStores : () => api.stores(),
    program: remote ? readProgram : () => api.memberProgram(),
    async list(page: number, filters: MemberSearch): Promise<Page<MemberRow>> {
      if (remote) return queryMembers(page, filters)
      const rows = (await api.members()).filter((m) => admin || m.storeId === profile.storeId)
      return { rows, total: rows.length }
    },
    async get(id: string): Promise<MemberInfo> {
      if (!remote) return api.member(id)
      const data = await officeRequest<Page<Customer>>(
        customers + 'read?' + new URLSearchParams({ customer_id: id, page: '1', rows: '100' }),
      )
      const row = data.rows.find((r) => r.customer_id === id)
      if (!row) throw Error('会员信息已变更，请刷新后重试')
      return normalize(row)
    },
    async toggle(row: MemberRow) {
      if (remote) {
        const r = await officeRequest<{ data: number }>(
          customers + 'changeLogin',
          new URLSearchParams({ customerId: row.id, suspended: String(row.enabled) }),
        )
        if (r.data !== 1) throw Error('请重新读取会员状态')
      } else {
        if (!('version' in row) || row.version == null) throw Error('会员信息已变更，请刷新后重试')
        await api.setMemberStatus(row.id, { version: row.version, enabled: !row.enabled })
      }
    },
    async save(data: MemberForm, login: { account: string; password: string }, existing?: MemberInfo) {
      if (remote) return saveMember(data, login, existing)
      const level = data.manualLevel
      if (level !== null && level !== 1 && level !== 2 && level !== 3) throw Error('请重新选择会员等级')
      const member = { ...data, manualLevel: level as MemberLevel | null }
      if (existing) {
        if (existing.version == null) throw Error('会员信息已变更，请刷新后重试')
        await api.updateMember(existing.id, { ...member, version: existing.version })
      } else await api.createMember(member)
    },
  }
}
export type MemberDirectory = ReturnType<typeof memberDirectory>
export type MemberRecord = Awaited<ReturnType<MemberDirectory['get']>>
