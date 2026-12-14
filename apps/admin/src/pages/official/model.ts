import type { DemoGrant, DemoSubmission } from '@weact/mocks'
import { useOffice } from '@weact/ui/useOffice'
import type { MerchantApi, Profile } from '@weact/api'
import { ElMessage } from 'element-plus'
import './official.css'

export type Kind = 'text' | 'news' | 'link' | 'image' | 'voice' | 'video'
export const types: Record<Kind, string> = {
  text: '文字',
  news: '图文',
  link: '链接',
  image: '图片',
  voice: '语音',
  video: '视频',
}
export type Answer = { kind: Kind; value: string }
export type Rule = { id: string; keyword: string; reply: Answer; use: string; time: string }
export type Button = { id: string; parent: string; name: string; reply: Answer }
export type Article = {
  title: string
  cover: string
  summary: string
  content: string
  link: string
  source: string
  images: string[]
}
export type Material = { id: string; time: string; articles: Article[] }
export const blankArticle = (): Article => ({
  title: '',
  cover: '',
  summary: '',
  content: '',
  link: '',
  source: '',
  images: [],
})
export const answer = (kind: Kind = 'text', value = ''): Answer => ({ kind, value })
export const stamp = () =>
  new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'short',
    timeStyle: 'medium',
    timeZone: 'Asia/Shanghai',
  }).format(new Date())
export const duplicate = <T>(value: T): T => JSON.parse(JSON.stringify(value))
export const lengthOf = (text: string) =>
  Array.from(text).reduce((sum, ch) => sum + (ch.charCodeAt(0) > 255 ? 2 : 1), 0)
export const validUrl = (value: string) => {
  try {
    return /^https?:\/\//i.test(value) && !!new URL(value).hostname && !/\s/.test(value)
  } catch {
    return false
  }
}
export const seed = () => {
  const menus: Button[] = [
    { id: 'shop', parent: '', name: '微商城', reply: answer('link', 'https://demo.invalid/shop') },
    { id: 'latest', parent: '', name: '品牌动态', reply: answer() },
    { id: 'news', parent: 'latest', name: '新品上市', reply: answer('news', 'winter') },
    {
      id: 'about',
      parent: 'latest',
      name: '了解素川',
      reply: answer('text', '素川服饰，感谢你的关注。'),
    },
    { id: 'store', parent: '', name: '门店', reply: answer('text', '欢迎到金华店、杭州银泰店试穿。') },
  ]
  const info = {
    wechat: 'suchuan_demo',
    wechatName: '素川服饰',
    name: '素川服饰',
    industry: '服装',
    site: '素川微商城',
    focus: '',
    phone: '000-00000000',
    province: '浙江省',
    city: '金华市',
    county: '婺城区',
    address: '示例街道 7 号',
    longitude: '',
    latitude: '',
    square: '',
    rect: '',
    qr: '',
  }
  const content = (title: string, cover: string, summary: string): Article => ({
    ...blankArticle(),
    title,
    cover,
    summary,
    content: summary,
  })
  const materials: Material[] = [
    {
      id: 'winter',
      time: '2026/12/10 15:00',
      articles: [
        content('冬日新衣 · 一件好大衣', 'forest', '双面羊毛大衣与柔软针织，冬日里温暖的层次。'),
      ],
    },
    {
      id: 'visit',
      time: '2026/12/06 10:00',
      articles: [
        content('在金华，遇见素川', 'clay', '一份到店试穿指南。'),
        content('杭州银泰店 · 当季陈列', 'forest', '看看本季上新的几组搭配。'),
      ],
    },
  ]
  const rules: Rule[] = [
    {
      id: 'store',
      keyword: '门店',
      reply: answer('news', 'visit'),
      use: '被动响应',
      time: '2026/12/06 10:30',
    },
    {
      id: 'size',
      keyword: '尺码',
      reply: answer('text', '在商品详情里可以查看尺码和颜色，欢迎到店试穿。'),
      use: '被动响应',
      time: '2026/12/06 10:15',
    },
  ]
  const followers = [
    '林沐',
    '陈禾',
    '方宁',
    '许南',
    '夏蓝',
    '曲晓',
    '程青',
    '安欣',
    '楼瑶',
    '岳平',
    '鹿乔',
    '禾子',
    '覃悦',
    '姜丽',
    '郑月',
  ].map((name, i) => ({
    id: 'demo_fan_' + String(i + 1).padStart(3, '0'),
    name,
    sex: i % 3 === 0 ? '男' : '女',
    country: '中国',
    province: i % 2 ? '浙江' : '上海',
    city: i % 2 ? '金华' : '浦东',
    language: '简体中文',
    group: i < 11 ? 0 : 101,
    follow: '2026/11/' + String(10 + i),
    joined: '2026/11/' + String(11 + i),
  }))
  return {
    menus,
    published: duplicate(menus),
    publishingTime: '2026/12/05 16:25',
    rules,
    focus: answer('text', '欢迎关注素川服饰。回复「门店」查看门店信息。'),
    materials,
    sceneLinks: [] as string[],
    info,
    binding: { original: 'gh_demo_suchuan', appId: 'wx_demo_suchuan', configured: false },
    authTime: '',
    authorization: null as DemoGrant | null,
    pendingAuthorization: undefined as DemoSubmission | undefined,
    pay: { version: 0, v2: '', v3: '' },
    followers,
    groups: [
      { id: 0, name: '未分组' },
      { id: 1, name: '黑名单' },
      { id: 2, name: '星标组' },
      { id: 101, name: '到店顾客' },
    ],
    synced: '',
  }
}
export type State = ReturnType<typeof seed>
export const useOfficial = (api: MerchantApi, profile: Profile) =>
  useOffice(api, profile, 'official', seed)
