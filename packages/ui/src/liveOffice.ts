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
  orders: '商品订单',
  refunds: '售后与退款',
  products: '商品管理',
  create: '添加商品',
  erp: 'ERP 商品台账',
  coupons: '优惠券',
  dishes: '企业菜品',
  catering: '门店菜单',
  'meal-orders': '门店接单',
  enterprise: '支付配置',
  allocate: '库存分拨与调拨',
  members: '会员档案',
  guides: '导购管理',
  authority: '门店授权',
  postage: '运费模板',
  branches: '门店档案',
  'points-products': '积分商品',
}

// 这些页面已经由 Java 渲染，沿用原表单和上传流程，避免维护第二套库存写入口。
export const legacyPages: Record<string, string> = {
  products: '/Admin/ProductManage/productView',
  create: '/Admin/ProductManage/addProduct',
  postage: '/Admin/PostageManage/postageModeView',
  erp: '/Admin/ProductManage/ERPProductView',
  coupons: '/Admin/Coupon/preMyCoupon',
}
export function entry(scope: Scope, path: string) {
  return (scope === 'admin' && legacyPages[path.slice(1)]) || '#' + path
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
  const menus: Menu[] = ['dashboard', ...permissions]
    .filter((key) => Object.hasOwn(titles, key))
    .map((key) => ({
      key,
      title: !admin && key === 'coupons' ? '到店核销' : titles[key],
      path: '/' + key,
    }))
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

export function signInOffice(tenant: string) {
  const query = new URLSearchParams({
    e_id: tenant.trim(),
    returnTo: location.pathname + location.search,
  })
  location.assign('/auth/login?' + query)
}
