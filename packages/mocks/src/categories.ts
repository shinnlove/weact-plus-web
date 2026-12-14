import {
  productCategories,
  type Category,
  type CategoryDraft,
  type CategoryUpdate,
  type Profile,
} from '@weact/api'
import type { Ledger, StockedProduct } from './fixtures'
import { fail, integer, validateUpload } from './productRules'

export type CategoryRow = Omit<Category, 'references' | 'recycled'>
// 旧账本首次读取时只补树。不将未识别的历史分类或 CSV 的「未分类」挂在错误的节点上。
export function categoryRows(db: Ledger) {
  const rows: CategoryRow[] = (db.categories ??= productCategories.flatMap((group) =>
    group.children.map((leaf, i) => ({
      kind: group.value,
      id: leaf.value,
      name: leaf.label,
      description: '',
      sortOrder: (i + 1) * 10,
      version: 1,
    })),
  ))
  if (!rows.some((row) => row.isRoot)) {
    const groups = [
      {
        kind: 'apparel',
        name: '成衣系列',
        id: 'nav-clothing',
        second: '下装系列',
        other: 'nav-bottoms',
        ids: ['jeans', 'trousers'],
      },
      {
        kind: 'general',
        name: '居家系列',
        id: 'nav-living',
        second: '随身系列',
        other: 'nav-carry',
        ids: ['accessories', 'bags'],
      },
    ] as const
    for (const g of groups) {
      for (const row of rows.filter((r) => r.kind === g.kind))
        row.parentId = g.ids.some((id) => row.id === id) ? g.other : g.id
      for (const [i, id] of [g.id, g.other].entries()) {
        const base = i ? g.second : g.name
        let name: string = base
        let index = 1
        while (rows.some((r) => r.name === name) || db.catalog.some((p) => p.category === name))
          name = base + ++index
        rows.push({
          kind: g.kind,
          id,
          name,
          isRoot: true,
          description: '',
          sortOrder: 10 * (i + 1),
          version: 1,
        })
      }
    }
  }
  return rows
}

function linked(p: StockedProduct, row: CategoryRow) {
  return p.categoryId
    ? p.categoryId === row.id
    : (p.kind ?? 'apparel') === row.kind && p.category === row.name
}

function summary(db: Ledger, row: CategoryRow): Category {
  const linkedProducts = db.catalog.filter((p) => linked(p, row))
  return {
    ...row,
    references: linkedProducts.length,
    recycled: linkedProducts.filter((p) => p.recycledAt).length,
  }
}
function requireAdmin(actor: Profile, write = false) {
  if (
    actor.scope !== 'admin' ||
    !actor.permissions.includes('product:read') ||
    (write &&
      (!actor.permissions.includes('category:write') || !actor.permissions.includes('product:write')))
  )
    fail(403, '无商品分类管理权限')
}

