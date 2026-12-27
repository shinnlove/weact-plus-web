export type Enterprise = { e_id: string; e_name: string; account: string; service_end_time: string }
export type Contract = {
  id: string
  title: string
  state: string
  plan: string | null
  expires?: string
}
type Store = { id: string; label: string }
type Client = Enterprise & { stores: Store[]; grants: Record<string, Contract[]> }

function offset(date: string, months: number) {
  const d = new Date(date + 'T12:00:00')
  const day = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + months)
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(Math.min(day, end)).padStart(2, '0'),
  ].join('-')
}
const now = new Date()
const today = [
  now.getFullYear(),
  String(now.getMonth() + 1).padStart(2, '0'),
  String(now.getDate()).padStart(2, '0'),
].join('-')
const branches: Store[] = [
  { id: 'jinhua', label: '浙江金华店' },
  { id: 'hangzhou', label: '杭州银泰店' },
]
function client(
  e_id: string,
  e_name: string,
  account: string,
  months: number,
  stores: Store[] = [],
  open = false,
): Client {
  const until = offset(today, months)
  const grants: Record<string, Contract[]> = {}
  function build(names: string[], level: number) {
    return names.map((title, i) => ({
      id: 'srv-' + i,
      title,
      plan: String(i < 3 ? 1 : 2),
      state: i < level ? '生效中' : i === level && level > 0 ? '已暂停' : '未开通',
      expires: i < level ? until : '—',
    }))
  }
  grants[''] = build(
    ['商品与库存管理', '订单与售后', '门店管理', '会员与积分', '导购服务', '优惠券管理'],
    open ? 4 : 0,
  )
  for (const store of stores)
    grants[store.id] = build(
      ['门店商品', '接单与履约', '库存调拨', '门店核销', e_id === 'demo-cafe' ? '餐饮菜单' : '导购管理'],
      store.id === 'hangzhou' ? 2 : 4,
    )
  return { e_id, e_name, account, service_end_time: until, stores, grants }
}
const clients = [
  client('demo-shop', '素川服饰', 'suchuan.owner', 9, branches, true),
  client('demo-cafe', '山岚咖啡', 'cafe.owner', 3, [{ id: 'cafe-jinhua', label: '金华店' }], true),
  client('demo-home', '栖木家居', 'qimu.owner', 6),
]
const copy = (c: Client): Enterprise => ({
  e_id: c.e_id,
  e_name: c.e_name,
  account: c.account,
  service_end_time: c.service_end_time,
})
const actions = new Set<string>()
// 演示登录只在当前平台窗口内生效，与总店、分店的登录状态隔离。
export const demoAccount = { username: 'platform', password: 'weact123' } as const
let signedIn = false
export function login(username: string, password: string) {
  signedIn = username === demoAccount.username && password === demoAccount.password
  if (!signedIn) throw new Error('超级管理员账号或密码错误')
}

function handle(path: string, fields?: URLSearchParams, key?: string) {
  if (path === '/auth/status')
    return signedIn
      ? { authenticated: true, role: 'PLATFORM', tenantId: 'demo-shop', userId: 'demo-platform' }
      : { authenticated: false }
  if (path === '/auth/logout') {
    signedIn = false
    return {}
  }
  if (!signedIn) throw Object.assign(new Error('请先登录超级管理后台'), { status: 401 })
  const [route, query] = path.split('?')
  const params = fields ?? new URLSearchParams(query)
  const value = (key: string) => params.get(key)?.trim() ?? ''
  const action = route.split('/').pop()
  if (action === 'readEnterprise') {
    const term = value('searchcontent').toLowerCase()
    const start = (Number(value('page')) - 1) * 12
    const matches = clients.filter((c) =>
      [c.e_id, c.e_name, c.account].some((s) => s.toLowerCase().includes(term)),
    )
    return { total: matches.length, rows: matches.slice(start, start + 12).map(copy) }
  }
  if (action === 'addAuthConfirm') {
    const eid = value('eid'),
      name = value('ena'),
      account = value('eac')
    if (!eid || !name || !account || (params.get('epa') || '').length < 12)
      throw new Error('请完整填写开通资料')
    if (
      clients.some(
        (c) =>
          c.e_id.toLowerCase() === eid.toLowerCase() ||
          c.account.toLowerCase() === account.toLowerCase(),
      )
    )
      throw new Error('企业编号或账号已被使用')
    clients.unshift(client(eid, name, account, 1))
    return true
  }
  const company = clients.find((c) => c.e_id === (value('tenant') || value('e_id')))
  if (!company) throw new Error('请选择企业')
  if (action === 'putOffEnterpriseService') {
    if (key && actions.has(key)) return true
    const months = Number(value('continuetime'))
    if (!Number.isInteger(months) || months < 1 || months > 36)
      throw new Error('续期范围为 1 至 36 个月')
    company.service_end_time = offset(company.service_end_time, months)
    Object.values(company.grants)
      .flat()
      .forEach((s) => {
        if (s.expires !== '—') s.expires = company.service_end_time
      })
    if (key) actions.add(key)
    return true
  }
  const store = value('branch')
  const items = Object.hasOwn(company.grants, store) ? company.grants[store] : []
  if (action === 'adjust') {
    for (const row of items) {
      if (row.id !== value('service') && row.plan !== value('plan')) continue
      row.state = value('enabled') === 'true' ? '生效中' : '已暂停'
      row.expires = company.service_end_time
    }
  } else if (action !== 'contracts') throw new Error('演示功能不可用')
  return items.map((item) => ({ ...item }))
}
export async function request<T = unknown>(
  path: string,
  fields?: URLSearchParams,
  key?: string,
): Promise<T> {
  return handle(path, fields, key) as T
}
