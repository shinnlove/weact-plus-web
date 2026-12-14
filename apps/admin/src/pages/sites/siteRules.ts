export const kinds = ['', '信息', '服装', '超链接', '餐饮', '商品']
export type Entry = {
  id: string
  name: string
  english: string
  type: number
  parent: string
  url: string
  position: number
  center: boolean
  hidden: boolean
  description: string
  image: string
  products: string[]
}
export function entry(name = '', type = 1, position = 0, id = '', parent = ''): Entry {
  return {
    id,
    name,
    type,
    parent,
    position,
    english: '',
    url: '',
    center: false,
    hidden: false,
    description: '',
    image: '',
    products: [],
  }
}
export type Slide = { id: string; image: string; url: string; note: string; created: number }
export type Block = { kind: 'p' | 'h' | 'image'; text: string }
export type Article = { title: string; blocks: Block[] }
export type DistNav = {
  id: string
  name: string
  english: string
  image: string
  position: number
  rates: number[]
  visibility: number
  sn: string
  open: boolean
  products: string[]
}
export function newDist(): DistNav {
  return {
    id: '',
    name: '',
    english: '',
    image: '',
    position: 0,
    rates: [0, 0, 0, 0],
    visibility: -2,
    sn: '',
    open: false,
    products: [],
  }
}
// 单选模板按旧页面的七个用途独立保存。选项仅供演示，与实际模板 ID 不互换。
export const themes = [
  ['商城首页', '品牌海报', '精选双栏'],
  ['产品陈列', '双列橱窗', '图文列表'],
  ['微官网首页', '九宫格幻灯片', '纵向导航'],
  ['二级导航', '分类列表', '分类卡片'],
  ['信息详情', '通栏文章', '留白卡片'],
  ['列表效果', '分隔线', '圆角分组'],
  ['按钮样式', '实色', '描边'],
] as const
export const sorted = <T extends { position: number }>(list: T[]) =>
  [...list].sort((a, b) => a.position - b.position)
