import assert from 'node:assert/strict'
import test from 'node:test'
import type { CarrierSettings, Scope } from '@weact/api'
import { resolveAccess } from '../packages/mocks/src/access'
import { createMockApi } from '../packages/mocks/src/engine'
import { dispatch } from '../packages/mocks/src'
import { MemoryStorage } from './memory'

async function connect(storage: Storage, scope: Scope, username: string) {
  let token = ''
  const api = createMockApi(scope, () => token, storage)
  token = (await api.login(username, 'weact123')).token
  return api
}
test('总店 Ultra 维护，发货账号可读取，收回订单操作和跨后台增补都不能改名单', async () => {
  const db = new MemoryStorage()
  const settings = { version: 1, names: ['测试快递'] }
  for (const method of ['GET', 'PUT']) {
    const packet = await dispatch(
      'admin',
      { method, path: '/carriers', body: JSON.stringify(settings) },
      db,
    )
    assert.equal(packet.status, 401)
  }
  for (const [scope, username, readable] of [
    ['admin', 'suchuan.pro100', true],
    ['admin', 'suchuan.pro200', true],
    ['admin', 'suchuan.extra', false],
    ['admin', 'suchuan.limited', false],
    ['subbranch', 'jinhua.chen', true],
    ['subbranch', 'jinhua.plus', false],
  ] as const) {
    const api = await connect(db, scope, username)
    if (readable) assert.ok((await api.carriers()).names.includes('顺丰速运'))
    else await assert.rejects(api.carriers(), { status: 403 })
    await assert.rejects(api.updateCarriers(settings), { status: 403 })
  }
  const full = { plan: 'Ultra', role: '品牌运营' } as const
  for (const grant of [
    resolveAccess('admin', { ...full, revocations: ['order:read'] }),
    resolveAccess('admin', { ...full, revocations: ['order:write'] }),
    resolveAccess('admin', { ...full, role: '只读' }),
    resolveAccess('subbranch', { ...full, grants: ['carrier:manage'] }),
  ]) {
    assert.ok(!grant.permissions.includes('carrier:manage'))
    assert.ok(!grant.menus.flatMap((m) => m.children ?? []).some((m) => m.path === '/carriers'))
  }
})

test('公司列表整批校验、规范化去重、旧版本冲突和清空后恢复演示', async () => {
  const db = new MemoryStorage()
  const admin = await connect(db, 'admin', 'suchuan.ops')
  const branch = await connect(db, 'subbranch', 'jinhua.chen')
  const initial = await admin.carriers()
  assert.deepEqual(await branch.carriers(), initial)
  const old = { version: 1, names: [' EMS ', '顺丰速运'] }
  for (const invalid of [
    null,
    {},
    { ...old, version: 0 },
    { ...old, version: 1.1 },
    { ...old, storeId: 'jinhua' },
    ...[
      null,
      {},
      'x',
      [1],
      [' '],
      ['a\nb'],
      ['x'.repeat(31)],
      [' a ', 'Ａ'],
      ['EMS', 'ems'],
      Array.from({ length: 31 }, (_, i) => String(i)),
    ].map((names) => ({ version: 1, names })),
  ]) {
    await assert.rejects(admin.updateCarriers(invalid as CarrierSettings), { status: 400 })
  }
  assert.deepEqual(await admin.carriers(), initial)
  const updated = await admin.updateCarriers(old)
  assert.deepEqual(updated, { version: 2, names: ['EMS', '顺丰速运'] })
  assert.deepEqual(await admin.updateCarriers(updated), updated)
  await assert.rejects(admin.updateCarriers({ ...old, names: [] }), { status: 409 })
  assert.deepEqual(await branch.carriers(), updated)
  const saved = await admin.updateCarriers({ ...updated, names: [] })
  assert.deepEqual(saved, { version: 3, names: [] })
  assert.deepEqual(await branch.carriers(), saved)
  await admin.reset()
  assert.deepEqual(await branch.carriers(), initial)
})

test('公司更名、移除保留历史发货快照，修改物流可填任意新名称且不改运费', async () => {
  const db = new MemoryStorage()
  const admin = await connect(db, 'admin', 'suchuan.ops')
  const branch = await connect(db, 'subbranch', 'jinhua.chen')
  const order = await branch.actOnOrder('O-1001', { version: 1, type: 'accept' })
  const shipped = await branch.actOnOrder(order.id, {
    type: 'ship',
    version: order.version,
    carrier: '顺丰速运',
    trackingNo: 'SF000123',
  })
  await admin.updateCarriers({ version: 1, names: ['其他快递'] })
  assert.deepEqual(await branch.order(order.id), shipped)
  const changed = await admin.actOnOrder(order.id, {
    type: 'logistics',
    version: shipped.version,
    carrier: '同城配送',
    trackingNo: 'TC000123',
  })
  assert.deepEqual(changed.logistics, {
    carrier: '同城配送',
    trackingNo: 'TC000123',
    shippedAt: shipped.logistics?.shippedAt,
  })
  assert.equal(changed.freight, order.freight)
  assert.equal(changed.payable, order.payable)
  assert.ok(changed.history.some((item) => item.message.includes('顺丰速运')))
  assert.deepEqual((await admin.carriers()).names, ['其他快递'])
})
