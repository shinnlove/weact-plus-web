import test from 'node:test'
import assert from 'node:assert/strict'
import { MemoryStorage } from './memory'
import { createMockApi } from '../packages/mocks/src/engine'
import {
  officeTransaction,
  simulateOpenScan,
  cancelOpenScan,
  type DemoSubmission,
  type DemoGrant,
  type DemoPermission,
} from '../packages/mocks/src'

const account = { appId: 'wx_demo_suchuan', original: 'gh_demo_suchuan' }
type Snapshot = {
  binding: typeof account & { configured: boolean }
  authTime: string
  authorization?: DemoGrant
  pendingAuthorization?: DemoSubmission
}

async function mockOffice() {
  const storage = new MemoryStorage()
  const api = createMockApi('admin', () => '', storage)
  const { token } = await api.login('suchuan.ops', 'weact123')
  const limited = await api.login('suchuan.plus', 'weact123')
  const seed = (): Snapshot => ({
    binding: { ...account, configured: false },
    authTime: '旧版仅保存时间',
  })
  const read = () => officeTransaction(storage, token, 'official', seed)
  const save = (revision: string, apply: (draft: Snapshot) => void, actor = token) =>
    officeTransaction(storage, actor, 'official', seed, { revision, apply })
  const submit = (
    revision: string,
    permissions: DemoPermission[],
    scan = simulateOpenScan(account, true),
    actor = token,
  ) =>
    save(
      revision,
      (s) => {
        s.pendingAuthorization = { scan, permissions }
      },
      actor,
    )
  return { read, save, submit, limited: limited.token }
}

test('旧授权时间不会推定权限，重新授权以本次选择替换，未手动绑定也能演示', async () => {
  const { read, submit } = await mockOffice()
  const old = await read()
  assert.equal(old.data.authorization, undefined)
  const scan = simulateOpenScan(account, true)
  const first = await submit(old.revision, ['users', 'messages'], scan)
  assert.deepEqual(first.data.authorization, { ...account, permissions: ['messages', 'users'] })
  assert.notEqual(first.data.authTime, old.data.authTime)
  assert.ok(!('pendingAuthorization' in first.data))
  assert.equal(first.data.binding.configured, false)
  await assert.rejects(submit(first.revision, ['materials'], scan), /失效/)
  const second = await submit(first.revision, ['users', 'materials'])
  assert.deepEqual(second.data.authorization?.permissions, ['users', 'materials'])
  await assert.rejects(submit(first.revision, ['messages']), /其他窗口/)
  assert.deepEqual(await read(), second)
})

test('授权校验拒绝非管理员、取消扫码、跨公众号及无效权限，失败不覆盖原结果', async () => {
  const { read, save, submit, limited } = await mockOffice()
  const first = await submit((await read()).revision, ['menu'])
  const version = first.revision
  assert.throws(() => simulateOpenScan(account, false), /管理员/)
  const scan = simulateOpenScan(account, true)
  cancelOpenScan(scan)
  await assert.rejects(submit(version, ['messages'], scan), /失效/)
  await assert.rejects(submit(version, ['messages'], { ...account }), /失效/)
  await assert.rejects(
    submit(version, ['messages'], simulateOpenScan({ ...account, appId: 'other' }, true)),
    /不匹配/,
  )
  await assert.rejects(submit(version, ['messages'], undefined, limited), /权限/)
  await assert.rejects(submit(version, []), /请选择/)
  await assert.rejects(submit(version, ['menu', 'menu']), /重复/)
  await assert.rejects(submit(version, ['pay' as DemoPermission]), /不可授权/)
  await assert.rejects(
    save(version, (s) => {
      s.authorization = { ...account, permissions: ['materials'] }
    }),
    /不能直接修改/,
  )
  await assert.rejects(
    save(version, (s) => {
      s.authTime = '篡改'
    }),
    /不能直接修改/,
  )
  assert.deepEqual(await read(), first)
})