export const initialSites = () => ({
  template: themes.map(() => 0),
  nav: [
    { ...entry('关于品牌', 1, 1, 'brand'), english: 'ABOUT' },
    { ...entry('品牌故事', 1, 1, 'story', 'brand'), english: 'OUR STORY' },
    entry('到店指南', 1, 2, 'visit', 'brand'),
    {
      ...entry('秋冬系列', 2, 2, 'season'),
      english: 'COLLECTION',
      image: 'SC-26103',
      products: ['SC-26103', 'SC-26115'],
    },
    { ...entry('生活好物', 5, 3, 'things'), english: 'LIFESTYLE' },
    { ...entry('会员服务', 3, 4, 'member'), url: 'https://example.invalid/member', english: 'MEMBERS' },
  ],
  slides: [
    { id: 'fall', image: 'SC-26103', url: '#', note: '秋冬系列', created: 1786809600000 },
    { id: 'jeans', image: 'SC-26086', url: '#', note: '丹宁特辑', created: 1786809500000 },
  ] as Slide[],
  stories: {
    story: {
      title: '从一件大衣开始',
      blocks: [
        { kind: 'image', text: 'SC-26103' },
        { kind: 'p', text: '素川从一块温暖的燕麦色羊毛面料出发，把自然的质感带进日常穿搭。' },
      ],
    },
  } as Record<string, Article>,
  channels: [
    {
      ...newDist(),
      id: 'winter',
      name: '秋冬衣橱',
      english: 'Winter',
      image: 'SC-26103',
      rates: [8, 2, 1, 1],
      visibility: 0,
      position: 1,
      open: true,
      products: ['SC-26103', 'SC-26086'],
    },
    {
      ...newDist(),
      id: 'knit',
      name: '针织精选',
      english: 'Knitwear',
      image: 'SC-26115',
      rates: [6, 1, 0, 0],
      visibility: 1,
      position: 2,
      open: false,
      products: ['SC-26115'],
    },
  ] as DistNav[],
  requests: [
    {
      account: 'D001',
      name: '苏晴',
      nick: '小晴',
      address: '浙江 · 金华',
      phone: '138****0011',
      email: 'qing@example.invalid',
      sex: '女',
      applied: '2026-12-10',
      approved: '',
      cancelled: '',
    },
    {
      account: 'D002',
      name: '林隽',
      nick: '云杉',
      address: '浙江 · 杭州',
      phone: '138****0022',
      email: 'jun@example.invalid',
      sex: '男',
      applied: '2026-11-03',
      approved: '2026-11-04',
      cancelled: '',
    },
    {
      account: 'D003',
      name: '沈夏',
      nick: '初夏',
      address: '浙江 · 宁波',
      phone: '138****0033',
      email: 'xia@example.invalid',
      sex: '女',
      applied: '2026-11-05',
      approved: '2026-11-06',
      cancelled: '',
    },
  ],
  shops: [
    {
      account: 'D002',
      shop: '云杉衣橱',
      picture: 'SC-26103',
      notice: '秋冬精选',
      chain: 'A01',
      level: 1,
      superior: '',
    },
    {
      account: 'D003',
      shop: '夏日来信',
      picture: 'SC-26115',
      notice: '通勤穿搭',
      chain: 'A01',
      level: 2,
      superior: 'D002',
    },
  ],
})
export type Sites = ReturnType<typeof initialSites>
export const hasChildren = (db: Sites, id: string) => db.nav.some((n) => n.parent === id)
export function parents(db: Sites, node: Entry) {
  return sorted(
    db.nav.filter(
      (n) =>
        n.id !== node.id &&
        !n.parent &&
        n.type !== 3 &&
        node.type === n.type &&
        !db.stories[n.id] &&
        !n.products.length,
    ),
  )
}
export const validURL = (text: string) => {
  try {
    return /^https?:\/\//i.test(text) && !/[\s\\]/.test(text) && !!new URL(text).hostname
  } catch {
    return false
  }
}
function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error(reason)
}
export function putNav(db: Sites, row: Entry) {
  const current = db.nav.find((n) => n.id === row.id)
  check(!row.id || current, '导航已删除，请重新查看。')
  check(!current || current.type === row.type, '导航类别不能修改。')
  check(kinds[row.type] && row.name.trim() && row.name.length <= 50, '请选择类别并填写导航名称。')
  check(Number.isInteger(row.position) && row.position >= 0, '同级排序须为非负整数。')
  check(row.type !== 3 || validURL(row.url), '超链接请使用 http:// 或 https:// 开头的地址。')
  if (row.parent) {
    check(!row.id || !hasChildren(db, row.id), '已有下级的导航不能再移动到第二级。')
    check(
      parents(db, row).some((n) => n.id === row.parent),
      '上级导航须可挂接且没有内容。',
    )
  }
  const value = {
    ...row,
    products: current?.products ?? [],
    name: row.name.trim(),
    url: row.type === 3 ? row.url.trim() : '',
    center: !row.parent && row.center,
  }
  if (current) Object.assign(current, value)
  else db.nav.push({ ...value, id: crypto.randomUUID() })
}
export function clearNav(db: Sites, id: string, remove: boolean) {
  const item = db.nav.find((n) => n.id === id)
  check(item, '导航已删除，请重新查看。')
  check(!hasChildren(db, id), '请先处理二级导航。')
  check(!remove || (!db.stories[id] && !item.products.length), '请先移走栏目内的商品或内容。')
  delete db.stories[id]
  item.products = []
  item.url = ''
  if (remove) db.nav = db.nav.filter((n) => n.id !== id)
}
export const visibleNames = ['所有分销商', '一级分销商', '二级分销商', '三级分销商']
export function putDist(db: Sites, row: DistNav) {
  check(
    row.name.trim() && row.name.length <= 100 && row.english.length <= 100 && row.image,
    '请填写中文名并上传或选取导航图标。',
  )
  check(Number.isInteger(row.position) && row.position >= 0, '请填写非负排序值。')
  check(
    row.rates.length === 4 &&
      row.rates.every((n) => Number.isFinite(n) && n >= 0 && Number(n.toFixed(2)) === n),
    '四级分销利率均须为非负数。',
  )
  check(row.rates.reduce((a, b) => a + Math.round(b * 100), 0) <= 7000, '四级分销利率之和不得超过 70%。')
  check([-1, 0, 1, 2, 3].includes(row.visibility), '请选择可见级别。')
  if (row.visibility === -1)
    check(/^[a-zA-Z0-9]{1,8}$/.test(row.sn.trim()), 'SN 码限 1 至 8 位字母数字。')
  const current = db.channels.find((n) => n.id === row.id)
  check(!row.id || current, '导航已删除，请刷新。')
  const value = { ...row, name: row.name.trim(), sn: row.visibility === -1 ? row.sn.trim() : '' }
  if (current) Object.assign(current, value, { products: current.products })
  else db.channels.push({ ...value, id: crypto.randomUUID(), products: [] })
}
export function articleTarget(db: Sites, id: string) {
  check(
    db.nav.some((n) => n.id === id && n.type === 1) && !hasChildren(db, id),
    '只能为没有下级的信息导航发布图文。',
  )
}
export function assignProduct(db: Sites, cid: string, pid: string, assign: boolean) {
  const current = db.channels.find((c) => c.id === cid)
  check(current, '分销目录不存在')
  const owner = db.channels.find((c) => c.products.includes(pid))
  if (assign) {
    if (owner === current) return
    check(!owner, '商品已挂在其他分销目录，请先移除')
    current.products.push(pid)
  } else {
    check(owner === current, '商品已不属于当前目录')
    current.products = current.products.filter((id) => id !== pid)
  }
}
export const clone = <T>(obj: T): T => JSON.parse(JSON.stringify(obj))
