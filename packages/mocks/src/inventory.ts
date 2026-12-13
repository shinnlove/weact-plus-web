import type { MoveInput, Movement, Product, ProductInput, Profile, Sku } from '@weact/api'
import { branches, cloud, documentId, storeName } from './fixtures'
import type { DocumentRow, Ledger, StockedProduct } from './fixtures'
import { productImage } from './images'

export function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status })
}

function field(value: string, label: string, limit: number, required = true) {
  if (typeof value !== 'string' || (required && !value.trim())) fail(400, '请填写' + label)
  if (value.trim().length > limit) fail(400, label + '不能超过 ' + limit + ' 个字符')
  return value.trim()
}

export function destinations({ scope, storeId }: Profile) {
  if (scope === 'admin') return branches
  const local = branches.find((store) => store.id === storeId)!
  return branches.filter((store) => store.id !== storeId && store.region === local.region)
}

export function lookup(db: Ledger, id: string) {
  return db.catalog.find((p) => p.id === id) ?? fail(404, '未找到该商品，请刷新列表')
}

export function presentProduct(p: StockedProduct, actor: Profile): Product {
  const { byStore, branchActive, ...fields } = p
  const skus = byStore[actor.storeId]
  if (!skus) fail(403, '本店尚未开通该商品的销售权限')
  const authorizedStoreIds = branches
    .filter(
      (store) =>
        byStore[store.id] &&
        (actor.scope === 'admin' ||
          store.region === branches.find((b) => b.id === actor.storeId)?.region),
    )
    .map((store) => store.id)
  return { ...fields, active: branchActive[actor.storeId] ?? p.active, skus, authorizedStoreIds }
}

export function visibleProducts(db: Ledger, actor: Profile) {
  return db.catalog.filter((p) => p.byStore[actor.storeId]).map((p) => presentProduct(p, actor))
}

function emptyRow(sku: Sku): Sku {
  return { ...sku, stock: 0, transit: 0 }
}

export function authorize(db: Ledger, product: StockedProduct, storeIds: string[]) {
  if (
    !Array.isArray(storeIds) ||
    new Set(storeIds).size !== storeIds.length ||
    storeIds.some((id) => !branches.some((b) => b.id === id))
  ) {
    fail(400, '请选择有效且不重复的分店')
  }
  const table = product.byStore
  for (const store of branches) {
    const rows = table[store.id]
    if (storeIds.includes(store.id)) {
      if (!rows) {
        table[store.id] = table[cloud].map(emptyRow)
        product.branchActive[store.id] = product.active
      }
    } else if (rows) {
      // 即使来源店库存刚好清零，撤单时仍需把商品退回原仓位。
      const pending = db.documents.some(
        (doc) =>
          doc.productId === product.id &&
          doc.status === 'pending' &&
          (doc.targetId === store.id || doc.sourceId === store.id),
      )
      if (pending || rows.some((row) => row.stock || row.transit)) {
        fail(409, store.name + '还有库存或待收货单据，暂不能收回授权')
      }
      delete table[store.id]
      delete product.branchActive[store.id]
    }
  }
}

function cover(value: string, fallback: string) {
  if (!value) return fallback
  if (typeof value !== 'string') fail(400, '请检查商品图片')
  if (value === fallback || [0, 1, 2, 3, 4, 5].some((i) => value === productImage(i))) return value
  if (value.length > 350000 || !/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+=*$/.test(value)) {
    fail(400, '请上传不超过 256 KiB 的 PNG、JPEG 或 WebP 图片')
  }
  return value
}

export function saveProduct(db: Ledger, data: ProductInput, original?: StockedProduct) {
  const code = field(data?.code, '货号', 40)
  if (db.catalog.some((p) => p.id !== original?.id && p.code.toUpperCase() === code.toUpperCase())) {
    fail(409, '货号已存在，请更换货号')
  }
  if (!Number.isFinite(data.price) || data.price <= 0 || Number(data.price.toFixed(2)) !== data.price) {
    fail(400, '零售价必须大于零，最多保留两位小数')
  }
  if (typeof data.active !== 'boolean') fail(400, '请选择商品状态')
  if (!Array.isArray(data.skus) || !data.skus.length) fail(400, '至少添加一个商品规格')

  const byStore = original?.byStore ?? { [cloud]: [] as Sku[] }
  const existing = byStore[cloud]
  const additions: Sku[] = []
  const keys = new Set<string>()
  for (const line of data.skus) {
    const color = field(line?.color, '颜色', 24)
    const size = field(line?.size, '尺码', 24)
    const key = JSON.stringify([color, size]).toUpperCase()
    if (keys.has(key)) fail(400, '颜色和尺码组合不能重复')
    if (!Number.isSafeInteger(line.stock) || line.stock < 0) fail(400, '初始库存须为非负整数')
    keys.add(key)
    const old = existing.find((row) => row.color === color && row.size === size)
    if (old) {
      if (line.stock !== old.stock) fail(409, '既有库存不可直接修改，请刷新后核对最新库存')
    } else {
      const suffix = String(existing.length + additions.length + 1).padStart(3, '0')
      additions.push({ id: code + '-' + suffix, color, size, stock: line.stock, transit: 0 })
    }
  }
  if (existing.length + additions.length !== data.skus.length) {
    fail(409, '既有规格不能删除或修改颜色、尺码')
  }
  for (const [id, skus] of Object.entries(byStore)) {
    skus.push(...(id === cloud ? additions : additions.map(emptyRow)))
  }
  const result: StockedProduct = {
    id: original?.id ?? 'P-' + crypto.randomUUID(),
    name: field(data.name, '商品名称', 80),
    category: field(data.category, '分类', 32),
    code,
    price: data.price,
    active: data.active,
    byStore,
    branchActive: original?.branchActive ?? {},
    image: cover(data.image, original?.image ?? productImage(0)),
    description: field(data.description ?? '', '商品说明', 500, false),
  }
  if (original) Object.assign(original, result)
  else db.catalog.unshift(result)
  return result
}

