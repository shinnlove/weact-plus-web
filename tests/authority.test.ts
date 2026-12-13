import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import Ajv from 'ajv'
import { parse } from 'yaml'
import type { AxiosAdapter } from 'axios'
import { authorityClient } from '@weact/api'
import { dispatch, type MockScope } from '../packages/mocks/src'
import { createMockApi } from '../packages/mocks/src/engine'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { MemoryStorage } from './memory'

const contract = parse(readFileSync('contracts/authority.yaml', 'utf8'))
const ajv = new Ajv({ strict: false, coerceTypes: true })
function verify(schema: object, data: unknown) {
  const check = ajv.compile({ ...schema, components: contract.components })
  assert.ok(check(structuredClone(data)), ajv.errorsText(check.errors))
}
const root = '/Admin/SubbranchAuthorizeRequest/'

async function setup(username = 'suchuan.ops') {
  const storage = new MemoryStorage()
  const ledger = sharedLedger(storage)
  const { token } = await createMockApi('admin', () => '', storage).login(username, 'weact123')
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
        assert.equal(contentType, 'application/x-www-form-urlencoded')
        verify(
          op.requestBody.content[contentType!].schema,
          Object.fromEntries(new URLSearchParams(config.data)),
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
  const admin = authorityClient({ token: () => token, adapter: adapter('admin') })
  function post(
    op: string,
    body: string,
    csrf = 'mock-csrf-admin',
    contentType = 'application/x-www-form-urlencoded',
  ) {
    return dispatch(
      'admin',
      { method: 'POST', path: root + op, body, csrf, authorization: 'Bearer ' + token, contentType },
      storage,
    )
  }
  return { admin, ledger, seen, storage, post }
}
test('SubbranchAuthorityMysqlTest 账号唯一、分店唯一、账号更名与旧会话失效，列表无密码', async () => {
  const { admin, storage, seen, ledger } = await setup()
  const menu = await admin.services()
  assert.deepEqual(menu.menus, menu.servicenavlist)
  assert.ok(JSON.stringify(menu.menus).includes('subAuthorityView'))
  const rows = await admin.page(1, 'auth_account', '')
  assert.equal(rows.total, 3)
  assert.equal(JSON.stringify(rows).includes('secret'), false)
  const branch = createMockApi('subbranch', () => '', storage)
  const login = await branch.login('jinhua.chen', 'weact123')
  const old = createMockApi('subbranch', () => login.token, storage)
  const aid = rows.rows.find((r) => r.subbranch_id === 'jinhua')!.auth_id
  await admin.change([aid], 'off')
  await assert.rejects(old.me(), { status: 401 })
  await admin.change([aid], 'on')
  await assert.rejects(old.me(), { status: 401 })
  await admin.change([aid], 'delete')
  const sample = { cus: 'jinhua', aac: 'A Branch', apa: 'demo-branch-13', iop: 1 as const }
  const { auth_id } = await admin.save(sample)
  assert.ok(auth_id)
  await assert.rejects(admin.save(sample), { code: 10004 })
  await admin.change([rows.rows.find((r) => r.subbranch_id === 'shanghai')!.auth_id], 'delete')
  await assert.rejects(admin.save({ ...sample, cus: 'shanghai' }), { code: 10005 })
  const result = await admin.page(1, 'auth_account', 'A Branch')
  assert.equal(result.total, 1)
  assert.equal(JSON.stringify(result).includes('password'), false)
  assert.equal(JSON.stringify(ledger.snapshot()).includes(sample.apa), false)
  const credentials = await branch.login(sample.aac, sample.apa)
  assert.equal(credentials.profile.storeId, 'jinhua')
  await admin.save({ ...sample, aid: auth_id, aac: '改名', apa: '' })
  await assert.rejects(createMockApi('subbranch', () => credentials.token, storage).me(), {
    status: 401,
  })
  const renamed = await branch.login('改名', sample.apa)
  assert.equal(renamed.profile.username, '改名')
  assert.deepEqual(
    [...seen].sort(),
    [
      'session',
      'main',
      'read',
      'searchSubAuthority',
      'addAuthorityConfirm',
      'editAuthorityConfirm',
      'deleteAuthority',
      'isOpenAuthority',
    ].sort(),
  )
})
test('批量变更先验证全部编号，有一项越界则不提交，禁止不合规密码、非法排序与错误格式', async () => {
  const { admin, post } = await setup()
  const row = (await admin.page(1, 'subbranch_name', '金华')).rows[0]
  assert.equal(
    (await post('isOpenAuthority', 'rowdata=' + row.auth_id + ',unknown&type=off')).status,
    404,
  )
  assert.equal(
    (await post('isOpenAuthority', 'rowdata=' + Array(101).fill(row.auth_id).join(',') + '&type=off'))
      .status,
    400,
  )
  assert.equal((await post('isOpenAuthority', 'rowdata=' + row.auth_id + '&type=off', '')).status, 403)
  assert.equal((await post('read', 'sort=auth_password')).status, 400)
  assert.equal((await post('read', 'rows=101')).status, 400)
  assert.equal((await post('read', '{}', 'mock-csrf-admin', 'application/json')).status, 415)
  assert.equal(
    (
      await post(
        'editAuthorityConfirm',
        'aid=' + row.auth_id + '&aac=test&apa=' + encodeURIComponent('例'.repeat(25)),
      )
    ).status,
    400,
  )
  assert.deepEqual((await admin.page(1, 'subbranch_name', '金华')).rows[0], row)
})
test('平台套餐与分店授权操作分离，未授权账号不展示入口且直接请求被拒绝', async () => {
  for (const name of ['suchuan.plus', 'suchuan.read', 'suchuan.extra', 'suchuan.limited']) {
    const { admin, post } = await setup(name)
    const menu = JSON.stringify((await admin.services()).servicenavlist)
    assert.ok(!menu.includes('subAuthorityView'))
    assert.equal(menu.includes('orderView'), name === 'suchuan.extra')
    assert.equal((await post('read', 'page=1')).status, 403)
  }
})
