import type { Product } from '@weact/api'

// 活动维护、插件题库、顾客心愿和栏目彼此独立。以下数据仅供云总店演示，不影响 WeMall 成交金额。
export const reductions = ['直接打折', '直接减价', '微电商活动'] as const
export type Rule = { min: string; off: string }
export type Activity = {
  id: string
  name: string
  kind: 0 | 1 | 2
  unit: 'PERCENT' | 'FOLD'
  amount: string
  rules: Rule[]
  start: string
  end: string
  created: string
  description: string
  image: string
  products: string[]
  removed: boolean
}
export const games = ['幸运大转盘', '趣味刮刮卡', '谁能一站到底'] as const
export const levels = ['一等奖', '二等奖', '三等奖', '四等奖', '五等奖', '六等奖']
export type GameKind = (typeof games)[number]
export type Prize = { name: string; count: number }
export type Game = {
  id: string
  name: string
  kind: GameKind
  key: string
  created: string
  start: string
  end: string
  ended: boolean
  description: string
  brief: string
  tip: string
  repeat: string
  endTitle: string
  endMessage: string
  startImage: string
  endImage: string
  prizes: Prize[]
  participants: number
  attempts: number
  hide: boolean
  daily: boolean
  follow: boolean
  questions: string[]
}
export type Question = {
  id: string
  group: string
  title: string
  options: string[]
  answer: number
  reason: string
}
export type Win = {
  gameId: string
  sn: string
  customer: string
  memberId: string
  phone: string
  level: string
  name: string
  at: string
  sent: boolean
  received: boolean
  deleted: boolean
}
export type Wish = {
  id: string
  name: string
  account: string
  nick: string
  text: string
  at: string
  removed: boolean
}
export type Benefit = {
  id: string
  memberId: string
  name: string
  nick: string
  gender: string
  level: string
  couponId: string
  at: string
  used: boolean
}
export type Promotions = {
  events: Activity[]
  games: Game[]
  questions: Question[]
  wins: Win[]
  wishes: Wish[]
  featured: { fresh: string[]; special: string[] }
  welfare: Benefit[]
}
export function stamp(days = 0) {
  // 与微动模拟门店对齐东八区时间。用于演示数据和表单初值。
  return new Date(Date.now() + 86400000 * days + 28800000).toISOString().slice(0, 16)
}
export const textDate = (date: string) => date.replace('T', ' ')
export const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value))
export function emptyEvent(): Activity {
  return {
    id: '',
    name: '',
    kind: 0,
    unit: 'PERCENT',
    amount: '',
    rules: [{ min: '', off: '' }],
    start: stamp(),
    end: stamp(7),
    created: '',
    description: '',
    image: '',
    products: [],
    removed: false,
  }
}
export function emptyGame(kind: GameKind): Game {
  return {
    id: '',
    kind,
    key: '',
    name: '',
    created: '',
    start: stamp(),
    end: stamp(7),
    ended: false,
    brief: '',
    description: '',
    tip: '',
    repeat: '',
    endTitle: '',
    endMessage: '',
    startImage: '',
    endImage: '',
    prizes: levels.map(() => ({ name: '', count: 0 })),
    participants: 0,
    attempts: 1,
    hide: false,
    daily: false,
    follow: false,
    questions: [],
  }
}
export function seedPromos(): Promotions {
  const questions: Question[] = [
    {
      id: 'Q1',
      group: '织物养护',
      title: '羊毛衫洗好后宜如何晾干？',
      options: ['平铺阴干', '拧干后暴晒'],
      answer: 0,
      reason: '平铺可以减少衣物受重力影响产生的拉伸。',
    },
    {
      id: 'Q2',
      group: '面料知识',
      title: '下列哪种是天然纤维？',
      options: ['锦纶', '棉', '涤纶'],
      answer: 1,
      reason: '棉取自棉花种子上的纤维。',
    },
    {
      id: 'Q3',
      group: '面料知识',
      title: '羊绒取自哪一种动物？',
      options: ['兔', '鸭', '绵羊', '山羊'],
      answer: 3,
      reason: '羊绒来自山羊贴身生长的细绒。',
    },
  ]
  const examples: Game[] = games.map((kind, i) => {
    const quiz = i === 2
    const game = emptyGame(kind)
    game.prizes[0] = { name: '棉麻手提袋', count: 8 }
    game.prizes[1] = { name: '格纹方巾', count: 30 }
    return {
      ...game,
      id: 'EX' + i,
      key: ['秋色', '方巾', '面料'][i],
      name: ['秋日礼遇', '周末来刮奖', '面料知识挑战'][i],
      created: stamp(-25),
      start: stamp(-24),
      end: stamp(-1),
      brief: quiz ? '答题了解常见面料与洗护' : '为老顾客准备的秋日好礼',
      description: quiz ? '根据题目选择一个正确选项。' : '中奖后请保留奖品 SN 码，到店领取。',
      repeat: '今天的抽奖次数已用完。',
      endTitle: '本次活动已结束',
      tip: '请出示中奖记录。',
      participants: quiz ? 0 : 100,
      questions: quiz ? ['Q1', 'Q2'] : [],
    }
  })
  return {
    events: [
      {
        ...emptyEvent(),
        id: 'MOCK-WINTER',
        name: '冬日针织精选',
        kind: 2,
        start: stamp(-3),
        created: stamp(-6),
        description: '指定针织单品参加活动，按满减档位展示优惠。',
        products: ['SC-26132', 'SC-26134'],
        rules: [
          { min: '400', off: '30' },
          { min: '800', off: '80' },
        ],
      },
      {
        ...emptyEvent(),
        id: 'MOCK-JACKET',
        name: '夹克专场',
        start: stamp(1),
        created: stamp(-7),
        description: '工装夹克限时折扣。',
        products: ['SC-26094'],
        unit: 'FOLD',
        amount: '8.5',
      },
    ],
    games: examples,
    questions,
    wins: examples.slice(0, 2).flatMap((g, i) =>
      ['陈小芊', '李米'].map((customer, j) => ({
        gameId: g.id,
        sn: 'MOCK' + i + '0' + (j + 1),
        customer,
        memberId: 'M00' + (j + 1),
        phone: j ? '138****1001' : '139****2002',
        level: levels[j],
        name: g.prizes[j].name,
        at: stamp(-4 - j),
        sent: j === 1,
        received: j === 1,
        deleted: false,
      })),
    ),
    wishes: [
      {
        id: 'w1',
        name: '陈小芊',
        account: 'example101',
        nick: '浅草',
        text: '希望烟灰色长大衣能补一个小码。',
        at: stamp(-1),
        removed: false,
      },
      {
        id: 'w2',
        name: '李米',
        account: 'example102',
        nick: '桔子',
        text: '金华店能不能试穿新款针织衫？',
        at: stamp(-3),
        removed: false,
      },
    ],
    featured: { fresh: ['SC-26103'], special: ['SC-26086'] },
    welfare: [],
  }
}
export const stock = (p: Product) => p.skus.reduce((total, s) => total + s.stock, 0)
export const money = (value: number) => '¥' + value.toFixed(2)
export function ruleText(a: Activity) {
  if (a.kind === 0) return a.unit === 'FOLD' ? a.amount + ' 折' : '按原价 ' + a.amount + '%'
  if (a.kind === 1) return '直接减 ' + a.amount + ' 元'
  return a.rules.map((r) => '满 ' + r.min + ' 减 ' + r.off + ' 元').join('  ·  ')
}
function nonnegative(s: string) {
  return /^\d{1,7}(\.\d{1,2})?$/.test(s) && Number.isFinite(+s)
}
export function validateEvent(row: Activity) {
  if (!row.name.trim() || row.name.length > 200) throw Error('请填写活动名称')
  if (!row.start || !row.end || row.start >= row.end) throw Error('结束时间必须晚于开始时间')
  if (!row.description.trim() && !row.image) throw Error('请填写活动描述')
  if (new TextEncoder().encode(row.description).length > 65535) throw Error('活动说明太长，请缩短')
  if (row.kind === 2) {
    if (
      row.rules.length > 100 ||
      new Set(row.rules.map((r) => +r.min)).size !== row.rules.length ||
      row.rules.some((r) => +r.min < +r.off || +r.off <= 0)
    )
      throw Error('最多 100 档，门槛须唯一且不低于减免额，减免额须为正数')
    if (!row.rules.length || row.rules.some((r) => !nonnegative(r.min) || !nonnegative(r.off)))
      throw Error('请补全每档最低金额和抵现金额，保留至多两位小数')
  } else if (row.kind === 0 && +row.amount > (row.unit === 'FOLD' ? 10 : 100))
    throw Error('折数为 0–10，百分比为 0–100')
  else if (!nonnegative(row.amount)) throw Error('请输入非负数值，至多两位小数')
}
export function publishEvent(draft: Promotions, row: Activity, goods: Product[]) {
  validateEvent(row)
  if (row.products.length > 100) throw Error('单批最多 100 件商品')
  if (!row.products.length && !row.id) throw Error('请选择活动商品')
  const occupied = new Set(
    draft.events.filter((item) => !item.removed && item.id !== row.id).flatMap((item) => item.products),
  )
  const available = new Set(goods.filter((p) => !p.recycledAt).map((p) => p.id))
  if (row.products.some((id) => occupied.has(id) || !available.has(id)))
    throw Error('有商品被移除或已参加其他活动，请刷新并重新选品。')
  const next = copy(row)
  if (next.kind === 2) next.rules.sort((a, b) => +a.min - +b.min)
  if (row.id) {
    const index = draft.events.findIndex((item) => !item.removed && item.id === row.id)
    if (index < 0) throw Error('活动不存在或已删除')
    draft.events[index] = next
  } else
    draft.events.unshift({
      ...next,
      id: crypto.randomUUID().replaceAll('-', ''),
      created: stamp(),
      products: [...new Set(row.products)],
    })
}
export function phase(g: Game, now = stamp()) {
  return g.ended ? '已终止' : g.end < now ? '已结束' : g.start > now ? '未开始' : '进行中'
}
export function editable(g: Game) {
  return !g.ended && g.end >= stamp()
}
export function validateGame(g: Game) {
  if (!g.key.trim() || !g.name.trim()) throw Error('请填写活动关键词和名称')
  if (!g.start || !g.end || g.end <= g.start) throw Error('结束时间必须晚于开始时间')
  if (g.kind === games[2]) {
    if (!g.startImage || !g.brief.trim() || !g.description.trim())
      throw Error('请添加活动背景图并填写活动简介和详情')
    return
  }
  if (g.kind === games[0]) {
    if (g.name.length > 50 || g.key.length > 50) throw Error('活动名称与关键词各不超过 50 字')
    if (g.brief.length > 127 || g.description.length > 255)
      throw Error('活动简介最多 127 字，详情最多 255 字')
    if ([g.endTitle, g.endMessage, g.repeat].some((t) => t.length > 200))
      throw Error('结束标题、说明、重复抽奖回复各最多 200 字')
    if (g.prizes.some((p) => p.name.length > 127 || p.count > 1000000))
      throw Error('奖品名最多 127 字，奖品数量最多 100 万')
    if (g.participants > 10000000) throw Error('预计活动人数上限为 1000 万')
  }
  if (!g.tip.trim() || g.tip.length > 100 || !g.repeat.trim() || !g.endTitle.trim())
    throw Error('请填写兑奖信息（不超过 100 字）、重复抽奖回复和活动结束标题')
  if (!g.prizes[0]?.name.trim()) throw Error('请设置一等奖奖品')
  g.prizes.forEach((p, i) => {
    if (!p.name.trim() && !p.count) return
    if (!p.name.trim() || !Number.isSafeInteger(p.count) || p.count < 1)
      throw Error('请填写' + levels[i] + '名称和有效数量')
  })
  if (!Number.isSafeInteger(g.participants) || g.participants < 1) throw Error('请输入预计活动人数')
  if (g.prizes.reduce((sum, p) => sum + (p.count || 0), 0) > g.participants)
    throw Error('奖品总数不能超过参与人数')
  if (!Number.isInteger(g.attempts) || g.attempts < 1 || g.attempts > 5)
    throw Error('每人抽奖次数应为 1 至 5 次')
}
export function storeGame(draft: Promotions, value: Game) {
  const game = copy(value)
  validateGame(game)
  const idx = draft.games.findIndex((x) => x.id === game.id)
  if (game.id && (idx < 0 || !editable(draft.games[idx]) || draft.games[idx].kind !== game.kind))
    throw Error('该活动已结束或已变更，请刷新')
  if (
    draft.games.some(
      (g) =>
        g.id !== game.id &&
        g.kind === game.kind &&
        phase(g) === '进行中' &&
        (!game.id || phase(game) === '进行中'),
    )
  )
    throw Error('同类活动正在进行，请先终止该活动。')
  if (game.kind === games[2]) {
    if (
      (!game.id && !game.questions.length) ||
      game.questions.some((id) => !draft.questions.some((x) => x.id === id))
    )
      throw Error('请至少选取一道有效题目')
    game.questions = [...new Set(game.questions)]
  } else {
    game.questions = []
    game.prizes.forEach((p, i) => {
      const wins = draft.wins.filter((w) => w.gameId === game.id && w.level === levels[i])
      if (wins.length && (p.count < wins.length || p.name !== wins[0].name))
        throw Error('已有中奖记录，请保留奖品和已中奖数量')
    })
  }
  if (idx < 0) draft.games.unshift({ ...game, id: crypto.randomUUID(), created: stamp() })
  else draft.games[idx] = game
}
