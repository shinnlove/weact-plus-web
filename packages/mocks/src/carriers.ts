import type { CarrierSettings, Profile } from '@weact/api'
import type { Ledger } from './fixtures'
import { fail } from './productRules'

// 旧账本无此字段；显式保存的空列表则表示商家只用手动录入。
export function carriers(db: Ledger): CarrierSettings {
  return (
    db.carriers ?? {
      version: 1,
      names: ['顺丰速运', '中通速递', '圆通速递', '申通快递', '韵达快递', '中国邮政EMS'],
    }
  )
}

export function updateCarriers(db: Ledger, actor: Profile, data: CarrierSettings): CarrierSettings {
  if (
    actor.scope !== 'admin' ||
    !actor.permissions.includes('carrier:manage') ||
    !actor.permissions.includes('order:write')
  )
    fail(403, '仅云总店可设置常用快递公司')
  if (
    !data ||
    !Number.isSafeInteger(data.version) ||
    data.version < 1 ||
    !Array.isArray(data.names) ||
    Object.keys(data).some((key) => key !== 'version' && key !== 'names')
  )
    fail(400, '请提交版本号和快递公司列表')
  const current = carriers(db)
  if (data.version !== current.version) fail(409, '常用快递公司已更新，请刷新后重试')
  if (data.names.length > 30) fail(400, '最多设置 30 家常用快递公司')
  const seen = new Set<string>()
  const names = Array.from(data.names, (name) => {
    if (typeof name !== 'string' || !name.trim() || name.length > 30 || /[\x00-\x1f\x7f]/.test(name))
      fail(400, '请填写 1 至 30 个字符的快递公司名称')
    const value = name.trim()
    const key = value.normalize('NFKC').toLowerCase()
    if (seen.has(key)) fail(400, '快递公司名称重复')
    seen.add(key)
    return value
  })
  if (names.length === current.names.length && names.every((name, i) => name === current.names[i]))
    return current
  db.carriers = { version: current.version + 1, names }
  return db.carriers
}
