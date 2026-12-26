import type { MemberCenter, MemberLevel } from '@weact/api'
import type { ShopContext } from './context'

type Summary = {
  customer: {
    customer_id: string
    customer_name: string
    nick_name: string
    member_level: MemberLevel
    total_score: number
  }
  levels: { level: MemberLevel; level_name: string; description: string }[]
}
type Scores = {
  scorelist: { score_id: string; change_time: number; change_amount: number; change_reason: string }[]
}
export async function memberCenter({ request }: ShopContext): Promise<MemberCenter> {
  const [{ customer: c, levels }, history] = await Promise.all([
    request<Summary>('/Home/MemberHandle/summary'),
    request<Scores>('/Home/MemberHandle/customerScoreRecord?offset=0'),
  ])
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
      levelName: tiers.find((t) => t.level === c.member_level)?.name || '普通会员',
      points: c.total_score,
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
    program: { version: 0, cardName: '会员积分', theme: 'ink', benefits: '', tiers },
    entries: history.scorelist.map((s) => ({
      id: s.score_id,
      at: new Date(s.change_time * 1000).toISOString(),
      delta: s.change_amount,
      reason: s.change_reason || '',
      type: 'adjust',
      balance: 0,
    })),
    exchangeOffers: [],
  }
}
