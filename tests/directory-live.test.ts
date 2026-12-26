import test from 'node:test'
import assert from 'node:assert/strict'
import { storefrontLink } from '../apps/admin/src/pages/storefrontLink'
import { pointAt, tileAt } from '../apps/admin/src/pages/branchMap'

test('门店与导购扫码使用同一企业门店，重复出码稳定，不复制后台参数或会话', () => {
  const address = 'https://wemall.weact.test:8443/admin/?session=ignore#unsafe'
  const shop = new URL(storefrontLink(address, 't1', 'branch+2'))
  assert.equal(shop.origin, 'https://wemall.weact.test:8443')
  assert.equal(shop.pathname, '/shop/')
  assert.equal(shop.hash, '#/stores/branch%2B2')
  assert.deepEqual(Object.fromEntries(shop.searchParams), { eid: 't1', sid: 'branch+2' })
  const guide = storefrontLink(address, 't1', 'branch+2', '003/?x=&eid=t2')
  assert.equal(guide, storefrontLink(address, 't1', 'branch+2', '003/?x=&eid=t2'))
  const card = new URL(guide)
  assert.equal(card.hash, '#/guides')
  assert.deepEqual(Object.fromEntries(card.searchParams), {
    eid: 't1',
    sid: 'branch+2',
    gid: '003/?x=&eid=t2',
  })
  for (const invalid of ['', 'cloud', 'online', '-1'])
    assert.throws(() => storefrontLink(address, 't1', invalid, 'g'))
  assert.throws(() => storefrontLink('javascript:alert(1)', 't1', 'b1', 'g'))
})
test('高低缩放与跨日界线选点均保留正确经纬方向', () => {
  for (const zoom of [3, 10, 18]) {
    const center = tileAt(119.64, 29.08, zoom)
    const p = pointAt(center.x, center.y, zoom)
    assert.equal(p.longitude.toFixed(6), '119.640000')
    assert.equal(p.latitude.toFixed(6), '29.080000')
    const ne = pointAt(center.x + 100, center.y - 80, zoom)
    assert.ok(ne.longitude > 119.64 && ne.latitude > 29.08)
    assert.ok(pointAt(256 * 2 ** zoom + 1, center.y, zoom).longitude < 0)
  }
})
