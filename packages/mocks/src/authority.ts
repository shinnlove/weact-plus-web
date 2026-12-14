import type { AuthorityRow, Profile, Menu, ServiceNode } from '@weact/api'
import { type Ledger, users, branches, demoPassword } from './fixtures'
import { directory } from './directory'
import { fail } from './inventory'
export type Grant = Omit<AuthorityRow, 'subbranch_name'> & {
  version: string
  secret?: string
  salt?: string
  deleted?: boolean
}
function time() {
  const t = new Date(Date.now() + 8 * 3600000).toISOString()
  return t.slice(0, 10) + ' ' + t.slice(11, 19)
}
function grants(db: Ledger): Grant[] {
  return (
    db.branchGrants ??
    branches.map(({ id }, i) => ({
      auth_id: 'grant-' + id,
      e_id: 'demo',
      subbranch_id: id,
      auth_account: users.subbranch.find((u) => u.storeId === id)!.username,
      auth_time: '2026-01-0' + (i + 1) + ' 09:00:00',
      auth_open: 1,
      version: 'seed',
    }))
  )
}
const uuid = () => crypto.randomUUID().replaceAll('-', '')
const bytes = new TextEncoder()
// 演示只留本地校验值，真实服务自行处理密码，接口不回显任何校验值。
export async function derive(value: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', bytes.encode(value), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 180000, salt: bytes.encode(salt) },
    key,
    256,
  )
  return Array.from(new Uint8Array(bits)).join('-')
}
const principal = (login: string) => users.subbranch.find((u) => u.username === login)
const seed = (id: string) => users.subbranch.find((u) => u.storeId === id)
function active(db: Ledger, name: string, version?: string | null) {
  const row = grants(db).find((r) => !r.deleted && r.auth_account === name && r.e_id === 'demo')
  if (!row) {
    const fixed = principal(name)
    if (!fixed || fixed === seed(fixed.storeId) || version) fail(401, '分店授权已变更，请重新登录')
    return { user: fixed, row: undefined }
  }
  if (!row.auth_open || (version !== undefined && (version ?? 'seed') !== row.version))
    fail(401, '分店授权已变更，请重新登录')
  const template = seed(row.subbranch_id)
  if (!template) fail(403, '该新分店尚未配置演示菜单与商品，未分配后台权限')
  return { user: { ...template, username: name }, row }
}
export const branchSession = (db: Ledger, name: string, version: string | null) =>
  active(db, name, version).user
