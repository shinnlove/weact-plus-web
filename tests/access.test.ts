import { MemoryStorage } from './memory'
import assert from 'node:assert/strict'
import test from 'node:test'
import type { Scope } from '@weact/api'
import { resolveAccess } from '../packages/mocks/src/access'
import { createMockApi } from '../packages/mocks/src/engine'
import { loginChoices, profileFor, users } from '../packages/mocks/src/fixtures'
import { links } from '../packages/ui/src/navigation'

function profile(scope: Scope, username: string) {
  const user = users[scope].find((account) => account.username === username)
  assert.ok(user, username)
  return profileFor(scope, user)
}

for (const scope of ['admin', 'subbranch'] as const) {
  const admin = scope === 'admin'
  const prefix = admin ? 'suchuan.' : 'jinhua.'
  const as = (suffix: string) => profile(scope, prefix + suffix)
  const paths = (suffix: string) => links(as(suffix).menus).map((m) => m.path)
  const full = admin ? 'ops' : 'chen'

  test(scope + ' 套餐逐档开放已实现的页面和按钮', () => {
    assert.deepEqual(paths('plus'), ['/dashboard', '/products'])
    assert.deepEqual(paths('pro100'), [...paths('plus'), '/orders', ...(admin ? ['/postage'] : [])])
    assert.ok(as('pro100').permissions.includes('order:write'))
    assert.ok(!as('pro100').permissions.includes('order:price'))
    assert.ok(as('pro200').permissions.includes('order:price'))
    assert.deepEqual(paths('pro200'), [
      ...paths('plus'),
      ...(admin ? ['/erp', '/allocate'] : ['/transfer']),
      '/orders',
      '/refunds',
      ...(admin ? ['/postage'] : []),
      '/members',
      ...(admin ? ['/gifts'] : []),
      '/guides',
      '/redemptions',
      ...(admin ? ['/support'] : []),
      '/reviews',
      '/movements',
    ])
    assert.deepEqual(paths(full), [
      ...paths('plus'),
      ...(admin ? ['/categories', '/erp', '/import', '/recycle', '/allocate'] : ['/transfer']),
      '/orders',
      '/refunds',
      ...(admin ? ['/postage'] : []),
      ...(admin ? ['/carriers'] : []),
      '/coupons',
      '/members',
      ...(admin ? ['/points', '/points-products', '/gifts'] : []),
      '/guides',
      '/redemptions',
      ...(admin ? ['/support'] : []),
      '/reviews',
      '/movements',
      ...(admin
        ? [
            '/branches',
            '/authority',
            '/storefront',
            '/navigation',
            '/microsite',
            '/official',
            '/materials',
            '/followers',
            '/enterprise',
            '/activities',
            '/plugins',
            '/benefits',
            '/privileges',
            '/distributors',
            '/trade',
            '/counter',
            '/payments',
            '/shop-codes',
            '/security',
          ]
        : []),
    ])
    assert.equal(as(full).permissions.includes('category:write'), admin)
    assert.equal(as(full).permissions.includes('carrier:manage'), admin)
    assert.ok(!as('pro200').permissions.includes('carrier:manage'))
    assert.equal(as(full).permissions.includes('order:cancel'), admin)
    assert.equal(as(full).permissions.includes('coupon:manage'), admin)
    assert.equal(as(full).permissions.includes('coupon:redeem'), !admin)
    assert.equal(as(full).permissions.includes('refund:review'), admin)
    assert.ok(!as('pro200').permissions.includes('refund:review'))
    assert.equal(as(full).permissions.includes('movement:receive'), !admin)
    const group = as(full).menus.find((m) => m.title === '订单管理')
    assert.deepEqual(group?.children, [
      { key: 'orders', title: admin ? '全部订单' : '本店订单', path: '/orders' },
      { key: 'refunds', title: admin ? '退款审核' : '本店售后', path: '/refunds' },
      ...(admin ? [{ key: 'postage', title: '邮费模板', path: '/postage' }] : []),
      ...(admin ? [{ key: 'carriers', title: '常用快递公司', path: '/carriers' }] : []),
    ])
  })

  test(scope + ' 演示身份可以逐个选取，只读与过期身份保留限制', () => {
    const choices = loginChoices(scope)
    assert.equal(choices[0].username, prefix + full)
    assert.equal(new Set(choices.map((a) => a.username)).size, users[scope].length)
    assert.deepEqual(as('read').permissions, ['product:read'])
    assert.deepEqual(paths('expired'), [])
    assert.deepEqual(as('expired').permissions, [])
    const allowed = new Set(paths(full))
    for (const account of choices) {
      const { menus } = profile(scope, account.username)
      const leaves = links(menus)
      assert.ok(
        leaves.every((m) => m.path && allowed.has(m.path)),
        account.username,
      )
      assert.equal(new Set(leaves.map((m) => m.path)).size, leaves.length)
    }
  })
}

