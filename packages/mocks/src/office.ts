import { saveOpenAuthorization } from './openAuthorization'
import { createMockApi } from './engine'
import { sharedLedger } from './ledger'
import { fail } from './productRules'

// 仅供 PHP 原页面的离线演练。未核实的 Java 操作不生成网络端点。
const spaces = new Set([
  'promos',
  'sites',
  'official',
  'community',
  'catalog',
  'payments',
  'dishes',
  'codes',
  'service',
  'express',
])
export async function officeTransaction<T>(
  storage: Storage,
  token: string,
  name: string,
  seed: () => T,
  update?: { revision: string; apply: (draft: T) => void },
) {
  const work = async () => {
    const actor = await createMockApi('admin', () => token, storage).me()
    if (!spaces.has(name) || actor.scope !== 'admin' || !actor.permissions.includes('office:' + name))
      fail(403, '当前账号没有这项操作权限')
    const { snapshot, persist } = sharedLedger(storage)
    const db = snapshot()
    const key = actor.storeId + '/' + name
    const last = db.office?.[key]
    const revision = last?.revision ?? 'new'
    const current = last?.data ?? seed()
    const copy = JSON.parse(JSON.stringify(current)) as T
    if (!update) return { revision, data: copy }
    if (revision !== update.revision) fail(409, '其他窗口已修改这组资料，请刷新后核对再操作')
    const result: unknown = update.apply(copy)
    if (result instanceof Promise) fail(400, '请先准备好资料，再保存')
    if (name === 'official') saveOpenAuthorization(current, copy)
    const next = { revision: crypto.randomUUID(), data: copy }
    db.office ??= {}
    db.office[key] = next
    persist(db)
    return next
  }
  return typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request('weact:mock-transaction', work)
    : work()
}
