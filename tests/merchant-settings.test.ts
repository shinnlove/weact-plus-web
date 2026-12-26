import assert from 'node:assert/strict'
import test from 'node:test'
import type { AxiosAdapter } from 'axios'
import { merchantSettings, type PaymentStatus } from '../packages/api/src/merchantSettings'

const channel = (mode: 'SERVICE' | 'ORDINARY' | 'ALIPAY'): PaymentStatus => ({
  channel: mode === 'ALIPAY' ? 'ALIPAY' : 'WECHAT',
  mode,
  application: '••••0000',
  merchant: '••••1234',
  registered: true,
  manageable: true,
  enabled: false,
  blocked: false,
  revision: 0,
})

function setup(mode: 'SERVICE' | 'ORDINARY' = 'ORDINARY') {
  const session = {
    authenticated: true,
    role: 'MERCHANT',
    tenantId: 'tenant',
    userId: 'admin',
    csrfToken: 'first',
  }
  const rows = [channel(mode), channel('ALIPAY')]
  const writes: Array<Record<string, unknown>> = []
  const adapter: AxiosAdapter = async (config) => {
    assert.equal(config.baseURL, '')
    assert.equal(config.withCredentials, true)
    const reply = (data: unknown) => ({ data, status: 200, config, statusText: 'OK', headers: {} })
    if (config.url === '/auth/status') return reply({ ...session })
    if (config.url === '/Admin/PaymentSettings/index') return reply(rows)
    assert.equal(config.method, 'post')
    assert.equal(config.headers.get('X-CSRF-Token'), session.csrfToken)
    const input = JSON.parse(config.data)
    writes.push(input)
    const row = rows.find((r) => r.channel === input.channel)!
    assert.ok(['/Admin/PaymentSettings/save', '/Admin/PaymentSettings/switch'].includes(config.url!))
    return reply({ ...row, revision: input.revision + 1, enabled: input.enabled === true })
  }
  return { api: merchantSettings({ adapter, token: () => '' }), session, rows, writes }
}

const materials = {
  appId: '  app ',
  merchantId: ' 1234',
  privateKey: 'synthetic key',
  certificate: 'synthetic certificate',
  apiV3Key: 'synthetic sample',
}

test('同源请求逐次读取 CSRF，保存和启停分别传递原修订号，启停不重发密钥', async () => {
  const { api, session, writes } = setup()
  const [wx, ali] = await api.read()
  session.csrfToken = 'new'
  const created = await api.save(wx, materials)
  assert.equal(created.enabled, false)
  session.csrfToken = 'next'
  const enabled = await api.change(created)
  assert.equal(enabled.enabled, true)
  await api.change(enabled)
  await api.save(ali, materials)
  assert.deepEqual(writes[0], {
    ...materials,
    channel: 'WECHAT',
    revision: 0,
    appId: 'app',
    merchantId: '1234',
  })
  assert.deepEqual(writes[1], { channel: 'WECHAT', revision: 1, enabled: true })
  assert.deepEqual(writes[2], { channel: 'WECHAT', revision: 2, enabled: false })
  assert.deepEqual(writes[3], {
    channel: 'ALIPAY',
    revision: 0,
    appId: 'app',
    merchantId: '1234',
    privateKey: materials.privateKey,
    certificate: materials.certificate,
  })
})

test('微信特约商户不能传入服务商凭据', async () => {
  const { api, writes } = setup('SERVICE')
  const [wx] = await api.read()
  await api.save(wx, materials)
  assert.deepEqual(writes, [{ channel: 'WECHAT', revision: 0, appId: 'app', merchantId: '1234' }])
})

test('更换企业、账号或角色以及缺少 CSRF 时均不上传资料', async () => {
  for (const change of [
    { tenantId: 'other' },
    { userId: 'new' },
    { role: 'BRANCH' },
    { csrfToken: '' },
  ]) {
    const { api, session, writes } = setup()
    const [wx] = await api.read()
    Object.assign(session, change)
    await assert.rejects(api.save(wx, materials))
    assert.equal(writes.length, 0)
  }
})

test('状态数组不完整、渠道顺序错误或修订异常时停止编辑', async () => {
  const { api, rows } = setup()
  rows.reverse()
  await assert.rejects(api.read())
  rows.reverse()
  rows[0].revision = -1
  await assert.rejects(api.read())
  rows.pop()
  await assert.rejects(api.read())
})