export async function loginBranch(db: Ledger, name: string, password: string) {
  const { row, user } = active(db, name)
  const matches =
    row?.secret && row.salt
      ? (await derive(password, row.salt)) === row.secret
      : password === demoPassword
  if (!matches) fail(401, '账号或密码不正确，请确认登录入口')
  return { user, version: row?.version }
}
function required(v: string, max: number) {
  if (!v?.trim() || v.trim().length > max) fail(400, '授权参数错误')
  return v.trim()
}
export async function authority(db: Ledger, op: string, f: Record<string, string>) {
  const all = (db.branchGrants ??= grants(db))
  const owned = all.filter((g) => g.e_id === 'demo' && !g.deleted)
  const shops = directory(db).filter((s) => s.e_id === 'demo' && !s.is_del)
  const find = (id: string) =>
    owned.find((g) => g.auth_id === required(id, 32)) ?? fail(404, '授权不存在')
  if (op === 'read' || op === 'searchSubAuthority') {
    const { sort = 'auth_time', order = 'desc', searchcondition: key = 'subbranch_name' } = f
    const page = Number(f.page ?? 1),
      size = Number(f.rows ?? 10)
    if (
      !Number.isInteger(page) ||
      !Number.isInteger(size) ||
      page < 1 ||
      page > 100000 ||
      size < 1 ||
      size > 100
    )
      fail(400, '分页范围超出限制')
    if (
      !['auth_id', 'auth_time', 'auth_open', 'subbranch_name', 'auth_account'].includes(sort) ||
      !/^(asc|desc)$/i.test(order)
    )
      fail(400, '排序参数错误')
    if (op === 'searchSubAuthority' && key !== 'auth_account' && key !== 'subbranch_name')
      fail(400, '不支持的搜索列')
    const rows: AuthorityRow[] = []
    for (const { auth_id, auth_account, auth_open, auth_time, subbranch_id, e_id } of owned) {
      const shop = shops.find((s) => s.subbranch_id === subbranch_id)
      if (!shop) continue
      const subbranch_name = shop.subbranch_name
      if (
        op === 'searchSubAuthority' &&
        !(key === 'subbranch_name' ? subbranch_name : auth_account)
          .toLowerCase()
          .includes((f.searchcontent || '').toLowerCase())
      )
        continue
      rows.push({ auth_id, auth_account, auth_open, auth_time, subbranch_id, e_id, subbranch_name })
    }
    rows.sort(
      (a, b) =>
        String(a[sort as keyof AuthorityRow]).localeCompare(
          String(b[sort as keyof AuthorityRow]),
          'zh-CN',
        ) * (order.toLowerCase() === 'desc' ? -1 : 1),
    )
    return { total: rows.length, rows: rows.slice((page - 1) * size, page * size) }
  }
  const ok = { errCode: 0, errMsg: 'ok' }
  if (op === 'isOpenAuthority' || op === 'deleteAuthority') {
    const revoke = op === 'deleteAuthority'
    if (!revoke && !['on', 'off'].includes(f.type)) fail(400, '权限开关错误')
    const ids = required(f.rowdata, 3300).split(',')
    if (ids.length > 100) fail(400, '单次最多操作100条授权')
    const records = Array.from(new Set(ids)).map(find)
    for (const item of records) {
      const open = !revoke && f.type === 'on' ? 1 : 0
      if (revoke || item.auth_open !== open) item.version = uuid()
      item.auth_open = open
      if (revoke) {
        item.deleted = true
        delete item.salt
        delete item.secret
      }
    }
    return ok
  }
  const add = op === 'addAuthorityConfirm'
  if (!add && op !== 'editAuthorityConfirm') fail(404, '未找到授权操作')
  const previous = add ? undefined : find(f.aid)
  const sid = previous?.subbranch_id ?? required(f.cus, 32)
  if (!shops.some((s) => s.subbranch_id === sid)) fail(404, '门店不存在')
  if (add && owned.some((g) => g.subbranch_id === sid))
    return { errCode: 10004, errMsg: '该门店已有授权' }
  const id = previous?.auth_id ?? f.aid ?? uuid()
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(id)) fail(400, '授权编号错误')
  if (add && all.some((r) => r.auth_id === id)) fail(409, '授权编号或账号已存在')
  const login = required(f.aac, 50)
  if ([...login].some((c) => c.charCodeAt(0) < 32 || (c.charCodeAt(0) >= 127 && c.charCodeAt(0) <= 159)))
    fail(400, '门店账号格式错误')
  const taken = (s: string) => s.toLowerCase() === login.toLowerCase()
  if (
    owned.some((g) => g !== previous && taken(g.auth_account)) ||
    taken('cafe.chen') ||
    users.admin.some((u) => taken(u.username)) ||
    users.subbranch.some((u) => u !== seed(u.storeId) && taken(u.username))
  )
    return { errCode: 10005, errMsg: '授权账号已存在' }
  const open = Number(f.iop ?? '0') as 0 | 1
  if (!['0', '1'].includes(f.iop ?? '0')) fail(400, '权限开启值错误')
  const row: Grant = previous ?? {
    auth_id: id,
    e_id: 'demo',
    subbranch_id: sid,
    auth_account: login,
    auth_time: time(),
    auth_open: open,
    version: uuid(),
  }
  if (add || f.apa) {
    const len = bytes.encode(f.apa ?? '').length
    if (len < 8 || len > 72) fail(400, '门店密码须为8到72个UTF-8字节')
    row.salt = uuid()
    row.secret = await derive(f.apa, row.salt)
  }
  if (f.apa || row.auth_open !== open || row.auth_account !== login) row.version = uuid()
  row.auth_open = open
  row.auth_account = login
  if (add) all.push(row)
  return add ? { ...ok, auth_id: id } : ok
}

// 这里只模拟已核实的三级入口。演示订阅给出可见项，不推定商用套餐内容。
export function services(db: Ledger, profile: Profile) {
  const actions: Record<string, string> = {
    products: 'productView',
    orders: 'orderView',
    postage: 'postageModeView',
    branches: 'subbranches',
    authority: 'subAuthorityView',
  }
  const node = (m: Menu, parent: string, level: number, sort: number): ServiceNode => ({
    servicenav_id: m.key,
    father_id: parent,
    servicenav_name: m.title,
    menu_name: m.title,
    action: actions[m.key] ?? null,
    action_name: m.title,
    nav_level: level,
    sort,
  })
  const roots: ServiceNode[] = []
  const visible = profile.menus.flatMap((m) => m.children ?? [m]).filter((m) => actions[m.key])
  const groups = [
    ['商品管理', 'products'],
    ['订单管理', 'orders', 'postage'],
    ['分店管理', 'branches', 'authority'],
  ]
  for (const [title, ...ids] of groups) {
    const root = node({ key: 'root-' + ids[0], title }, '-1', 1, roots.length)
    const parent = node({ key: 'group-' + ids[0], title }, root.servicenav_id, 2, 0)
    parent.children = visible
      .filter((m) => ids.includes(m.key))
      .map((m, i) => node(m, parent.servicenav_id, 3, i))
    root.children = [parent]
    if (parent.children.length) roots.push(root)
  }
  const members = db.members?.records ?? []
  const today = time().slice(0, 10)
  return {
    errCode: 0,
    errMsg: 'ok',
    data: {
      menus: roots,
      servicenavlist: roots,
      allcuscount: members.length,
      todaycuscount: members.filter(
        (m) => new Date(Date.parse(m.createdAt) + 28800000).toISOString().slice(0, 10) >= today,
      ).length,
      couponcount:
        db.coupons?.tickets.filter(
          (t) =>
            t.record &&
            new Date(Date.parse(t.record.usedAt) + 28800000).toISOString().slice(0, 10) >= today,
        ).length ?? 0,
    },
  }
}
