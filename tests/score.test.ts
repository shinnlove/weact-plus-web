import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import type { AxiosAdapter } from 'axios'
import { createClient, createMallClient, type ScoreDraft } from '@weact/api'
import { dispatch } from '../packages/mocks/src'
import { createMockApi } from '../packages/mocks/src/engine'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { checkProductExchange } from '../packages/mocks/src/productRules'
import { MemoryStorage } from './memory'

const pid = 'SC-26126'
const confirm = '/Home/ExchangeOrder/orderConfirm'
const rulePath = '/Admin/ScoreProductManageRequest/'
const skuId = pid + '-OT-M'
const contentType = 'application/x-www-form-urlencoded'

async function setup() {
  const storage = new MemoryStorage()
  const actor = createMockApi('admin', () => token, storage)
  let token = ''
  token = (await actor.login('suchuan.ops', 'weact123')).token
  const calls: { path: string; method: string; body: string; key?: string }[] = []
  function adapter(scope: 'admin' | 'wemall'): AxiosAdapter {
    return async (config) => {
      const method = config.method!.toUpperCase()
      const req = {
        method,
        path: config.url!,
        body: config.data,
        csrf: config.headers.get('X-CSRF-Token')?.toString(),
        idempotencyKey: config.headers.get('Idempotency-Key')?.toString(),
        authorization: config.headers.Authorization?.toString(),
        contentType: config.headers.get('Content-Type')?.toString(),
      }
      if (req.path.startsWith('/Home/') || req.path.startsWith('/Admin/')) {
        assert.equal(config.withCredentials, true)
        if (method === 'POST') {
          assert.equal(req.csrf, 'mock-csrf-' + scope)
          assert.ok(req.contentType?.startsWith(contentType))
        }
        calls.push({ path: req.path, method, body: req.body, key: req.idempotencyKey })
      }
      const packet = await dispatch(scope, req, storage)
      if (packet.status >= 400)
        throw Object.assign(new Error((packet.data as { message: string }).message), {
          status: packet.status,
        })
      return { ...packet, config, headers: {}, statusText: 'OK' }
    }
  }
  const admin = createClient('admin', { token: () => token, expired() {}, adapter: adapter('admin') })
  const mall = createMallClient({ token: () => 'wemall-demo', adapter: adapter('wemall') })
  const { snapshot, persist } = sharedLedger(storage)
  const storageRow = async () => (await admin.score.storage(pid)).skulist.find((x) => x.skuId === skuId)!
  const stock = (store: string) =>
    snapshot()
      .catalog.find((p) => p.id === pid)!
      .byStore[store].find((a) => a.id === skuId)!
  const rule = async () => (await admin.score.storage(pid)).scorearealist[0]
  const draft = async (): Promise<ScoreDraft> => {
    const { rule_id, score_amount, member_level } = await mall.score.detail(pid, 1)
    return {
      key: 'score_1',
      line: { product_id: pid, skuId, rule_id, member_level, score_amount, amount: 1 },
      sendType: 1,
      receiveName: '顾客小禾',
      receiveCellphone: '13900000001',
    }
  }
  return { admin, mall, token, calls, storage, snapshot, persist, storageRow, stock, rule, draft }
}

test('积分商城 Admin 改档、Home 同规格 2 件、总部扣库、重复提交及演示取消回滚', async () => {
  const { admin, mall, calls, stock, storageRow, rule, draft } = await setup()
  const before = ['jinhua', 'online', 'cloud'].map((id) => stock(id).stock)
  const { rule_id } = await rule()
  assert.match(rule_id, /^[a-z0-9]{32}$/)
  const old = await draft()
  await admin.score.change({ rule_id, score_amount: 120, is_use: 1 })
  assert.deepEqual(Object.fromEntries(new URLSearchParams(calls.at(-1)!.body)), {
    rule_id,
    score_amount: '120',
    is_use: '1',
  })
  await assert.rejects(mall.score.confirm(old), { code: 10004 })
  const offers = await mall.score.offers(1)
  assert.equal(offers.nextstart, 2)
  assert.equal(offers.data.prolist.find((p) => p.rule_id === rule_id)?.score_amount, 120)
  const next = await draft()
  next.line.amount = 2
  const order = await mall.score.confirm(next)
  assert.equal(order.score_pay, 240)
  const request = calls.at(-1)!
  assert.deepEqual([request.path, request.method, request.key], [confirm, 'POST', 'score_1'])
  assert.deepEqual(Object.fromEntries(new URLSearchParams(request.body)), {
    shoppingListJson: JSON.stringify([
      { product_id: pid, skuId, rule_id, member_level: 1, score_amount: 120, amount: 2 },
    ]),
    sendType: '1',
    receiveName: '顾客小禾',
    receiveCellphone: '13900000001',
  })
  assert.deepEqual(await mall.score.confirm(next), order)
  await assert.rejects(mall.score.confirm(old), { code: 10001 })
  assert.deepEqual(
    ['jinhua', 'online', 'cloud'].map((id) => stock(id).stock),
    [before[0], before[1], before[2] - 2],
  )
  assert.equal(stock('cloud').sold, 2)
  assert.equal((await mall.memberCenter()).member.points, 60)
  assert.equal((await storageRow()).score_sell_amount, 2)
  assert.equal((await mall.redemptions())[0].amount, 2)
  assert.equal((await admin.redemptions())[0].storeId, 'cloud')
  await mall.actOnRedemption(order.oid, { version: 1, type: 'cancel', reason: '演示撤回' })
  await assert.rejects(
    mall.actOnRedemption(order.oid, { version: 1, type: 'cancel', reason: '不能再退' }),
  )
  assert.equal((await mall.memberCenter()).member.points, 300)
  assert.equal((await mall.redemptions())[0].status, 'cancelled')
  assert.equal((await storageRow()).score_sell_amount, 0)
  assert.equal(stock('cloud').sold, 0)
  assert.deepEqual(
    ['jinhua', 'online', 'cloud'].map((id) => stock(id).stock),
    before,
  )
  assert.deepEqual(await mall.score.confirm(next), order)
})

