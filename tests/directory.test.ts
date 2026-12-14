import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import Ajv from 'ajv'
import { parse } from 'yaml'
import type { AxiosAdapter } from 'axios'
import { directoryAdmin, directoryMall } from '@weact/api'
import { dispatch, type MockScope } from '../packages/mocks/src'
import { createMockApi } from '../packages/mocks/src/engine'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { MemoryStorage } from './memory'

const contract = parse(readFileSync('contracts/directory.yaml', 'utf8'))
const ajv = new Ajv({ strict: false, coerceTypes: true })
function verify(schema: object, data: unknown) {
  const check = ajv.compile({ ...schema, components: contract.components })
  assert.ok(check(structuredClone(data)), ajv.errorsText(check.errors))
}
const root = '/Admin/SubbranchRequest/'
const prefix = '/WeMall/Store/'
async function setup() {
  const storage = new MemoryStorage()
  const ledger = sharedLedger(storage)
  const { token } = await createMockApi('admin', () => '', storage).login('suchuan.ops', 'weact123')
  const seen = new Set<string>()
  function adapter(scope: MockScope): AxiosAdapter {
    return async (config) => {
      const method = config.method!,
        path = config.url!
      const op = contract.paths[path.split('?')[0]]?.[method]
      assert.ok(op, method + ' ' + path)
      assert.ok(config.withCredentials)
      const contentType = config.headers.get('Content-Type')?.toString().split(';')[0]
      const csrf = config.headers.get('X-CSRF-Token')?.toString()
      if (method === 'post') {
        assert.equal(csrf, 'mock-csrf-admin')
        const json = path.endsWith('SubbranchConfirm')
        assert.equal(contentType, json ? 'application/json' : 'application/x-www-form-urlencoded')
        verify(
          op.requestBody.content[contentType!].schema,
          json ? JSON.parse(config.data) : Object.fromEntries(new URLSearchParams(config.data)),
        )
      }
      const response = await dispatch(
        scope,
        {
          method,
          path,
          contentType,
          csrf,
          body: config.data,
          authorization: config.headers.Authorization?.toString(),
        },
        storage,
      )
      assert.equal(response.status, 200, JSON.stringify(response.data))
      verify(op.responses[200].content['application/json'].schema, response.data)
      seen.add(op.operationId)
      return { ...response, config, headers: {}, statusText: 'OK' }
    }
  }
  const admin = directoryAdmin({ token: () => token, adapter: adapter('admin') })
  const mall = directoryMall({ token: () => 'wemall-demo', adapter: adapter('wemall') })
  return { storage, ledger, token, admin, mall, seen }
}
const form = {
  sn: '示例门店',
  sc: 'E01',
  ct: '2',
  sm: '',
  sp: '',
  prov: '浙江省',
  city: '金华市',
  area: '婺城区',
  addr: '示例街 3 号',
  lngx: '',
  laty: '',
  sd: '示例简介',
  lop: 'sample.png',
  sip: 'sign.png',
}
test('AdminSubbranchController 表单分页及停复业、JSON 维护，StoreService 实体店查询', async () => {
  const { ledger, admin, mall, seen } = await setup()
  const catalog = ledger.snapshot().catalog
  const result = await admin.save(form)
  assert.ok('sid' in result && typeof result.sid === 'string')
  const sid = result.sid
  const rows = await admin.read(1, 'subbranch_code', 'E01')
  assert.equal(rows.total, 1)
  assert.equal(rows.rows[0].subbranch_id, sid)
  assert.equal(rows.rows[0].subbranch_type, 2)
  assert.deepEqual(ledger.snapshot().catalog, catalog)
  assert.deepEqual((await mall.detail('demo', sid)).guidelist, [])
  assert.deepEqual((await mall.detail('demo', sid)).productlist, [])
  assert.deepEqual(await admin.save({ ...form, addr: '新址', lngx: '121', laty: '30' }, sid), {
    status: 1,
  })
  assert.equal((await admin.read(1, 'subbranch_name', form.sn)).rows[0].longtitude, '121')
  assert.equal((await mall.detail('demo', sid)).store.subbranch_address, '新址')
  for (let i = 0; i < 2; i++)
    assert.deepEqual(await admin.close(sid, 1), { status: 1, closed_status: 1 })
  assert.equal((await mall.list('demo')).length, 3)
  await assert.rejects(mall.detail('demo', sid), { code: 10004 })
  await admin.close(sid, 0)
  assert.equal((await mall.list('demo')).length, 4)
  assert.deepEqual(
    [...seen].sort(),
    [
      'session',
      'addSubbranchConfirm',
      'editSubbranchConfirm',
      'readSubbranches',
      'closeSubbranch',
      'querySubbranch',
      'storeDetail',
    ].sort(),
  )
})
test('StoreService 区分浏览、定位与登录后导购，拒绝单坐标与越界，不跨企业显示', async () => {
  const { mall, storage } = await setup()
  const shops = await mall.list('demo')
  assert.equal(shops.length, 3)
  assert.ok(shops.every((s) => !('distance' in s) && s.subbranch_id !== 'online'))
  assert.deepEqual(await mall.list('demo', 2), shops.slice(2))
  assert.deepEqual(await mall.list('other'), [])
  await assert.rejects(mall.detail('other', 'jinhua'), { code: 10004 })
  await assert.rejects(mall.list('demo', 0, { longitude: 181, latitude: 31 }), { code: 10002 })
  const [first] = await mall.list('demo', 0, { longitude: 119.64, latitude: 29.08 })
  assert.equal(first.subbranch_id, 'jinhua')
  assert.ok(first.distance! < 1)
  const guest = (url: string) => dispatch('wemall', { method: 'GET', path: prefix + url }, storage)
  assert.equal(
    ((await guest('querySubbranch?eid=demo&latitude=29')).data as { errCode: number }).errCode,
    10002,
  )
  assert.equal((await guest('storeDetail?eid=demo')).status, 400)
  assert.deepEqual(
    ((await guest('storeDetail?eid=demo&sid=jinhua')).data as unknown as { data: { myguide: string[] } })
      .data.myguide,
    [],
  )
  assert.ok((await mall.detail('demo', 'jinhua')).myguide.length)
})
test('分店档案写权限、CSRF、媒体类型和无效图片均在 Mock 端检查', async () => {
  const { storage, token, admin } = await setup()
  const request = {
    method: 'POST',
    path: root + 'closeSubbranch',
    body: 'sid=jinhua&closed=1',
    csrf: 'mock-csrf-admin',
    contentType: 'application/x-www-form-urlencoded',
    authorization: 'Bearer ' + token,
  }
  const post = (changes: Partial<typeof request>) =>
    dispatch('admin', { ...request, ...changes }, storage)
  assert.equal((await post({ csrf: '' })).status, 403)
  assert.equal((await post({ contentType: 'application/json' })).status, 415)
  assert.equal((await post({ body: 'sid=jinhua&closed=2' })).status, 400)
  assert.equal((await post({ body: 'sid=other&closed=1' })).status, 404)
  assert.equal(
    (
      (await post({ path: root + 'subImgUpload', contentType: 'multipart/form-data' })).data as {
        errCode: number
      }
    ).errCode,
    10001,
  )
  assert.equal((await admin.read(1, 'subbranch_id', 'jinhua')).rows[0].closed_status, 0)
  const reader = await createMockApi('admin', () => '', storage).login('suchuan.read', 'weact123')
  assert.equal((await post({ authorization: 'Bearer ' + reader.token })).status, 403)
  const branch = await createMockApi('subbranch', () => '', storage).login('jinhua.chen', 'weact123')
  assert.equal(
    (
      await dispatch(
        'subbranch',
        { ...request, csrf: 'mock-csrf-subbranch', authorization: 'Bearer ' + branch.token },
        storage,
      )
    ).status,
    403,
  )
})

