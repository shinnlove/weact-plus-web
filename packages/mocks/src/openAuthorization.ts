import { fail } from './productRules'

// 演示授权页的四个样例。不是微信的 funcscope_category 编号，也不决定后台菜单。
export const demoOpenPermissions = [
  { id: 'messages', name: '消息管理', detail: '接收用户发给公众号的消息，并通过公众号回复。' },
  { id: 'menu', name: '自定义菜单', detail: '查看和修改公众号底部的菜单与跳转内容。' },
  { id: 'users', name: '用户管理', detail: '查看关注者资料，维护公众号的用户分组。' },
  { id: 'materials', name: '素材管理', detail: '查看和维护公众号的图文、图片等素材。' },
] as const

export type DemoPermission = (typeof demoOpenPermissions)[number]['id']
type Account = { appId: string; original: string }
export type DemoScan = Readonly<Account>
export type DemoSubmission = { scan: DemoScan; permissions: DemoPermission[] }
export type DemoGrant = Account & { permissions: DemoPermission[] }

type AuthorizationData = {
  binding: Account
  authTime: string
  authorization?: DemoGrant | null
  pendingAuthorization?: DemoSubmission
}

const scans = new WeakSet<DemoScan>()

// 扫码仅产生当前页面内的一次确认机会。没有授权码、令牌、网络请求或二维码。
export function simulateOpenScan(account: Account, administrator: boolean): DemoScan {
  if (!administrator) fail(403, '请由该公众号的管理员扫码，当前身份无法授权。')
  const scan = Object.freeze({ appId: account.appId, original: account.original })
  scans.add(scan)
  return scan
}

export function cancelOpenScan(scan: DemoScan) {
  scans.delete(scan)
}

function sameAccount(a: Account, b: Account) {
  return a?.appId && a.original && a.appId === b?.appId && a.original === b.original
}

// officeTransaction 已校验当前企业、操作员、office:official 和资料版本。
// 禁止直接写入授权结果。仅把已确认的权限快照落入该企业的演示空间。
export function saveOpenAuthorization(before: unknown, draft: unknown) {
  const original = before as AuthorizationData
  const next = draft as AuthorizationData
  if (
    next.authTime !== original.authTime ||
    JSON.stringify(next.authorization) !== JSON.stringify(original.authorization) ||
    next.binding?.appId !== original.binding?.appId ||
    next.binding?.original !== original.binding?.original
  )
    fail(403, '不能直接修改公众号标识或授权结果')

  const pending = next.pendingAuthorization
  if (!pending) return
  delete next.pendingAuthorization
  const { scan, permissions } = pending
  if (!scans.delete(scan)) fail(400, '扫码已失效，请重新扫码')
  if (!sameAccount(scan, original.binding)) fail(403, '扫码公众号与当前企业不匹配')
  if (!Array.isArray(permissions) || !permissions.length) fail(400, '请选择要授权的权限')
  const approved = demoOpenPermissions.map((p) => p.id).filter((id) => permissions.includes(id))
  if (approved.length !== permissions.length) fail(400, '存在重复或不可授权的权限')
  next.authorization = { appId: scan.appId, original: scan.original, permissions: approved }
  next.authTime = new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'short',
    timeStyle: 'medium',
    timeZone: 'Asia/Shanghai',
  }).format(new Date())
}
