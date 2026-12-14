import type { Profile, Scope } from '@weact/api'
import { createMockApi } from './engine'
import type { Ledger } from './fixtures'
import { sharedLedger } from './ledger'
import { fail } from './productRules'
import { findOrder } from './orders'

type ArchiveLedger = Ledger & { orderArchive?: Record<string, string[]> }
export function archived(db: ArchiveLedger, actor: Profile) {
  const key = actor.scope + '/' + actor.storeId
  db.orderArchive ??= {}
  return (db.orderArchive[key] ??= [])
}

// PHP e_mark_del 和 Java HIDE 只修改列表可见性。演示按当前后台隔离并允许恢复。
export function negotiate(db: ArchiveLedger, actor: Profile, nego: string) {
  if (
    actor.scope !== 'admin' ||
    !actor.permissions.includes('order:cancel') ||
    !actor.permissions.includes('order:write')
  )
    fail(403, '当前账号无此操作权限')
  const ids = [
    ...new Set(
      (nego ?? '')
        .split(',')
        .map((i) => i.trim())
        .filter(Boolean),
    ),
  ]
  const hidden = archived(db, actor)
  if (
    !ids.length ||
    ids.length > 500 ||
    ids.some((id) => hidden.includes(id) || !db.orders.some((o) => o.id === id))
  )
    return { errCode: 10002, errMsg: '订单不存在或已隐藏', data: [] }
  hidden.push(...ids)
  return { errCode: 0, errMsg: 'ok', data: nego }
}

export type DeskCommand = 'mark' | 'hide' | 'restore'
export async function orderDesk(
  storage: Storage,
  scope: Scope,
  token: string,
  operation?: DeskCommand,
  rows: { id: string; version: number }[] = [],
) {
  const work = async () => {
    const actor = await createMockApi(scope, () => token, storage).me()
    if (!actor.permissions.includes('order:read')) fail(403, '当前账号无权查看订单')
    const { snapshot, persist } = sharedLedger(storage)
    const db = snapshot()
    const hidden = archived(db, actor)
    if (!operation) return hidden
    if (
      !actor.permissions.includes('order:write') ||
      (scope === 'admin' && (operation !== 'restore' || !actor.permissions.includes('order:cancel')))
    )
      fail(403, '当前账号无此操作权限')
    if (!rows.length || new Set(rows.map((row) => row.id)).size !== rows.length || rows.length > 500)
      fail(400, '请选择有效的订单')
    const orders = rows.map((row) => {
      const o = findOrder(db, actor, row.id)
      if (row.version !== o.version || hidden.includes(o.id) !== (operation === 'restore'))
        fail(409, '订单已变更，请刷新后再操作')
      return o
    })
    if (operation === 'mark') {
      if (
        orders.length > 10 ||
        orders.some((o) => o.deliveryMethod !== 'express' || !o.accepted || o.status !== 'paid')
      )
        fail(409, '只能一次标注 1 至 10 笔已接单待寄出的快递订单')
      for (const order of orders) {
        order.status = 'shipped'
        order.version++
        order.history.push({
          at: new Date().toISOString(),
          operator: actor.name,
          message: '确认发货 · 本店批量标注，尚未登记快递单号',
        })
      }
    } else if (operation === 'hide') hidden.push(...orders.map((o) => o.id))
    else if (operation === 'restore')
      for (const order of orders) hidden.splice(hidden.indexOf(order.id), 1)
    else fail(400, '无效的订单操作')
    persist(db)
    return hidden
  }
  return typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request('weact:mock-transaction', work)
    : work()
}
