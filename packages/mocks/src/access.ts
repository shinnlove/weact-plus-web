import type { Menu, Scope } from '@weact/api'

// 演示分档，详见 docs/menu-mapping.md。真实环境使用服务端返回的有效菜单和权限。
const plus = ['product:read', 'product:write'] as const
const pro100 = [...plus, 'order:read', 'order:write'] as const
const pro200 = [
  ...pro100,
  'redemption:read',
  'support:read',
  'review:read',
  'member:read',
  'gift:read',
  'guide:read',
  'order:price',
  'refund:read',
  'product:erp',
  'product:authorize',
  'movement:read',
  'movement:create',
  'movement:receive',
  'movement:receive-return',
  'movement:cancel',
] as const
const ultra = [
  ...pro200,
  'redemption:write',
  'support:reply',
  'support:templates',
  'review:reply',
  'member:write',
  'member:points',
  'member:program',
  'gift:manage',
  'guide:write',
  'category:write',
  'product:import',
  'product:recycle',
  'order:cancel',
  'directory:manage',
  'authority:manage',
  'carrier:manage',
  'refund:review',
  'coupon:manage',
  'coupon:redeem',
] as const
const plans = { Plus: plus, Pro100: pro100, Pro200: pro200, Ultra: ultra }

type Permission = (typeof ultra)[number]
export type Subscription = {
  plan: keyof typeof plans | '已过期'
  role: string
  grants?: Permission[]
  revocations?: Permission[]
}

const adminOnly = new Set<Permission>([
  'movement:receive-return',
  'support:read',
  'support:reply',
  'support:templates',
  'member:write',
  'member:points',
  'member:program',
  'category:write',
  'gift:read',
  'gift:manage',
  'product:authorize',
  'product:erp',
  'product:import',
  'product:recycle',
  'order:cancel',
  'directory:manage',
  'authority:manage',
  'carrier:manage',
  'refund:review',
  'coupon:manage',
])
const readOnly = new Set<Permission>([
  'redemption:read',
  'support:read',
  'review:read',
  'guide:read',
  'member:read',
  'gift:read',
  'product:read',
  'order:read',
  'refund:read',
  'movement:read',
  'product:erp',
])

function effectivePermissions(scope: Scope, subscription: Subscription) {
  const { plan, role, grants, revocations } = subscription
  if (plan === '已过期') return new Set<Permission>()

  // 人工收回优先。即使人工增补，也不能跨越后台的职责范围和账号角色。
  const permissions = new Set<Permission>(plans[plan])
  for (const key of grants ?? []) permissions.add(key)
  for (const key of revocations ?? []) permissions.delete(key)
  if (scope === 'admin') {
    permissions.delete('movement:receive')
    permissions.delete('coupon:redeem')
  } else for (const key of adminOnly) permissions.delete(key)
  if (role === '只读') {
    for (const key of permissions) {
      if (!readOnly.has(key)) permissions.delete(key)
    }
  }

  // 关闭一个入口时，同时收回依赖它的动作。单独撤回改价不影响接单和发货。
  if (!permissions.has('order:read')) {
    permissions.delete('order:write')
    permissions.delete('redemption:read')
    permissions.delete('review:read')
    permissions.delete('guide:read')
    permissions.delete('refund:read')
  }
  if (!permissions.has('refund:read') || !permissions.has('order:write'))
    permissions.delete('refund:review')
  if (!permissions.has('order:write')) {
    permissions.delete('order:price')
    permissions.delete('redemption:write')
    permissions.delete('order:cancel')
    permissions.delete('carrier:manage')
  }
  if (!permissions.has('movement:read')) {
    permissions.delete('movement:create')
    permissions.delete('movement:receive')
    permissions.delete('movement:cancel')
    permissions.delete('movement:receive-return')
  }
  if (!permissions.has('product:read')) {
    permissions.delete('member:read')
    permissions.delete('guide:read')
    permissions.delete('coupon:manage')
    permissions.delete('coupon:redeem')
    permissions.delete('product:write')
    permissions.delete('product:erp')
    permissions.delete('product:authorize')
    permissions.delete('movement:create')
  }
  if (!permissions.has('product:write')) {
    permissions.delete('category:write')
    permissions.delete('product:import')
    permissions.delete('product:recycle')
  }
  if (!permissions.has('member:read')) {
    permissions.delete('gift:read')
    permissions.delete('member:write')
    permissions.delete('member:program')
    permissions.delete('member:points')
  }
  if (!permissions.has('gift:read')) permissions.delete('gift:manage')
  if (!permissions.has('guide:read')) permissions.delete('guide:write')
  if (!permissions.has('support:read')) {
    permissions.delete('support:reply')
    permissions.delete('support:templates')
  }
  if (!permissions.has('review:read')) permissions.delete('review:reply')
  if (!permissions.has('redemption:read')) permissions.delete('redemption:write')
  return permissions
}

