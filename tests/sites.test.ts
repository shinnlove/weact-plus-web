import assert from 'node:assert/strict'
import test from 'node:test'
import {
  articleTarget,
  assignProduct,
  clearNav,
  clone,
  entry,
  initialSites,
  newDist,
  putDist,
  putNav,
} from '../apps/admin/src/pages/sites/siteRules'

test('微站只允许同类型的第二级导航，挂图文后须先清空再删除', () => {
  const db = initialSites()
  const add = (parent: string, type = 1) => putNav(db, entry('服务', type, 0, '', parent))
  assert.throws(() => add('brand', 5), /上级/)
  assert.throws(() => add('season', 2), /上级/)
  assert.throws(() => articleTarget(db, 'brand'), /没有下级/)
  assert.throws(() => clearNav(db, 'brand', true), /二级导航/)
  add('brand')
  const id = db.nav.at(-1)!.id
  assert.ok(id)
  assert.throws(() => add(id), /上级/)
  articleTarget(db, id)
  db.stories[id] = { title: '说明', blocks: [] }
  assert.throws(() => clearNav(db, id, true), /请先移走/)
  clearNav(db, id, false)
  assert.equal(db.stories[id], undefined)
  assert.ok(db.nav.some((n) => n.id === id))
  clearNav(db, id, true)
  assert.equal(
    db.nav.some((n) => n.id === id),
    false,
  )
})

test('编辑导航不能改类型、注入商品或将链接写成脚本', () => {
  const db = initialSites()
  const brand = clone(db.nav[0])
  assert.throws(() => putNav(db, { ...brand, type: 2 }), /类别/)
  assert.throws(() => putNav(db, { ...entry('外链', 3), url: 'javascript:alert(1)' }), /超链接/)
  putNav(db, { ...brand, products: ['new'] })
  assert.deepEqual(db.nav[0].products, [])
})

test('分销目录校验 70% 总比例、小数精度、SN 范围，修改配置不改商品归属', () => {
  const db = initialSites()
  const row = {
    ...newDist(),
    name: '围巾',
    image: 'SC-26103',
    rates: [33.33, 30.01, 5.66, 1],
    visibility: -1,
    sn: 'Aa120xy',
  }
  assert.throws(() => putDist(db, { ...row, sn: '含汉字' }), /SN/)
  assert.throws(() => putDist(db, { ...row, rates: [33.33, 30.01, 5.66, 1.01] }), /70/)
  assert.throws(() => putDist(db, { ...row, rates: [1.123, 0, 0, 0] }), /非负数/)
  putDist(db, row)
  const current = db.channels.at(-1)!
  assert.equal(current.sn, row.sn)
  putDist(db, { ...current, visibility: 0, products: ['SC-26103'] })
  assert.equal(current.sn, '')
  assert.deepEqual(current.products, [])
})

test('解绑须指定当前目录，同目录绑定幂等，不能跨目录抢占商品', () => {
  const db = initialSites()
  const pid = 'SC-26103'
  assignProduct(db, 'winter', pid, true)
  assert.equal(db.channels[0].products.filter((id) => id === pid).length, 1)
  assert.throws(() => assignProduct(db, 'knit', pid, true), /先移除/)
  assert.throws(() => assignProduct(db, 'knit', pid, false), /已不属于/)
  assignProduct(db, 'winter', pid, false)
  assignProduct(db, 'knit', pid, true)
  assert.ok(db.channels[1].products.includes(pid))
  assert.ok(!db.channels[0].products.includes(pid))
})