export function presentMovement(doc: DocumentRow, actor: Profile): Movement {
  const { sourceId, ...fields } = doc
  return {
    ...fields,
    canReceive:
      doc.status === 'pending' &&
      doc.targetId === actor.storeId &&
      actor.permissions.includes('movement:receive'),
    canCancel:
      doc.status === 'pending' &&
      sourceId === actor.storeId &&
      actor.permissions.includes('movement:cancel'),
  }
}

export function visibleMovements(db: Ledger, actor: Profile) {
  return db.documents
    .filter((doc) => doc.sourceId === actor.storeId || doc.targetId === actor.storeId)
    .map((doc) => presentMovement(doc, actor))
}

function getSku(rows: Sku[] | undefined, skuId: string) {
  return rows?.find((row) => row.id === skuId) ?? fail(400, '找不到指定规格，请刷新后重新选择')
}

export function submit(db: Ledger, actor: Profile, data: MoveInput) {
  if (!Array.isArray(data?.lines) || !data.lines.length) fail(400, '请选择调出规格和数量')
  const sourceId = actor.storeId
  const { productId, targetId } = data
  if (targetId === sourceId) fail(400, '不能调拨到本店')
  if (!branches.some((b) => b.id === targetId)) fail(400, '请选择收货分店')
  if (!destinations(actor).some((store) => store.id === targetId)) fail(403, '只能调拨给同区域门店')
  const product = lookup(db, productId)
  const from = product.byStore[sourceId]
  const to = product.byStore[targetId]
  if (!from || !to) fail(403, '调出方和收货方均须先开通该商品的销售权限')
  const note = field(data.note ?? '', '备注', 200, false)
  const seen = new Set<string>()
  const lines = data.lines.map((line) => {
    if (!Number.isSafeInteger(line?.quantity) || line.quantity <= 0) fail(400, '数量必须为正整数')
    if (seen.has(line.skuId)) fail(400, '同一规格不能重复提交')
    seen.add(line.skuId)
    const sku = getSku(from, line.skuId)
    getSku(to, sku.id)
    if (line.quantity > sku.stock)
      fail(409, sku.color + ' / ' + sku.size + ' 可用库存不足，请刷新后重试')
    return { skuId: sku.id, color: sku.color, size: sku.size, quantity: line.quantity }
  })

  for (const line of lines) {
    getSku(from, line.skuId).stock -= line.quantity
    getSku(to, line.skuId).transit += line.quantity
  }
  const createdAt = new Date().toISOString()
  const id = documentId(sourceId, createdAt, ++db.sequence)
  const doc: DocumentRow = {
    id,
    createdAt,
    sourceId,
    sourceName: actor.storeName,
    targetId,
    targetName: storeName(targetId),
    productId,
    productName: product.name,
    productCode: product.code,
    status: 'pending',
    lines,
    note,
  }
  db.documents.unshift(doc)
  return presentMovement(doc, actor)
}

export function finalize(db: Ledger, actor: Profile, id: string, outcome: 'received' | 'cancelled') {
  const row = db.documents.find((doc) => doc.id === id) ?? fail(404, '单据不存在')
  const receiving = outcome === 'received'
  if (actor.storeId !== (receiving ? row.targetId : row.sourceId)) {
    fail(403, receiving ? '仅收货门店可确认收货' : '仅调出方可撤销单据')
  }
  if (row.status !== 'pending') fail(409, '该单据已处理，请勿重复操作')
  const { byStore } = lookup(db, row.productId)
  for (const line of row.lines) {
    const target = getSku(byStore[row.targetId], line.skuId)
    if (target.transit < line.quantity) fail(409, '在途数量已发生变化，请重新核对')
    target.transit -= line.quantity
    const destination = receiving ? target : getSku(byStore[row.sourceId], line.skuId)
    destination.stock += line.quantity
  }
  row.status = outcome
  return presentMovement(row, actor)
}