/** 商户管理后台导航。只对实际开放的页面生成父级，按钮能力单独返回。 */
export function resolveAccess(scope: Scope, subscription: Subscription) {
  const admin = scope === 'admin'
  const access = effectivePermissions(scope, subscription)
  const menus: Menu[] = []
  const catalog: Menu[] = []
  if (access.has('product:read')) {
    menus.push({ key: 'dashboard', title: '工作台', icon: 'dashboard', path: '/dashboard' })
    catalog.push({ key: 'products', title: admin ? '商品列表' : '本店商品', path: '/products' })
  }
  if (access.has('category:write'))
    catalog.push({ key: 'categories', title: '商品分类', path: '/categories' })
  if (access.has('product:erp')) catalog.push({ key: 'erp', title: 'ERP 商品台账', path: '/erp' })
  if (access.has('product:import')) catalog.push({ key: 'import', title: '批量导入', path: '/import' })
  if (access.has('product:recycle')) {
    catalog.push({ key: 'recycle', title: '商品回收站', path: '/recycle' })
  }
  if (access.has('movement:create')) {
    catalog.push(
      admin
        ? { key: 'allocate', title: '云库分拨', path: '/allocate' }
        : { key: 'transfer', title: '区域调拨', path: '/transfer' },
    )
  }
  if (catalog.length) {
    menus.push({ key: 'catalog', title: '商品管理', icon: 'products', children: catalog })
  }
  if (access.has('order:read')) {
    menus.push({
      key: 'orderGroup',
      title: '订单管理',
      icon: 'orders',
      children: [
        { key: 'orders', title: admin ? '全部订单' : '本店订单', path: '/orders' },
        ...(access.has('refund:read')
          ? [{ key: 'refunds', title: admin ? '退款审核' : '本店售后', path: '/refunds' }]
          : []),
        ...(admin && access.has('order:write')
          ? [{ key: 'postage', title: '邮费模板', path: '/postage' }]
          : []),
        ...(access.has('carrier:manage')
          ? [{ key: 'carriers', title: '常用快递公司', path: '/carriers' }]
          : []),
      ],
    })
  }
  if (access.has(admin ? 'coupon:manage' : 'coupon:redeem')) {
    menus.push({
      key: 'coupons',
      title: admin ? '优惠券管理' : '优惠券核销',
      icon: 'coupons',
      path: '/coupons',
    })
  }
  if (access.has('member:read')) {
    const children: Menu[] = [
      { key: 'members', title: admin ? '全部会员' : '本店会员', path: '/members' },
    ]
    if (access.has('member:points')) {
      children.push({ key: 'points', title: '积分管理', path: '/points' })
      if (access.has('product:write'))
        children.push({ key: 'points-products', title: '积分商品', path: '/points-products' })
    }
    if (access.has('gift:read')) children.push({ key: 'gifts', title: '礼品活动', path: '/gifts' })
    menus.push({ key: 'membership', title: '会员管理', icon: 'members', children })
  }
  if (access.has('guide:read'))
    menus.push({
      key: 'guides',
      title: admin ? '导购管理' : '本店导购',
      icon: 'guides',
      path: '/guides',
    })
  if (access.has('redemption:read'))
    menus.push({
      key: 'redemptions',
      title: admin ? '积分兑换单' : '本店兑换单',
      icon: 'redemptions',
      path: '/redemptions',
    })
  if (access.has('support:read'))
    menus.push({ key: 'support', title: '在线客服', icon: 'support', path: '/support' })
  if (access.has('review:read'))
    menus.push({
      key: 'reviews',
      title: admin ? '评价管理' : '本店评价',
      icon: 'reviews',
      path: '/reviews',
    })
  if (access.has('movement:read')) {
    menus.push({ key: 'movements', title: '单据记录', icon: 'movements', path: '/movements' })
  }
  if (admin && access.has('directory:manage'))
    menus.push({ key: 'branches', icon: 'branches', title: '分店管理', path: '/branches' })
  if (admin && access.has('authority:manage') && access.has('directory:manage'))
    menus.push({ key: 'authority', icon: 'authority', title: '分店授权', path: '/authority' })
  // 只在既有 Ultra 可写演示身份开放新增操作，生产权限和菜单由服务端授予。
  const permissions: string[] = [...access]
  if (
    admin &&
    subscription.plan === 'Ultra' &&
    subscription.role !== '只读' &&
    access.has('authority:manage') &&
    access.has('product:write')
  ) {
    menus.push({
      key: 'group-storefront',
      icon: 'storefront',
      title: '微站与商城',
      children: [
        { key: 'storefront', title: '商城陈列', path: '/storefront' },
        { key: 'navigation', title: '导航管理', path: '/navigation' },
        { key: 'microsite', title: '微站内容', path: '/microsite' },
      ],
    })
    menus.push({
      key: 'group-wechat',
      icon: 'wechat',
      title: '公众号管理',
      children: [
        { key: 'official', title: '菜单与回复', path: '/official' },
        { key: 'materials', title: '素材管理', path: '/materials' },
        { key: 'followers', title: '粉丝与分组', path: '/followers' },
        { key: 'enterprise', title: '企业与绑定', path: '/enterprise' },
      ],
    })
    menus.push({
      key: 'group-marketing',
      icon: 'marketing',
      title: '营销与权益',
      children: [
        { key: 'activities', title: '活动管理', path: '/activities' },
        { key: 'plugins', title: '互动活动', path: '/plugins' },
        { key: 'benefits', title: '优惠与福利', path: '/benefits' },
        { key: 'privileges', title: '会员卡与权益', path: '/privileges' },
        { key: 'distributors', title: '分销商管理', path: '/distributors' },
      ],
    })
    menus.push({
      key: 'group-finance',
      icon: 'finance',
      title: '收银与流水',
      children: [
        { key: 'trade', title: '交易流水', path: '/trade' },
        { key: 'counter', title: '微动收银', path: '/counter' },
        { key: 'payments', title: '支付通知', path: '/payments' },
      ],
    })
    menus.push({
      key: 'group-settings',
      icon: 'settings',
      title: '商户设置',
      children: [
        { key: 'shop-codes', title: '门店二维码', path: '/shop-codes' },
        { key: 'security', title: '安全中心', path: '/security' },
      ],
    })
    permissions.push(
      ...[
        'official',
        'sites',
        'promos',
        'community',
        'catalog',
        'codes',
        'security',
        'service',
        'payments',
        'express',
      ].map((name) => 'office:' + name),
    )
  }
  return { menus, permissions }
}
