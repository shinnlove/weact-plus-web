import assert from 'node:assert/strict'
import test from 'node:test'
import type { SupportDraft } from '@weact/api'
import { seedLedger } from '../packages/mocks/src/fixtures'
import { resolveAccess } from '../packages/mocks/src/access'
import { createMockApi } from '../packages/mocks/src/engine'
import {
  support,
  askSupport,
  followSupport,
  customerSupport,
  actOnSupport,
  createReply,
  savedReplies,
  updateReply,
  removeReply,
} from '../packages/mocks/src/support'
import { MemoryStorage } from './memory'

const owner = 'demo-customer'
const draft: SupportDraft = {
  storeId: 'jinhua',
  title: ' 大衣尺码 ',
  category: '商品咨询',
  urgent: true,
  content: ' M 码肩宽多少？ ',
}
const fail = (fn: () => unknown, status: number) => assert.throws(fn, { status })
test('客服会话由服务端确认身份，隔离顾客和门店来源，详情保留完整时间线', () => {
  const db = seedLedger()
  const created = askSupport(db, owner, draft)
  assert.equal(created.title, '大衣尺码')
  assert.equal(created.messages[0].content, 'M 码肩宽多少？')
  assert.equal(created.storeName, '浙江金华店')
  assert.ok(!('owner' in created))
  assert.equal(created.customer, '顾**')
  created.messages.length = 0
  assert.equal(customerSupport(db, owner)[0].messages.length, 1)
  assert.ok(!customerSupport(db, 'M1002').some((t) => t.id === created.id))
  fail(() => followSupport(db, 'M1002', created.id, { version: 1, content: '他人追问' }), 404)
  fail(() => actOnSupport(db, created.id, { version: 1, type: 'resolve' }), 409)
  const reply = actOnSupport(db, created.id, { version: 1, type: 'reply', content: '肩宽 42 厘米。' })
  assert.equal(reply.status, 'replied')
  fail(() => actOnSupport(db, created.id, { version: 1, type: 'reply', content: '并发覆盖' }), 409)
  fail(() => followSupport(db, owner, created.id, { version: 1, content: '旧版本' }), 409)
  const done = actOnSupport(db, created.id, { version: 2, type: 'resolve' })
  assert.equal(done.status, 'resolved')
  fail(() => actOnSupport(db, created.id, { version: 3, type: 'reply', content: '强行回复' }), 409)
  const opened = followSupport(db, owner, created.id, { version: 3, content: '其他尺码呢？' })
  assert.equal(opened.status, 'pending')
  for (let version = 4; version <= 8; version++) {
    actOnSupport(db, created.id, { type: 'reply', version, content: '补充说明 ' + version })
  }
  const current = customerSupport(db, owner)[0]
  assert.deepEqual(current, support(db)[0])
  assert.equal(current.messages.length, 9)
  assert.deepEqual(
    current.messages.slice(0, 4).map((m) => m.role),
    ['customer', 'service', 'system', 'customer'],
  )
  assert.equal(current.messages.at(-1)?.content, '补充说明 8')
})
test('客服表单拒绝空白、越界、伪造身份、额外字段和错误来源', () => {
  const db = seedLedger()
  const initial = support(db)
  for (const patch of [
    { title: '' },
    { title: '字'.repeat(51) },
    { content: '    ' },
    { content: 'a'.repeat(501) },
    { storeId: 'cloud' },
    { urgent: 1 },
    { category: '无效分类' },
    { owner: 'M1002' },
    { status: 'resolved' },
  ]) {
    fail(() => askSupport(db, owner, { ...draft, ...patch } as SupportDraft), 400)
  }
  fail(() => followSupport(db, owner, 'CS1001', { version: 2, content: '  ' }), 400)
  fail(() => actOnSupport(db, 'CS1001', { version: 2, type: 'reply', content: 'x'.repeat(501) }), 400)
  assert.deepEqual(support(db), initial)
})
test('快捷回复关键词去重、编辑和删除校验版本，发送后不随模板变更', () => {
  const db = seedLedger()
  const row = createReply(db, { keyword: ' Care ', content: '独立冷水洗' })
  fail(() => createReply(db, { keyword: 'care', content: '重复' }), 409)
  fail(() => updateReply(db, row.id, { version: 1, keyword: '尺码建议', content: '重复' }), 409)
  const sent = actOnSupport(db, 'CS1002', { version: 1, type: 'reply', content: row.content })
  const edited = updateReply(db, row.id, { version: 1, keyword: '洗护', content: '不可烘干' })
  fail(() => updateReply(db, row.id, { version: 1, keyword: '洗护', content: '过期文本' }), 409)
  fail(() => removeReply(db, row.id, 1), 409)
  removeReply(db, row.id, edited.version)
  fail(() => removeReply(db, row.id, edited.version), 404)
  assert.ok(!savedReplies(db).some((r) => r.id === row.id))
  assert.deepEqual(
    support(db).find((r) => r.id === sent.id),
    sent,
  )
})
test('客服权限只开放品牌后台，收回读取同时收回关联写权限', async () => {
  for (const scope of ['admin', 'subbranch'] as const) {
    const perms = resolveAccess(scope, {
      plan: 'Ultra',
      role: '品牌运营',
      grants: ['support:reply', 'support:templates'],
      revocations: scope === 'admin' ? ['support:read'] : [],
    }).permissions
    assert.ok(!perms.some((p) => p.startsWith('support:')))
    let token = ''
    const api = createMockApi(scope, () => token, new MemoryStorage())
    token = (await api.login(scope === 'admin' ? 'suchuan.pro200' : 'jinhua.chen', 'weact123')).token
    if (scope === 'admin') assert.ok((await api.savedReplies()).length > 0)
    else await assert.rejects(api.savedReplies(), { status: 403 })
    await assert.rejects(
      api.actOnSupport('CS1002', { type: 'reply', version: 1, content: '违规回复' }),
      { status: 403 },
    )
    await assert.rejects(api.createReply({ keyword: '新建', content: '内容' }), { status: 403 })
    await assert.rejects(api.updateReply('QR1001', { version: 1, keyword: '编辑', content: '内容' }), {
      status: 403,
    })
    await assert.rejects(api.removeReply('QR1001', 1), { status: 403 })
  }
})
