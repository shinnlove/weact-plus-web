import test from 'node:test'
import assert from 'node:assert/strict'
import { demoAccount, login, request } from '../apps/admin/src/pages/platformDemo'

test('超级管理后台要求独立登录，退出后列表、详情及写入均不可用', async () => {
  const root = '/SuperAdmin/EnterpriseAuth/'
  const list = root + 'readEnterprise?page=1'
  const change = new URLSearchParams({ tenant: 'demo-shop', service: 'srv-0', enabled: 'false' })
  const denied = async () => {
    assert.deepEqual(await request('/auth/status'), { authenticated: false })
    await assert.rejects(request(list), { status: 401 })
    await assert.rejects(request(root + 'contracts?tenant=demo-shop'), { status: 401 })
    await assert.rejects(request(root + 'adjust', change), { status: 401 })
  }
  await denied()
  assert.throws(() => login('suchuan.owner', demoAccount.password), /账号或密码错误/)
  assert.throws(() => login(demoAccount.username, 'wrong'), /账号或密码错误/)
  await denied()
  login(demoAccount.username, demoAccount.password)
  assert.equal((await request<{ role: string }>('/auth/status')).role, 'PLATFORM')
  assert.ok((await request<{ total: number }>(list)).total > 0)
  await request('/auth/logout')
  await denied()
})
