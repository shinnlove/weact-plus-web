import { spring, type WireOptions } from '@weact/api'

export interface Session {
  authenticated: boolean
  userId: string | null
  tenantId: string | null
  role: string | null
}
export type Site = 'Home' | 'WeMall'
export type Reader = ReturnType<typeof spring>
export type ShopContext = {
  mall: Site
  eid: string
  sid: string
  opts: WireOptions
  checkSession: NonNullable<Parameters<typeof spring>[1]>
  request: Reader
}

let context: ShopContext
export const currentShop = () => context

/** 商城切换必须经过目标站点自己的 SSO Cookie，查询参数只传店铺标识。 */
export function shopLink(storeId = '') {
  const mall: Site = storeId === 'online' ? 'Home' : 'WeMall'
  const url = new URL(location.href)
  const configured =
    mall === 'Home' ? import.meta.env.VITE_HOME_ORIGIN : import.meta.env.VITE_WEMALL_ORIGIN
  if (configured) {
    const target = new URL(configured)
    url.protocol = target.protocol
    url.host = target.host
  } else {
    url.hostname = url.hostname.replace(/^(home|wemall)\./i, mall.toLowerCase() + '.')
  }
  url.search = new URLSearchParams({
    eid: context.eid,
    ...(mall === 'WeMall' && storeId ? { sid: storeId } : {}),
  }).toString()
  url.hash = storeId ? '#/' : '#/stores'
  return url.href
}
export function javaPage(path: string, params: Record<string, string> = {}) {
  const { eid, sid, mall, opts } = context
  const query = new URLSearchParams({ eid, ...(sid ? { sid } : {}), ...params })
  return (opts.baseURL || '').replace(/\/$/, '') + '/' + mall + '/' + path + '?' + query
}
export const memberPage = () =>
  javaPage(context.mall === 'Home' ? 'MemberHandle/customerCenter' : 'CustomerCenter/myCenter')

function loginLink(eid: string, sid: string, base: string) {
  const params = new URLSearchParams({
    e_id: eid,
    sid,
    returnTo: location.pathname + location.search + location.hash,
  })
  return base.replace(/\/$/, '') + '/auth/login?' + params
}
export async function logout() {
  await context.request('/auth/logout', new URLSearchParams())
  location.replace(loginLink(context.eid, context.sid, context.opts.baseURL || ''))
}
export async function customerSession() {
  const query = new URLSearchParams(location.search)
  const sid = query.get('sid') === '-1' ? '' : query.get('sid') || ''
  const mall: Site =
    sid || /^wemall\./i.test(location.hostname) || location.hash.startsWith('#/stores')
      ? 'WeMall'
      : 'Home'
  const opts: WireOptions = { token: () => '', baseURL: import.meta.env.VITE_API_BASE_URL || '' }
  const status = await spring(opts)<Session>('/auth/status')
  const eid = query.get('eid') || query.get('e_id') || status.tenantId || ''
  if (!eid) throw Error('请从品牌入口进入商城，链接中缺少企业编号。')
  const login = loginLink(eid, sid, opts.baseURL || '')
  const retry = 'weact:wemall:login:' + encodeURIComponent(eid)
  if (!status.authenticated || !status.userId || status.tenantId !== eid || status.role !== 'CUSTOMER') {
    if (Date.now() - Number(sessionStorage.getItem(retry)) < 30000) {
      sessionStorage.removeItem(retry)
      throw Error('当前登录身份与店铺不符，请刷新后使用本店顾客账号登录。')
    }
    sessionStorage.setItem(retry, String(Date.now()))
    location.replace(login)
    return
  }
  sessionStorage.removeItem(retry)
  const checkSession: ShopContext['checkSession'] = (session) => {
    if (session.role !== 'CUSTOMER' || session.userId !== status.userId || session.tenantId !== eid)
      throw Error('登录账号已更换，请刷新页面后重新操作')
  }
  context = { opts, mall, eid, sid, request: spring(opts, checkSession), checkSession }
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload()
  })
  const identity = JSON.stringify([status.userId, eid, mall, sid])
  const bytes = crypto.subtle
    ? new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity)))
    : crypto.getRandomValues(new Uint8Array(16))
  return { context, key: Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('') }
}