test('手工增补只开放查看，收回订单入口联动关闭操作，收回改价仍保留接单', () => {
  const extra = profile('admin', 'suchuan.extra')
  assert.equal(extra.plan, 'Plus')
  assert.ok(links(extra.menus).some((m) => m.path === '/orders'))
  assert.deepEqual(
    extra.permissions.filter((p) => p.startsWith('order:')),
    ['order:read'],
  )
  const limited = profile('admin', 'suchuan.limited')
  assert.ok(!limited.menus.some((m) => m.title === '订单管理'))
  assert.ok(!limited.permissions.some((p) => p.startsWith('order:')))
  assert.ok(limited.permissions.includes('movement:create'))
  const branch = profile('subbranch', 'jinhua.limited')
  assert.ok(links(branch.menus).some((m) => m.path === '/orders'))
  assert.ok(branch.permissions.includes('order:write'))
  assert.ok(!branch.permissions.includes('order:price'))
})

test('同权冲突时收回优先，手工增补不能绕过身份、只读角色和服务有效期', () => {
  const base = { plan: 'Ultra', role: '店长' } as const
  const branch = resolveAccess('subbranch', {
    ...base,
    grants: [
      'order:cancel',
      'product:erp',
      'product:authorize',
      'product:import',
      'product:recycle',
      'order:price',
    ],
    revocations: ['order:price'],
  })
  assert.deepEqual(
    branch.permissions.filter((p) => p.startsWith('order:')),
    ['order:read', 'order:write'],
  )
  assert.deepEqual(
    branch.permissions.filter((p) => p.startsWith('product:')),
    ['product:read', 'product:write'],
  )
  assert.ok(
    !resolveAccess('admin', { ...base, grants: ['movement:receive'] }).permissions.includes(
      'movement:receive',
    ),
  )
  const read = resolveAccess('admin', {
    ...base,
    role: '只读',
    grants: ['order:write', 'movement:create'],
  })
  assert.ok(!read.permissions.includes('order:write'))
  assert.ok(!read.permissions.includes('movement:create'))
  assert.deepEqual(resolveAccess('admin', { ...base, plan: '已过期', grants: ['order:read'] }), {
    menus: [],
    permissions: [],
  })
})

test('逐个身份对照登录、刷新、工作台待办和对应菜单的实际接口权限', async () => {
  const storage = new MemoryStorage()
  for (const scope of ['admin', 'subbranch'] as const) {
    let token = ''
    const api = createMockApi(scope, () => token, storage)
    for (const { username, password, plan } of loginChoices(scope)) {
      if (plan === '已过期') {
        await assert.rejects(api.login(username, password), { status: 403 })
        continue
      }
      const result = await api.login(username, password)
      token = result.token
      const current = await api.me()
      assert.deepEqual(result.profile, current, username)
      const allowed = new Set(links(current.menus).map((m) => m.path))
      const { todos } = await api.dashboard()
      assert.ok(
        todos.every((todo) => allowed.has(todo.path.split('?')[0])),
        username,
      )
      const requests = {
        '/movements': () => api.movements(),
        '/gifts': () => api.gifts(),
        '/members': () => api.members(),
        '/points': () => api.memberPoints('demo-customer'),
        '/redemptions': () => api.redemptions(),
        '/support': () => api.support(),
        '/reviews': () => api.reviews(),
        '/guides': () => api.guides(),
        '/orders': () => api.orders(),
        '/refunds': () => api.refunds(),
        '/coupons': () => api.couponRecords(),
        '/erp': () => api.erpProducts('cloud'),
        '/recycle': () => api.recycledProducts(),
      }
      for (const [path, load] of Object.entries(requests)) {
        if (allowed.has(path)) await load()
        else await assert.rejects(load(), { status: 403 }, username + path)
      }
      await api.logout()
    }
  }
})
