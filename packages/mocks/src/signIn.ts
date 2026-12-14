import type { Scope } from '@weact/api'
import { derive } from './authority'
import { demoPassword } from './fixtures'
import { fail } from './productRules'
import { createMockApi } from './engine'

const secretKey = (account: string) => 'weact:demo:credential:admin:' + account
export function accountVersion(storage: Storage, name: string) {
  return storage.getItem(secretKey(name))
    ? (JSON.parse(storage.getItem(secretKey(name))!).salt as string)
    : ''
}
export async function matchesPassword(storage: Storage, account: string, password: string) {
  const stored = storage.getItem(secretKey(account))
  if (!stored) return password === demoPassword
  const { salt, digest } = JSON.parse(stored)
  return (await derive(password, salt)) === digest
}
export async function changePassword(storage: Storage, token: string, old: string, value: string) {
  const actor = await createMockApi('admin', () => token, storage).me()
  if (!actor.permissions.includes('office:security')) fail(403, '请使用有权限的商家账号')
  const before = accountVersion(storage, actor.username)
  if (!/^\w{4,16}$/.test(value)) fail(400, '密码须为 4 至 16 位字母、数字或下划线')
  if (!(await matchesPassword(storage, actor.username, old))) fail(400, '原密码输入错误')
  if (value === old) fail(400, '新密码与原密码一致，请不要重复提交')
  const salt = crypto.randomUUID(),
    digest = await derive(value, salt)
  if (
    accountVersion(storage, actor.username) !== before ||
    storage.getItem('weact:demo:session:admin:' + token) !== actor.username
  )
    fail(409, '账号状态已更新，请重新登录')
  storage.setItem(secretKey(actor.username), JSON.stringify({ salt, digest }))
  storage.removeItem('weact:demo:session:admin:' + token)
  storage.removeItem('weact:demo:session:admin:' + token + ':credential')
}

// 分别模拟两个入口的会话验证码，不接短信或第三方认证。演示账号初次进入时自动填充。
const codeKey = (scope: Scope) => 'weact:mock:verify:' + scope
export function challenge(storage: Storage, scope: Scope) {
  const key = codeKey(scope)
  const prev = storage.getItem(key)
  let code = ''
  do {
    code = String(1000 + (crypto.getRandomValues(new Uint16Array(1))[0] % 9000))
  } while (prev === code)
  storage.setItem(key, code)
  return code
}
export function verifyChallenge(storage: Storage, scope: Scope, value: string) {
  if (!value || storage.getItem(codeKey(scope)) !== value)
    fail(400, '验证码错误，请输入右侧显示的四位数字')
  storage.removeItem(codeKey(scope))
}