test('会员等级是下限，规则禁用、软删重启、库存不足、外来 SKU 和越界积分不扣库', async () => {
  const { admin, mall, draft, rule, snapshot, persist, stock } = await setup()
  const input = await draft()
  const second = await mall.score.detail(pid, 2)
  await assert.rejects(
    mall.score.confirm({
      ...input,
      line: {
        ...input.line,
        member_level: 2,
        rule_id: second.rule_id,
        score_amount: second.score_amount,
      },
    }),
    { code: 10002 },
  )
  for (const [change, code] of [
    [{ skuId: 'outside' }, 10004],
    [{ rule_id: 'other' }, 10004],
    [{ rule_id: '' }, 10001],
    [{ amount: 0 }, 10003],
    [{ amount: 999999999 }, 10003],
  ] as const)
    await assert.rejects(mall.score.confirm({ ...input, line: { ...input.line, ...change } }), { code })
  await assert.rejects(
    // @ts-expect-error 模拟客户端绕过等级控件后提交非法等级，验证服务端响应。
    mall.score.confirm({ ...input, line: { ...input.line, member_level: 0 } }),
    { code: 10003 },
  )
  const { rule_id } = await rule()
  await assert.rejects(admin.score.change({ rule_id, score_amount: 0, is_use: 1 }), { code: 10003 })
  await admin.score.change({ rule_id, score_amount: 0, is_use: 0 })
  await assert.rejects(mall.score.confirm(input), { code: 10004 })
  await admin.scoreShelf('deleteRules', [pid])
  assert.equal((await admin.score.storage(pid)).scorearealist.length, 0)
  await assert.rejects(admin.score.change({ rule_id, score_amount: 200, is_use: 1 }), { code: 10004 })
  const saved = await admin.score.save({
    product_id: pid,
    member_level: 1,
    score_amount: 200,
    is_use: 1,
  })
  assert.equal(saved.rule_id, rule_id)
  const db = snapshot()
  db.members!.records[0].level = 2
  db.catalog.find((p) => p.id === pid)!.byStore.cloud.find((s) => s.id === skuId)!.stock = 0
  persist(db)
  await assert.rejects(mall.score.confirm(input), { code: 10010 })
  assert.equal((await mall.memberCenter()).member.points, 300)
  assert.equal(stock('cloud').stock, 0)
  assert.equal((await mall.redemptions()).length, 0)
  db.catalog.find((p) => p.id === pid)!.byStore.cloud.find((s) => s.id === skuId)!.stock = 1
  persist(db)
  await mall.score.confirm(input)
  assert.equal(stock('cloud').stock, 0)
})

