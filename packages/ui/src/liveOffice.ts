import type { Menu, Profile, Scope } from '@weact/api'

type Identity = {
  authenticated: boolean
  role?: string
  tenantId?: string
  userId?: string
  branchId?: string
  csrfToken?: string
}

const titles: Record<string, string> = {
  official: '公众号授权',
  redemptions: '积分兑换单',
  dashboard: '工作台',
  orders: '全部订单',
  refunds: '退款审核',
  products: '商品列表',
  categories: '商品分类',
  import: '批量导入',
  create: '添加商品',
  erp: 'ERP 商品台账',
  coupons: '优惠券管理',
  dishes: '企业菜品',
  catering: '门店菜单',
  'meal-orders': '门店接单',
  enterprise: '支付配置',
  allocate: '云库分拨',
  transfer: '区域调拨',
  movements: '单据记录',
  members: '全部会员',
  guides: '导购管理',
  authority: '分店授权',
  postage: '邮费模板',
  branches: '分店管理',
  'points-products': '积分商品',
}

export async function officeRequest<T>(url: string, body?: URLSearchParams): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body) {
    const auth = await officeRequest<Identity>('/auth/status')
    if (!auth.authenticated || !auth.csrfToken) throw new Error('登录已失效，请重新登录')
    headers['X-CSRF-Token'] = auth.csrfToken
  }
  const response = await fetch(url, {
    headers,
    method: body ? 'POST' : 'GET',
    body,
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result || result.errCode) {
    const message =
      response.status === 403
        ? '当前账号无权执行此操作或服务已到期'
        : response.status === 401
          ? '登录已失效，请重新登录'
          : '操作没有得到确认，请刷新核对'
    throw new Error(result?.errMsg || result?.message || message)
  }
  return result as T
}

export async function readOffice(scope: Scope): Promise<Profile | undefined> {
  const identity = await officeRequest<Identity>('/auth/status')
  if (!identity.authenticated) return
  const admin = scope === 'admin'
  if (
    identity.role !== (admin ? 'MERCHANT' : 'BRANCH') ||
    !identity.userId ||
    !identity.tenantId ||
    (!admin && !identity.branchId)
  )
    throw new Error('当前身份不能进入此后台')
  const permissions = await officeRequest<string[]>(
    admin ? '/Admin/Console/actions' : '/Subbranch/Console/actions',
  )
  if (!Array.isArray(permissions)) throw new Error('未取得有效的后台权限')
  const menus = officeMenus(scope, permissions)
  if (admin && permissions.includes('erp')) permissions.push('product:erp')
  if (admin && permissions.includes('products'))
    permissions.push('product:write', 'product:recycle', 'category:write')
  if (admin && permissions.includes('products') && permissions.includes('create'))
    permissions.push('product:import')
  if (admin && permissions.includes('official')) permissions.push('wechat:binding')
  if (admin && permissions.includes('enterprise')) permissions.push('payment:settings')
  if (admin && permissions.includes('inventory:grant')) permissions.push('product:authorize')
  return {
    scope,
    username: identity.userId,
    name: identity.userId,
    brand: identity.tenantId,
    storeId: identity.branchId || '',
    storeName: identity.branchId || '',
    role: admin ? '品牌运营' : '门店员工',
    plan: '企业服务',
    menus,
    permissions,
  }
}

export function signInOffice(tenant: string, force = false) {
  const query = new URLSearchParams({
    e_id: tenant.trim(),
    returnTo: location.pathname + location.search,
  })
  if (force) query.set('force', 'true')
  location.assign('/auth/login?' + query)
}

// 原操作权限保留用于逐按钮判断。菜单只接收白名单内的页面，禁止用操作码拼路由。
export function officeMenus(scope: Scope, permissions: string[]): Menu[] {
  const admin = scope === 'admin'
  const keys = new Set(['dashboard', ...permissions])
  if (admin && keys.has('products')) {
    keys.add('categories')
    if (keys.has('create')) keys.add('import')
  }
  if (keys.has('allocate')) {
    if (!admin) {
      keys.delete('allocate')
      keys.add('transfer')
    }
    keys.add('movements')
  }
  // 同一套侧栏分组，服务端只决定可见叶子。空组不会占用菜单位置。
  const branchTitles: Record<string, string> = {
    orders: '本店订单',
    refunds: '本店售后',
    coupons: '优惠券核销',
    redemptions: '本店兑换单',
    guides: '本店导购',
    members: '本店会员',
  }
  const menus: Menu[] = []
  function leaf(key: string, icon?: string): Menu {
    return { key, title: (!admin && branchTitles[key]) || titles[key], path: '/' + key, icon }
  }
  function item(key: string, icon = key) {
    if (keys.has(key)) menus.push(leaf(key, icon))
  }
  function group(key: string, title: string, icon: string, children: string[]) {
    const enabled = children.filter((k) => keys.has(k)).map((k) => leaf(k))
    if (enabled.length) menus.push({ key, title, icon, children: enabled })
  }
  item('dashboard')
  group(
    'catalog',
    '商品管理',
    'products',
    admin ? ['products', 'create', 'categories', 'erp', 'import', 'allocate'] : ['transfer'],
  )
  group(
    'orderGroup',
    '订单管理',
    'orders',
    admin ? ['orders', 'refunds', 'postage'] : ['orders', 'refunds'],
  )
  item('coupons')
  group('membership', '会员管理', 'members', admin ? ['members', 'points-products'] : ['members'])
  item('guides')
  item('redemptions')
  item('movements')
  if (admin) {
    item('branches')
    item('authority')
    item('dishes', 'catering')
    group('wechat', '公众号管理', 'wechat', ['official', 'enterprise'])
  } else {
    item('catering')
    item('meal-orders', 'orders')
  }
  return menus
}
