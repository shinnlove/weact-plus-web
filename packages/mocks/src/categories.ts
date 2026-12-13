import {
  productCategories,
  type Category,
  type CategoryDraft,
  type CategoryUpdate,
  type Profile,
} from '@weact/api'
import type { Ledger, StockedProduct } from './fixtures'
import { fail, integer } from './productRules'

export type CategoryRow = Omit<Category, 'references' | 'recycled'>
// 旧账本首次读取时只补树。不将未识别的历史分类或 CSV 的「未分类」挂在错误的节点上。
export function categoryRows(db: Ledger) {
  return (db.categories ??= productCategories.flatMap((group) =>
    group.children.map((leaf, i) => ({
      kind: group.value,
      id: leaf.value,
      name: leaf.label,
      description: '',
      sortOrder: (i + 1) * 10,
      version: 1,
    })),
  ))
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
  const row = categoryRows(db).find((c) => c.id === id) ?? fail(404, '未找到该末级分类，请刷新列表')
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
  return { kind, name: name.trim(), description: description.trim(), sortOrder }
}

const fields = ['kind', 'name', 'description', 'sortOrder']
export function createCategory(db: Ledger, actor: Profile, data: CategoryDraft) {
  requireAdmin(actor, true)
  validate(data, fields)
  const clean = draft(db, data)
  const row = { ...clean, id: clean.kind + '-' + crypto.randomUUID(), version: 1 }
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
export function deleteCategory(db: Ledger, actor: Profile, id: string, data: { version: number }) {
  requireAdmin(actor, true)
  validate(data, ['version'])
  const row = existing(db, id, data.version)
  if (db.catalog.some((p) => linked(p, row)))
    fail(409, '该分类仍有关联商品，请先调整商品分类，包括回收站商品')
  db.categories = categoryRows(db).filter((c) => c.id !== id)
}