test('地址仅使用本人 ID，覆盖所有积分 HTTP 动作，禁止未备货签收及改号重发', async () => {
  const { admin, mall, draft, calls } = await setup()
  const { line } = await draft()
  const express: ScoreDraft = { key: 'exp', line, sendType: 0, deliveryId: '' }
  await assert.rejects(mall.score.confirm(express), { code: 10006 })
  await assert.rejects(mall.score.confirm({ ...express, deliveryId: 'other' }), { code: 10004 })
  const [saved] = await mall.createAddress({
    receiver: '示例',
    phone: '13900000001',
    province: '浙江省',
    city: '金华市',
    district: '示例区',
    detail: '样本路1号',
    isDefault: true,
  })
  const { oid } = await mall.score.confirm({ ...express, deliveryId: saved.id })
  assert.deepEqual(
    [...new URLSearchParams(calls.at(-1)!.body).keys()],
    ['shoppingListJson', 'sendType', 'deliveryId'],
  )
  await assert.rejects(mall.score.sign(oid), { code: 10003 })
  await assert.rejects(admin.score.deliver(oid), { code: 10006 })
  await admin.score.deliver(oid, 'SF123456')
  await admin.score.deliver(oid, 'SF123456')
  await assert.rejects(admin.score.deliver(oid, 'SF123457'), { code: 10006 })
  const [order] = await admin.redemptions()
  assert.equal(order.address, '浙江省金华市示例区样本路1号')
  assert.equal(order.trackingNo, 'SF123456')
  await mall.score.sign(oid)
  await mall.score.sign(oid)
  assert.equal((await mall.redemptions())[0].status, 'completed')
  const rule = await admin.score.save({
    product_id: 'SC-26115',
    member_level: 1,
    score_amount: 100,
    is_use: 1,
  })
  await admin.score.change({ rule_id: rule.rule_id, score_amount: 200, is_use: 1 })
  assert.ok(!(await mall.score.offers(1)).data.prolist.some((p) => p.product_id === 'SC-26115'))
  const newRecord = await admin.score.storage('SC-26115')
  assert.deepEqual(newRecord.scorearealist, [
    { rule_id: rule.rule_id, member_level: 1, is_use: 1, score_amount: 200 },
  ])
  assert.deepEqual(newRecord.skulist, newRecord.detaillist)
  const paths = parse(readFileSync('contracts/score-exchange.yaml', 'utf8')).paths
  const expected = Object.entries(paths).flatMap(([path, value]) =>
    Object.keys(value as object).map((m) => m.toUpperCase() + ' ' + path),
  )
  assert.deepEqual(
    [...new Set(calls.map((c) => c.method + ' ' + c.path.split('?')[0]))].sort(),
    expected.sort(),
  )
})

test('积分商城核查请求来源、表单与 JSON 单行边界', async () => {
  const { storage, token, draft } = await setup()
  const { line } = await draft()
  const request = {
    method: 'POST',
    path: confirm,
    csrf: 'mock-csrf-wemall',
    contentType,
    authorization: 'Bearer wemall-demo',
    idempotencyKey: 'probe',
  }
  assert.equal((await dispatch('wemall', { ...request, csrf: '' }, storage)).status, 403)
  assert.equal(
    (await dispatch('wemall', { ...request, contentType: 'application/json' }, storage)).status,
    415,
  )
  assert.equal(
    (await dispatch('wemall', { ...request, path: rulePath + 'saveRule' }, storage)).status,
    403,
  )
  assert.equal(
    (
      await dispatch(
        'admin',
        { ...request, authorization: 'Bearer ' + token, csrf: 'mock-csrf-admin' },
        storage,
      )
    ).status,
    403,
  )
  for (const shoppingListJson of ['{}', '[{', JSON.stringify([line, line])]) {
    const body = new URLSearchParams({
      shoppingListJson,
      sendType: '1',
      receiveName: '示例',
      receiveCellphone: '13900000001',
    }).toString()
    const response = await dispatch('wemall', { ...request, body }, storage)
    assert.equal(response.status, 200)
    assert.equal((response.data as { errCode: number }).errCode, 10001)
  }
})

test('积分规则九位数和普通编辑兼容，返分与库存校验保持原界限', async () => {
  const { admin, rule, snapshot } = await setup()
  const { rule_id } = await rule()
  await admin.score.change({ rule_id, score_amount: 999999999, is_use: 1 })
  const product = snapshot().catalog.find((p) => p.id === pid)!
  assert.doesNotThrow(() =>
    checkProductExchange(
      { exchangeEnabled: product.exchangeEnabled, exchangeRules: product.exchangeRules } as Parameters<
        typeof checkProductExchange
      >[0],
      true,
      product,
    ),
  )
})

test('相同请求并发只扣一次，停用会员重放同一请求可核对结果，不能另开新单', async () => {
  const { mall, draft, stock, snapshot, persist } = await setup()
  const data = await draft()
  const [one, two] = await Promise.all([mall.score.confirm(data), mall.score.confirm(data)])
  assert.deepEqual(one, two)
  const db = snapshot()
  db.members!.records[0].enabled = false
  persist(db)
  assert.deepEqual(await mall.score.confirm(data), one)
  await assert.rejects(mall.score.confirm({ ...data, key: 'other' }), { status: 403 })
  assert.equal((await mall.redemptions()).length, 1)
  assert.equal(stock('cloud').stock, 31)
})
