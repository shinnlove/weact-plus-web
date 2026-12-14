import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { createClient } from '@weact/api'
import { dispatch } from '../packages/mocks/src'
import { createMockApi } from '../packages/mocks/src/engine'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { memberCenter } from '../packages/mocks/src/members'
import { MemoryStorage } from './memory'

async function setup() {
  const storage = new MemoryStorage()
  const actor = createMockApi('admin', () => token, storage)
  let token = ''
  token = (await actor.login('suchuan.ops', 'weact123')).token
  const calls: string[] = []
  const api = createClient('admin', {
    token: () => token,
    expired: () => {},
    adapter: async (config) => {
      const req = {
        method: config.method!.toUpperCase(),
        path: config.url!,
        body: config.data,
        csrf: config.headers.get('X-CSRF-Token')?.toString(),
        authorization: config.headers.Authorization?.toString(),
        contentType: config.headers.get('Content-Type')?.toString(),
      }
      if (req.method === 'POST') {
        assert.equal(req.csrf, 'mock-csrf-admin')
        assert.match(req.contentType!, /^application\/x-www-form-urlencoded/)
        assert.ok(config.withCredentials)
        calls.push(req.path + '?' + decodeURIComponent(String(req.body)))
      }
      const reply = await dispatch('admin', req, storage)
      if (reply.status >= 400) throw Object.assign(new Error('请求失败'), { status: reply.status })
      return { ...reply, headers: {}, config, statusText: 'OK' }
    },
  })
  return { storage, api, calls, token, ...sharedLedger(storage) }
}
test('积分商城批量上下架独立于启用规则、现金陈列、库存，删除规则后上架应失败', async () => {
  const { api, calls, snapshot } = await setup()
  const ids = ['SC-26103', 'SC-26126']
  const product = () => snapshot().catalog.find((p) => p.id === ids[0])!
  const before = product()
  const offers = () =>
    memberCenter(snapshot(), 'demo-customer').exchangeOffers.filter((o) => ids.includes(o.productId))
  assert.ok(offers().length)
  await api.scoreShelf('remove', ids)
  assert.equal(offers().length, 0)
  assert.equal(product().score_onshelf_time, -1)
  assert.deepEqual(product().exchangeRules, before.exchangeRules)
  assert.deepEqual(product().byStore, before.byStore)
  assert.equal(product().active, before.active)
  await api.scoreShelf('publish', ids)
  assert.ok(offers().length)
  assert.ok(product().score_onshelf_time! > 0)
  await api.scoreShelf('remove', [ids[0]])
  assert.ok(offers().every((o) => o.productId === ids[1]))
  await api.scoreShelf('deleteRules', [ids[0]])
  assert.equal(product().exchangeEnabled, false)
  assert.equal(product().score_onshelf, 0)
  await assert.rejects(api.scoreShelf('publish', [ids[0]]), { code: 10004 })
  assert.deepEqual(calls, [
    '/Admin/ScoreExchangeRequest/removebatch?proidlist=SC-26103,SC-26126',
    '/Admin/ScoreExchangeRequest/onShelf?proid=SC-26103,SC-26126',
    '/Admin/ScoreExchangeRequest/removeProduct?proid=SC-26103',
    '/Admin/ScoreProductManageRequest/delProductExchangeRule?pidlist=SC-26103',
    '/Admin/ScoreExchangeRequest/onShelf?proid=SC-26103',
  ])
  const paths = parse(readFileSync('contracts/score-shelf.yaml', 'utf8')).paths
  assert.deepEqual(
    [...new Set(calls.map((c) => c.split('?')[0]))].sort(),
    Object.keys(paths)
      .filter((p) => paths[p].post)
      .sort(),
  )
})
test('积分上架遇到无规则商品整批回滚，校验商户、CSRF 和表单', async () => {
  const { api, storage, token, snapshot } = await setup()
  await api.scoreShelf('remove', ['SC-26103'])
  await assert.rejects(api.scoreShelf('publish', ['SC-26103', 'SC-26115']), { code: 10004 })
  assert.equal(snapshot().catalog.find((p) => p.id === 'SC-26103')!.score_onshelf, 0)
  const req = {
    path: '/Admin/ScoreExchangeRequest/onShelf',
    method: 'POST',
    body: 'proid=SC-26103',
    authorization: 'Bearer ' + token,
    contentType: 'application/x-www-form-urlencoded',
    csrf: 'mock-csrf-admin',
  }
  assert.equal((await dispatch('admin', { ...req, csrf: '' }, storage)).status, 403)
  assert.equal(
    (await dispatch('admin', { ...req, contentType: 'application/json' }, storage)).status,
    415,
  )
  assert.equal((await dispatch('admin', { ...req, body: 'product_id=SC-26103' }, storage)).status, 400)
  const guest = await createMockApi('admin', () => '', storage).login('suchuan.read', 'weact123')
  assert.equal(
    (await dispatch('admin', { ...req, authorization: 'Bearer ' + guest.token }, storage)).status,
    403,
  )
})
