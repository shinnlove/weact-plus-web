import type { MemberCenter, MemberLevel, PointsEntry, ProfileUpdate } from '@weact/api'
import type { ShopContext } from './context'

type Summary = {
  customer: {
    customer_id: string
    customer_name: string
    nick_name: string
    member_level: MemberLevel
    total_score: number | null
  }
  memberinfo?: {
    member_right?: string
    show_right?: number
    member_coupon?: string
    show_coupon?: number
  }[]
  levels: { level: MemberLevel; level_name: string; description: string }[]
}
type Scores = {
  sumScore: number
  scorelist: {
    score_id: string
    change_time: number | null
    change_amount: number | null
    change_reason: string | null
  }[]
}
type HistoryEntry = Omit<PointsEntry, 'balance' | 'delta'> & { delta: number | null; balance?: number }
export type PointHistory = { sumScore: number; entries: HistoryEntry[]; more: boolean }

// Home 的 sumScore 是全量流水净变动。期初积分不一定有流水，当前可用余额只读取会员摘要。
export async function pointHistory(
  request: ShopContext['request'],
  previous?: PointHistory,
): Promise<PointHistory> {
  const entries = previous?.entries || []
  const { scorelist, sumScore } = await request<Scores>(
    '/Home/MemberHandle/customerScoreRecord?offset=' + entries.length,
  )
  const ids = new Set(entries.map((entry) => entry.id))
  if (previous && previous.sumScore !== sumScore) throw Error('积分已变动，请刷新积分后查看')
  const page = scorelist.map((s): HistoryEntry => {
    if (ids.has(s.score_id)) throw Error('积分明细已变化，请刷新积分后查看')
    ids.add(s.score_id)
    const reason = s.change_reason || ''
    const order = /^(积分商城兑换|取消积分兑换) ([A-Za-z0-9_-]{1,32})$/.exec(reason)
    return {
      id: s.score_id,
      at: s.change_time && s.change_time > 0 ? new Date(s.change_time * 1000).toISOString() : '',
      delta: s.change_amount,
      reason: order ? order[1] : reason,
      type: order ? (order[1] === '积分商城兑换' ? 'redeem' : 'return') : 'adjust',
      orderNumber: order?.[2],
    }
  })
  return { sumScore, entries: [...entries, ...page], more: page.length === 10 }
}
export async function memberCenter({ request }: Pick<ShopContext, 'request'>): Promise<MemberCenter> {
  const { customer: c, levels, memberinfo } = await request<Summary>('/Home/MemberHandle/summary')
  const card = memberinfo?.[0]
  const benefits = [
    card?.show_right === 1 && card.member_right,
    card?.show_coupon === 1 && card.member_coupon,
  ]
    .filter(Boolean)
    .join('\n')
  const tiers = ([1, 2, 3] as const).map((level) => {
    const entry = levels.find((l) => l.level === level)
    return {
      level,
      name: entry?.level_name || level + ' 级会员',
      benefit: entry?.description || '',
      minPoints: 0,
    }
  })
  return {
    member: {
      id: c.customer_id,
      version: 0,
      enabled: true,
      createdAt: '',
      source: 'online',
      storeName: '总部积分商城',
      storeId: 'online',
      level: c.member_level,
      levelName:
        levels.find((t) => t.level === c.member_level)?.level_name ||
        (c.member_level ? c.member_level + ' 级会员' : '普通会员'),
      points: c.total_score ?? 0,
      cardNumber: '',
      manualLevel: null,
      name: c.customer_name || '',
      nickname: c.nick_name || '',
      phone: '',
      gender: '保密',
      email: '',
      address: '',
      birthday: '',
    },
    program: { version: 0, cardName: '会员积分', theme: 'ink', benefits, tiers },
    entries: [],
    exchangeOffers: [],
  }
}

type CustomerProfile = {
  customer_id: string
  original_membercard?: string
  customer_name?: string
  nick_name?: string
  contact_number?: string
  sex?: string
  birthday?: string
  email?: string
  customer_address?: string
}

// 只有进入资料表单时才读取联系方式。会员卡与积分列表继续只读取摘要。
export async function readProfile(context: Pick<ShopContext, 'request'>) {
  const [center, details] = await Promise.all([
    memberCenter(context),
    context.request<CustomerProfile>('/Home/MemberHandle/customerInfo'),
  ])
  if (!details.customer_id || details.customer_id !== center.member.id)
    throw Error('登录账号已变更，请刷新资料')
  const m = center.member
  m.cardNumber = details.original_membercard || ''
  m.name = details.customer_name || ''
  m.nickname = details.nick_name || ''
  m.phone = details.contact_number || ''
  m.email = details.email || ''
  m.address = details.customer_address || ''
  m.birthday = details.birthday || ''
  m.gender = details.sex === '男' || details.sex === '女' ? details.sex : '保密'
  return center
}

// 实体卡独立提交，卡号不随姓名等资料一同更新。绑定接口的状态码与保存资料相反。
export async function bindMemberCard(
  context: Pick<ShopContext, 'request'>,
  customerId: string,
  input: string,
) {
  const memberCard = input.trim()
  if (!/^[A-Za-z0-9-]{1,32}$/.test(memberCard)) throw Error('卡号限 1 至 32 位字母、数字或连字符')
  const { status } = await context.request<{ status: number }>(
    '/Home/MemberHandle/bindMemberCard',
    new URLSearchParams({ memberCard }),
  )
  if (status !== 2 && status !== 1) throw Error('绑卡结果未知，请刷新核对')
  const profile = await context.request<CustomerProfile>('/Home/MemberHandle/customerInfo')
  if (!customerId || profile.customer_id !== customerId) throw Error('登录账号已变更，请刷新资料')
  if (profile.original_membercard !== memberCard) throw Error('未确认实体卡号，请刷新核对')
  return memberCard
}

export async function updateProfile(context: Pick<ShopContext, 'request'>, data: ProfileUpdate) {
  // 仅提交本人可编辑的六项。邮箱由企业维护，账号及租户由服务端会话决定。
  const body = new URLSearchParams({
    customer_name: data.name.trim(),
    nick_name: data.nickname.trim(),
    contact_number: data.phone.trim(),
    sex: data.gender === '保密' ? '' : data.gender,
    birthday: data.birthday,
    customer_address: data.address.trim(),
  })
  const result = await context.request<{ status: number }>('/Home/MemberHandle/customerInfoModify', body)
  if (result.status !== 1 && result.status !== 2) throw Error('个人资料未保存，请刷新后核对')
  return readProfile(context)
}
