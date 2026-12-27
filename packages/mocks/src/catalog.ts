import type { ImportRow, ProductBatch, ProductInput, StockReceipt, Profile } from '@weact/api'
import { categoryRows } from './categories'
import { branches, cloud, type Ledger, type StockedProduct } from './fixtures'
import {
  fail,
  field,
  hasOpenOrder,
  lookup,
  presentProduct,
  rememberThresholds,
  saveProduct,
  visibleProducts,
} from './inventory'

/** ERP 与普通分店使用同一份库存。云总库和线上商城分别取独立仓位。 */
export function erpProducts(db: Ledger, actor: Profile, storeId: string) {
  if (storeId !== 'online' && storeId !== cloud && !branches.some((b) => b.id === storeId))
    fail(404, '门店不存在')
  return visibleProducts(db, { ...actor, storeId })
}

// 对应 setNewStorage 的增量语义。一次只入一个仓位，校验操作员看到的原库存。
export function receiveStock(db: Ledger, actor: Profile, id: string, data: StockReceipt) {
  if (actor.scope !== 'admin' || !actor.permissions.includes('product:write')) fail(403, '没有入库权限')
  if (data?.storeId !== 'cloud' && data?.storeId !== 'online') fail(400, '请选择云总库或线上商城')
  if (
    !Number.isInteger(data.quantity) ||
    data.quantity < 1 ||
    data.quantity > 999999 ||
    !Number.isSafeInteger(data.expectedStock) ||
    data.expectedStock < 0
  )
    fail(400, '请核对原库存和本次入库件数')
  const reason = field(data.reason, '入库原因', 100)
  const product = lookup(db, id)
  const sku = product.byStore[data.storeId].find((item) => item.id === data.skuId)
  if (!sku) fail(404, '商品规格不存在')
  if (sku.stock !== data.expectedStock) fail(409, '库存已变化，请刷新台账后重新核对')
  if (!Number.isSafeInteger(sku.stock + data.quantity)) fail(409, '入库后库存超出范围')
  sku.stock += data.quantity
  const previous = sku.receipts ?? (sku.lastReceipt ? [sku.lastReceipt] : [])
  sku.lastReceipt = {
    at: new Date().toISOString(),
    operator: actor.name,
    quantity: data.quantity,
    reason,
  }
  sku.receipts = [sku.lastReceipt, ...previous]
  return presentProduct(product, { ...actor, storeId: data.storeId })
}

function recycled(db: Ledger, id: string) {
  return db.catalog.find((p) => p.id === id && p.recycledAt) ?? fail(409, '回收站内容已变化，请刷新')
}

export function recycledProducts(db: Ledger, actor: Profile) {
  return db.catalog
    .filter((p) => p.recycledAt)
    .sort((a, b) => b.recycledAt!.localeCompare(a.recycledAt!))
    .map((p) => presentProduct(p, actor))
}

function recycle(db: Ledger, p: StockedProduct) {
  if (hasOpenOrder(db, p.id)) fail(409, p.code + ' 有未完结订单，暂不能回收')
  if (db.documents.some((doc) => doc.productId === p.id && doc.status === 'pending'))
    fail(409, p.code + ' 有在途单据，暂不能回收')
  // 原 recycleProduct 只置删除标记。保留授权、规格和库存，恢复后须人工决定在哪些店重新上架。
  p.recycledAt = new Date().toISOString()
  p.active = false
  for (const id of Object.keys(p.branchActive)) p.branchActive[id] = false
}

export function batchProducts(db: Ledger, actor: Profile, data: ProductBatch) {
  const ids = data?.ids
  if (
    !Array.isArray(ids) ||
    ids.length < 1 ||
    ids.length > 10 ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => typeof id !== 'string' || !id.trim())
  )
    fail(400, '请选择 1 至 10 款不同的商品')
  const products = ids.map((id) => (data.type === 'restore' ? recycled(db, id) : lookup(db, id)))
  for (const p of products) {
    switch (data.type) {
      case 'assign': {
        if (!actor.permissions.includes('product:erp')) fail(403, '没有 ERP 归类权限')
        const rows = categoryRows(db)
        const category = rows.find((c) => c.id === data.categoryId)
        if (
          !category ||
          category.kind !== (p.kind ?? 'apparel') ||
          rows.some((c) => c.parentId === category.id) ||
          !p.byStore[cloud]?.length
        )
          fail(400, '请选择同类商品及对应末级分类')
        p.category = category.name
        p.categoryId = category.id
        p.categoryOrder = category.sortOrder
        p.active = true
        break
      }
      case 'tag': {
        if (!['feature', 'preferential', 'new'].includes(data.tag) || typeof data.enabled !== 'boolean')
          fail(400, '标签或操作无效')
        const tags = new Set(p.tags)
        if (data.enabled) tags.add(data.tag)
        else tags.delete(data.tag)
        p.tags = [...tags]
        break
      }
      case 'warning':
        if (!Number.isInteger(data.threshold) || data.threshold < 0 || data.threshold > 999999)
          fail(400, '预警值须为 0 至 999999 的整数')
        rememberThresholds(p)
        p.warningThreshold = data.threshold
        break
      case 'active':
        if (typeof data.active !== 'boolean') fail(400, '请选择上下架状态')
        p.active = data.active
        break
      case 'recycle':
        recycle(db, p)
        break
      case 'restore':
        delete p.recycledAt
        break
      default:
        fail(400, '未知的商品操作')
    }
  }
  return products.map((p) => presentProduct(p, actor))
}

/** 对应 batchProductHandle 和 syncProBatch。预览后仍须重新检查，防止并发导入覆盖已有货号。 */
export function importProducts(db: Ledger, rows: ImportRow[]) {
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 500)
    fail(400, '请提交 1 至 500 行商品规格')
  const groups = new Map<string, ProductInput>()
  const shared = ['name', 'sex', 'material', 'weight', 'originalPrice', 'price', 'unit'] as const
  for (const [index, row] of rows.entries()) {
    const code = field(row?.code, '商品编号', 40)
    const key = code.toUpperCase()
    if (
      typeof row.material !== 'string' ||
      typeof row.barcode !== 'string' ||
      !['男', '女', '通用'].includes(row.sex) ||
      !Number.isFinite(row.weight) ||
      !Number.isFinite(row.originalPrice)
    )
      fail(400, '第 ' + (index + 1) + ' 条商品数据缺少属性或格式不正确')
    const product: ProductInput = {
      code,
      name: field(row.name, '商品名称', 80),
      sex: row.sex,
      material: row.material.trim(),
      weight: row.weight,
      originalPrice: row.originalPrice,
      price: row.price,
      unit: field(row.unit, '单位', 10),
      image: '',
      category: '未分类',
      description: '',
      active: false,
      skus: [],
    }
    const current = groups.get(key)
    if (current && shared.some((k) => current[k] !== product[k]))
      fail(400, code + ' 同款各行的商品属性必须一致')
    const group = current ?? product
    group.skus.push({ color: row.color, size: row.size, stock: row.stock, barcode: row.barcode })
    groups.set(key, group)
  }
  // 按旧 CSV 的未分类服装路径建款，等整批通过再替换目录。每款初始库存只计入云总库。
  const staged = { ...db, catalog: [...db.catalog] }
  for (const group of groups.values()) saveProduct(staged, group, undefined, 'csv')
  db.catalog = staged.catalog
  return { created: groups.size, skuCount: rows.length }
}
