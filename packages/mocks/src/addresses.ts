import type { DeliveryAddress, DeliveryDraft } from '@weact/api'
import type { Ledger } from './fixtures'
import { field, fail } from './productRules'

const keys = ['receiver', 'phone', 'province', 'city', 'district', 'detail', 'isDefault']

export function addresses(db: Ledger, customerId: string) {
  return structuredClone(db.addresses?.[customerId] ?? []).sort(
    (a, b) => Number(b.isDefault) - Number(a.isDefault),
  )
}

function owned(list: DeliveryAddress[], id: string, version: unknown) {
  const item = list.find((a) => a.id === id) ?? fail(404, '未找到收货地址')
  if (!Number.isSafeInteger(version) || Number(version) < 1) fail(400, '地址版本号无效')
  if (item.version !== version) fail(409, '地址已变更，请刷新后重试')
  return item
}

function parse(input: unknown, edit: boolean) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((k) => !keys.includes(k) && !(edit && k === 'version'))
  )
    fail(400, '请检查收货地址字段')
  const row = input as DeliveryDraft
  const receiver = field(row.receiver, '收货人', 40)
  const phone = field(row.phone, '手机号', 11)
  if (!/^1[3-9]\d{9}$/.test(phone)) fail(400, '请填写 11 位手机号码')
  const province = field(row.province, '省份', 30)
  const city = field(row.city, '城市', 30)
  const district = field(row.district, '区县', 30)
  const detail = field(row.detail, '详细地址', 120)
  if ([province, province === city ? '' : city, district, detail].join('').length > 180)
    fail(400, '完整地址不能超过 180 个字符')
  if (typeof row.isDefault !== 'boolean') fail(400, '请指定是否设为默认地址')
  return { receiver, phone, province, city, district, detail, isDefault: row.isDefault }
}

// 作用域来自顾客会话。编辑地址簿不修改订单的收件快照。
export function saveAddress(db: Ledger, customerId: string, input: unknown, id?: string) {
  const list = addresses(db, customerId)
  const data = parse(input, id !== undefined)
  const old = id === undefined ? undefined : owned(list, id, (input as DeliveryAddress).version)
  if (!old && list.length >= 10) fail(409, '最多保存 10 个收货地址')
  const isDefault = !list.length || data.isDefault || !!old?.isDefault
  if (isDefault)
    for (const other of list) {
      if (other !== old && other.isDefault) {
        other.isDefault = false
        other.version++
      }
    }
  if (old) Object.assign(old, data, { isDefault, version: old.version + 1 })
  else list.push({ ...data, id: crypto.randomUUID().replaceAll('-', ''), isDefault, version: 1 })
  db.addresses ??= {}
  db.addresses[customerId] = list
  return addresses(db, customerId)
}

export function deleteAddress(db: Ledger, customerId: string, id: string, version: unknown) {
  const list = addresses(db, customerId)
  const item = owned(list, id, version)
  list.splice(list.indexOf(item), 1)
  if (item.isDefault && list.length) {
    list[0].isDefault = true
    list[0].version++
  }
  db.addresses![customerId] = list
  return addresses(db, customerId)
}