export const titleOf = (s: State, id: string) =>
  s.materials.find((m) => m.id === id)?.articles[0]?.title || '素材已失效'
export const describe = (s: State, r: Answer) => (r.kind === 'news' ? titleOf(s, r.value) : r.value)
export function validateAnswer(s: State, r: Answer) {
  if (!r.value.trim()) throw Error('请填写回复内容或选择素材')
  if (r.kind === 'text' && r.value.length > 2048) throw Error('文字不能超过 2048 字')
  if (r.kind === 'news' && !s.materials.some((m) => m.id === r.value))
    throw Error('图文不存在，请重新选择')
  if (r.kind === 'link' && (!validUrl(r.value) || r.value.length > 255))
    throw Error('请输入 255 字符内的 http 或 https 链接')
}
export function references(s: State, id: string) {
  const labels: string[] = []
  const matches = (a: Answer) => a.kind === 'news' && a.value === id
  if (matches(s.focus)) labels.push('首次关注')
  for (const r of s.rules) if (matches(r.reply)) labels.push('关键字「' + r.keyword + '」')
  for (const menu of [...s.menus, ...s.published])
    if (matches(menu.reply) && !labels.includes('菜单「' + menu.name + '」'))
      labels.push('菜单「' + menu.name + '」')
  if (s.sceneLinks.includes(id)) labels.push('二维码场景')
  return labels
}
export function validateMenu(s: State, rows: Button[], publish = false) {
  if (!rows.length && publish) throw Error('请先添加菜单')
  if (rows.filter((r) => !r.parent).length > 3) throw Error('最多设置 3 个一级菜单')
  for (const b of rows) {
    if (!b.name.trim() || lengthOf(b.name) > (b.parent ? 14 : 8))
      throw Error('一级最多 4 个汉字，二级最多 7 个汉字，两个半角字符计一个汉字')
    if (b.parent && !rows.some((r) => r.id === b.parent && !r.parent))
      throw Error('菜单最多两级，请重新选择上级')
    const count = rows.filter((r) => r.parent === b.id).length
    if (count > 5) throw Error('每个一级菜单最多 5 个子菜单')
    if (!count && (publish || b.reply.value)) validateAnswer(s, b.reply)
  }
}
export function validateArticle(a: Article, index: number) {
  const warning = (text: string) => {
    throw Error('第 ' + (index + 1) + ' 篇' + text)
  }
  if (!a.title.trim() || a.title.length > 36) warning('标题须为 1 至 36 字')
  if (!a.cover) warning('须选择封面')
  if (a.summary.length > 100) warning('摘要不能超过 100 字')
  if (a.link.length > 200 || a.source.length > 255) warning('外部链接限 200 字符，原文链接限 255 字符')
  if (!a.content.trim() && !a.link.trim() && !a.images.length) warning('须填写正文或外链')
  if (a.content.length > 10000) warning('正文不能超过 10000 字')
  if ([a.link, a.source].some((v) => v && !validUrl(v))) warning('网址须以 http 或 https 开头')
}
export async function choosePicture(e: Event, accept: (value: string) => void) {
  const input = e.target as HTMLInputElement
  const f = input.files?.[0]
  if (!f) return
  input.value = ''
  if (!['image/jpeg', 'image/png', 'image/gif'].includes(f.type) || f.size > 204800)
    return ElMessage.warning('请选择不超过 200 KB 的 JPG、PNG 或 GIF 图片')
  const reader = new FileReader()
  reader.onerror = () => ElMessage.warning('图片读取失败，请重新选择')
  reader.onload = () => accept(String(reader.result))
  reader.readAsDataURL(f)
}