test('门店地址局部更新保留原编码，删除须没有导购、商品或订单且属于本企业', async () => {
  const { admin, mall, storage, token } = await setup()
  const inserted = await admin.save(form)
  assert.ok('sid' in inserted && typeof inserted.sid === 'string')
  const sid = inserted.sid
  const { sn, prov, city, area, sd } = form
  await admin.locate(sid, { sn, prov, city, area, sd, addr: '试验地址', lngx: '119.64', laty: '29.08' })
  const shop = (await admin.read(1, 'subbranch_id', sid)).rows[0]
  assert.equal(shop.subbranch_address, '试验地址')
  assert.equal(shop.subbranch_code, form.sc)
  assert.equal((await mall.detail('demo', sid)).store.subbranch_address, '试验地址')
  const remove = (id: string) =>
    dispatch(
      'admin',
      {
        method: 'POST',
        path: root + 'delSubbranch',
        body: new URLSearchParams({ sid: id }).toString(),
        csrf: 'mock-csrf-admin',
        contentType: 'application/x-www-form-urlencoded',
        authorization: 'Bearer ' + token,
      },
      storage,
    )
  assert.equal((await remove('jinhua')).status, 409)
  assert.deepEqual(await admin.remove(sid), { errCode: 0 })
  assert.equal((await remove(sid)).status, 404)
  assert.equal((await admin.read(1, 'subbranch_id', sid)).total, 0)
})
