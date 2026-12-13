import test from 'node:test'
import assert from 'node:assert/strict'
import { links, visibleMenu } from '../packages/ui/src/navigation'

test('只挂载本应用路由，保留三级菜单、空数组叶节点和服务端排序', () => {
  const menu = visibleMenu(
    [
      {
        key: 'hidden',
        title: '空组',
        children: [{ key: 'transfer', title: '区域调拨', path: '/transfer' }],
      },
      {
        key: 'catalog',
        title: '商品管理',
        children: [
          {
            key: 'stock',
            title: '云库库存',
            children: [{ key: 'allocate', title: '分拨', path: '/allocate', children: [] }],
          },
        ],
      },
      { key: 'work', title: '工作台', path: '/dashboard' },
    ],
    new Set(['/dashboard', '/allocate']),
  )
  assert.equal(menu.length, 2)
  assert.deepEqual(
    links(menu).map((m) => m.path),
    ['/allocate', '/dashboard'],
  )
})
