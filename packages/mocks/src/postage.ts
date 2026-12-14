import type { Mode, FeeLine } from '@weact/api'
import type { Ledger } from './fixtures'
import { fail } from './inventory'

export type Tariff = Mode & { lines: FeeLine[] }
const id = () => crypto.randomUUID().replaceAll('-', '')
// 虚构示例，仅在未创建过模板的演示账本初始化。空列表表示已删除。
export function tariffs(db: Ledger) {
  return (db.tariffs ??= [
    {
      mode_id: 'sample',
      mode_name: '江浙沪配送',
      mode_sort: 0,
      exp_company: '示例快递',
      first_weight: 2,
      added_weight: 0.5,
      status: 1,
      remark: '演示数据',
      lines: [
        {
          detail_id: 'east',
          designated_area: '浙江省,上海市,江苏省,浙江,江苏,上海',
          first_fee: 8,
          added_fee: 2,
        },
        { detail_id: 'south', designated_area: '广东省,广东,福建省,福建', first_fee: 12, added_fee: 3 },
      ],
    },
  ])
}
const ordered = (db: Ledger) =>
  [...tariffs(db)].sort((a, b) => a.mode_sort - b.mode_sort || a.mode_id.localeCompare(b.mode_id))
export function freightFor(db: Ledger, province: string, grams: number) {
  for (const mode of ordered(db)) {
    if (mode.status !== 1) continue
    const line = [...mode.lines]
      .sort((a, b) => a.detail_id.localeCompare(b.detail_id))
      .find((l) => l.designated_area.split(/[,，;；|、\s]+/).includes(province))
    if (!line) continue
    const steps = Math.ceil(
      Math.max(0, grams - Math.round(mode.first_weight * 1000)) / Math.round(mode.added_weight * 1000),
    )
    return (Math.round(line.first_fee * 100) + steps * Math.round(line.added_fee * 100)) / 100
  }
  return fail(409, '邮费模板未覆盖此省份')
}
export function postage(db: Ledger, op: string, f: Record<string, string>) {
  const all = tariffs(db)
  const ok = { errCode: 0, errMsg: 'ok' }
  if (op === 'deleteDetail') {
    const m = all.find((mode) => mode.lines.some((line) => line.detail_id === f.delid))
    if (!m) fail(404, '未找到模板明细，请刷新')
    m.lines = m.lines.filter((l) => l.detail_id !== f.delid)
    if (!m.lines.length) m.status = 0
    return ok
  }
  if (op === 'read' || op === 'searchMode') {
    const term = op === 'searchMode' ? f.searchcontent : ''
    const key = f.searchcondition ?? 'mode_name'
    if (term && !['mode_name', 'exp_company'].includes(key)) fail(400, '不支持的邮费模板查询条件')
    const results = ordered(db).filter(
      (m) =>
        !term ||
        (key === 'mode_name' ? m.mode_name.includes(term) : term === '-1' || m.exp_company === term),
    )
    const page = Number(f.page || 1),
      size = Number(f.rows || 10)
    return {
      total: results.length,
      rows: results
        .slice((page - 1) * size, page * size)
        .map(({ lines, ...m }) => ({ add_time: '', ...m })),
    }
  }
  const get = (mid: string) => all.find((m) => m.mode_id === mid) ?? fail(404, '未找到邮费模板')
  if (op === 'getModeDetail')
    return { ...ok, data: { detaillist: get(f.mid).lines.map((l) => ({ ...l, mode_id: f.mid })) } }
  if (op === 'changeStatus' || op === 'delPostageMode') {
    const targets = [...new Set(f.rowdata.split(','))].map(get)
    if (op === 'delPostageMode') db.tariffs = all.filter((m) => !targets.includes(m))
    else {
      if (!['on', 'off'].includes(f.type)) fail(400, '状态应为 on 或 off')
      if (f.type === 'on' && targets.some((m) => !m.lines.length)) fail(409, '模板尚未配置地区')
      for (const m of targets) m.status = Number(f.type === 'on')
    }
    return ok
  }
  if (!['addPostageModeCfm', 'editPostageModeCfm'].includes(op)) return fail(404, '未找到该接口')
  const old = op === 'editPostageModeCfm' ? get(f.mid) : undefined
  const decimal = (s: string) => {
    if (!/^\d+(\.\d{1,2})?$/.test(s) || Number(s) > 9999999.99) fail(400, '重量或金额不在有效范围')
    return Number(s)
  }
  const first = decimal(f.fwe),
    step = decimal(f.awe),
    status = Number(f.status ?? 0),
    priority = Number(f.mso ?? 0)
  if (
    !step ||
    !f.mna?.trim() ||
    !f.cuc?.trim() ||
    f.mna.length > 50 ||
    f.cuc.length > 50 ||
    !Number.isInteger(priority) ||
    ![0, 1].includes(status) ||
    (f.mre || '').length > 300
  )
    fail(400, '请核对模板名称、快递公司、重量与排序')
  const regions = f.vallist?.split('|') || [],
    base = f.deflist?.split('|') || [],
    extra = f.inclist?.split('|') || [],
    ids = f.detailidlist?.split('|') ?? regions.map(() => '')
  if (f.vallist?.length > 8000 || f.deflist?.length > 3000 || f.inclist?.length > 3000)
    fail(400, '地区明细过长')
  if (
    !regions.length ||
    regions.length > 100 ||
    [base, extra, ids].some((a) => a.length !== regions.length)
  )
    fail(400, '每个地区分组均须有对应的首重和续重费用')
  const used = new Set<string>(),
    seen = new Set<string>()
  const lines = regions.map((region, i) => {
    const parts = region.trim().split(/[,，;；、\s]+/)
    for (const part of parts) {
      if (!part || used.has(part) || region.length > 510) fail(400, '同一邮费模板不能重复覆盖一个省份')
      used.add(part)
    }
    const detail_id = ids[i] || id()
    if (seen.has(detail_id) || (ids[i] && !old?.lines.some((l) => l.detail_id === detail_id)))
      fail(400, '地区明细不属于本模板')
    seen.add(detail_id)
    return {
      detail_id,
      designated_area: parts.join(','),
      first_fee: decimal(base[i]),
      added_fee: decimal(extra[i]),
    }
  })
  const mode = {
    mode_id: old?.mode_id ?? id(),
    mode_name: f.mna.trim(),
    exp_company: f.cuc.trim(),
    first_weight: first,
    added_weight: step,
    status,
    mode_sort: priority,
    remark: f.mre ?? '',
    lines,
  }
  if (old) Object.assign(old, mode)
  else all.push(mode)
  return { ...ok, mode_id: mode.mode_id }
}