export function categories(db: Ledger, actor: Profile) {
  requireAdmin(actor)
  return categoryRows(db)
    .map((row) => summary(db, row))
    .sort(
      (a, b) =>
        Number(!!a.isRoot) - Number(!!b.isRoot) ||
        Number(a.kind === 'general') - Number(b.kind === 'general') ||
        a.sortOrder - b.sortOrder ||
        a.name.localeCompare(b.name, 'zh-CN'),
    )
}
function validate(data: unknown, keys: string[]) {
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    Object.keys(data).some((k) => !keys.includes(k))
  )
    fail(400, '分类请求字段不正确')
}
function existing(db: Ledger, id: string, version: number) {
  if (!Number.isSafeInteger(version) || version < 1) fail(400, '分类版本错误')
  const row = categoryRows(db).find((c) => c.id === id) ?? fail(404, '未找到该分类，请刷新列表')
  if (row.version !== version) fail(409, '分类已变更，请刷新后重试')
  return row
}
function draft(db: Ledger, data: CategoryDraft, current?: CategoryRow): CategoryDraft {
  const { kind, name, description, sortOrder } = data
  if (!productCategories.some((g) => g.value === kind)) fail(400, '请选择服装或普通商品')
  if (current && kind !== current.kind) fail(409, '不可更改所属商品类型')
  if (typeof name !== 'string' || !name.trim() || [...name].length > 32 || /[\u0000-\u001f]/u.test(name))
    fail(400, '分类名称须为 1 至 32 个字符')
  if (typeof description !== 'string' || [...description].length > 250)
    fail(400, '分类说明不能超过 250 个字符')
  integer(sortOrder, '排序值')
  const key = (s: string) => s.trim().normalize('NFKC').toLowerCase()
  const n = key(name)
  if (['全部', '未分类', ...productCategories.map((g) => g.label)].includes(n))
    fail(400, '该名称已保留，请更换分类名称')
  // 旧列表按名称筛选。两种父级也不允许同名，防止混淆或自动接管历史商品。
  if (
    categoryRows(db).some((c) => c.id !== current?.id && key(c.name) === n) ||
    db.catalog.some((p) => (!current || !linked(p, current)) && key(p.category) === n)
  )
    fail(409, '分类名称已使用，请更换名称')
  const icon =
    data.icon === undefined ? current?.icon : data.icon === '' ? '' : validateUpload(data.icon)
  const clean = {
    kind,
    name: name.trim(),
    description: description.trim(),
    sortOrder,
    ...(icon === undefined ? {} : { icon }),
  }
  if (current?.isRoot) {
    if (data.parentId !== undefined) fail(400, '一级分类不能更换上级')
    return clean
  }
  const roots = categoryRows(db).filter((c) => c.isRoot && c.kind === kind)
  const parentId = data.parentId === undefined ? (current?.parentId ?? roots[0]?.id) : data.parentId
  const parent = roots.find((c) => c.id === parentId) ?? fail(400, '请选择同类型的一级分类')
  if (current && parentId !== current.parentId && db.catalog.some((p) => linked(p, parent)))
    fail(409, '请先处理上级分类下已有的商品')
  return { ...clean, parentId }
}

function relocate(db: Ledger, source: CategoryRow, target: CategoryRow, confirmed?: number) {
  const items = db.catalog.filter((p) => linked(p, source))
  if ((items.length || confirmed !== undefined) && (!items.length || items.length !== confirmed))
    fail(409, '关联商品数量已变化或未确认迁移，请刷新后核对')
  for (const product of items) {
    product.categoryId = target.id
    product.category = target.name
    product.categoryOrder = target.sortOrder
  }
}

const fields = ['kind', 'name', 'description', 'sortOrder', 'icon', 'parentId']
export function createCategory(db: Ledger, actor: Profile, data: CategoryDraft) {
  requireAdmin(actor, true)
  validate(data, [...fields, 'moveProducts'])
  const clean = draft(db, data)
  const row = { ...clean, id: clean.kind + '-' + crypto.randomUUID(), version: 1 }
  const parent = categoryRows(db).find((c) => c.id === clean.parentId)!
  relocate(db, parent, row, data.moveProducts)
  categoryRows(db).push(row)
  return summary(db, row)
}
export function updateCategory(db: Ledger, actor: Profile, id: string, data: CategoryUpdate) {
  requireAdmin(actor, true)
  validate(data, [...fields, 'version'])
  const row = existing(db, id, data.version)
  const clean = draft(db, data, row)
  for (const p of db.catalog) {
    if (linked(p, row)) {
      p.category = clean.name
      p.categoryId = id
      p.categoryOrder = clean.sortOrder
    }
  }
  Object.assign(row, clean, { version: row.version + 1 })
  return summary(db, row)
}
export function deleteCategory(
  db: Ledger,
  actor: Profile,
  id: string,
  data: { version: number; moveProducts?: number },
) {
  requireAdmin(actor, true)
  validate(data, ['version', 'moveProducts'])
  const row = existing(db, id, data.version)
  const rows = categoryRows(db)
  if (rows.some((c) => c.parentId === row.id)) fail(409, '该分类仍有子类，无法删除')
  if (row.isRoot && !rows.some((c) => c.isRoot && c.kind === row.kind && c.id !== row.id))
    fail(409, '请保留至少一个可选的一级分类')
  if (db.catalog.some((p) => linked(p, row)) || data.moveProducts !== undefined) {
    const target = rows.find((c) => c.isRoot && c.id === row.parentId)
    if (!target || rows.some((c) => c.id !== row.id && c.parentId === row.parentId))
      fail(409, '该分类仍有关联商品，请先调整商品分类，包括回收站商品')
    relocate(db, row, target, data.moveProducts)
  }
  db.categories = categoryRows(db).filter((c) => c.id !== id)
}
