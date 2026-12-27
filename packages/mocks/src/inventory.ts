import { categoryRows } from './categories'
import { hasOpenRedemption } from './redemptions'
import type { MoveInput, Movement, Order, Product, ProductInput, Profile, Sku } from '@weact/api'
import { branches, cloud, documentId, storeName } from './fixtures'
import type { DocumentRow, Ledger, StockedProduct } from './fixtures'
import { fail, field, integer, productFields } from './productRules'

export { fail, field } from './productRules'

export function destinations({ scope, storeId }: Profile) {
  if (scope === 'admin') return branches
  const local = branches.find((store) => store.id === storeId)!
  return branches.filter((store) => store.id !== storeId && store.region === local.region)
}

export function lookup(db: Ledger, id: string) {
  return db.catalog.find((p) => p.id === id && !p.recycledAt) ?? fail(404, '未找到该商品，请刷新列表')
}

type WithWarnings = StockedProduct & { branchThresholds?: Record<string, number> }
// PHP syncAddSub 与 Java insertBranchListing 在建立门店档案时复制预警值。
// 旧账本没有单列门店值，第一次总店改值前保留旧值。
export function rememberThresholds(p: WithWarnings) {
  const thresholds = (p.branchThresholds ??= {})
  for (const id of Object.keys(p.byStore)) {
    if (id !== cloud && id !== 'online') thresholds[id] ??= p.warningThreshold
  }
}
export function presentProduct(p: WithWarnings, actor: Profile): Product {
  const { byStore, branchActive, branchThresholds, ...fields } = p
  fields.warningThreshold = branchThresholds?.[actor.storeId] ?? fields.warningThreshold
  const skus = byStore[actor.storeId]
  if (!skus || (actor.scope === 'subbranch' && !Object.hasOwn(branchActive, actor.storeId)))
    fail(403, '本店尚未开通该商品的销售权限')
  const authorizedStoreIds =
    actor.scope === 'admin'
      ? Object.keys(branchActive).filter((id) => byStore[id])
      : branches
          .filter(
            (store) =>
              byStore[store.id] &&
              Object.hasOwn(branchActive, store.id) &&
              store.region === branches.find((b) => b.id === actor.storeId)?.region,
          )
          .map((store) => store.id)
  return { ...fields, active: branchActive[actor.storeId] ?? p.active, skus, authorizedStoreIds }
}

export function visibleProducts(db: Ledger, actor: Profile) {
  return db.catalog
    .filter(
      (p) =>
        !p.recycledAt &&
        p.byStore[actor.storeId] &&
        ([cloud, 'online'].includes(actor.storeId) || Object.hasOwn(p.branchActive, actor.storeId)),
    )
    .map((p) => presentProduct(p, actor))
}

export function emptyRow(sku: Sku): Sku {
  const { lastReceipt, receipts, ...identity } = sku
  return { ...identity, stock: 0, transit: 0, sold: 0 }
}

/** 包括签收满七天的时刻。申请资格和仓位保留共用同一时间边界。 */
export function withinRefundWindow(order: Order, now = Date.now()) {
  const elapsed = now - Date.parse(order.signedAt ?? '')
  return elapsed >= 0 && elapsed <= 7 * 24 * 60 * 60 * 1000
}

// 取消待付款订单时须按最初的门店和 SKU 回补，已签收订单在售后期内也要保留仓位。
export function hasOpenOrder(db: Ledger, productId: string, storeId?: string) {
  if (hasOpenRedemption(db, productId, storeId)) return true
  return db.orders.some(
    (order) =>
      (!storeId || order.storeId === storeId) &&
      (['unpaid', 'paid', 'shipped', 'refund_pending'].includes(order.status) ||
        (order.status === 'completed' && withinRefundWindow(order))) &&
      order.items.some((item) => item.productId === productId),
  )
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
      }
      product.branchActive[store.id] ??= product.active
      rememberThresholds(product)
    } else if (rows && Object.hasOwn(product.branchActive, store.id)) {
      // 即使来源店库存刚好清零，撤单时仍需把商品退回原仓位。
      const pending = db.documents.some(
        (doc) =>
          doc.productId === product.id &&
          doc.status === 'pending' &&
          (doc.targetId === store.id || doc.sourceId === store.id),
      )
      if (hasOpenOrder(db, product.id, store.id)) fail(409, store.name + '有未完结订单，暂不能收回授权')
      if (pending || rows.some((row) => row.stock || row.transit)) {
        fail(409, store.name + '还有库存或待收货单据，暂不能收回授权')
      }
      const memory = (product as WithWarnings).branchThresholds
      if (memory) delete memory[store.id]
      delete table[store.id]
      delete product.branchActive[store.id]
    }
  }
}

function ensureRemovable(db: Ledger, product: StockedProduct, sku: Sku) {
  const occupied = Object.values(product.byStore).some((rows) => {
    const line = rows.find((item) => item.id === sku.id)
    return line && (line.stock !== 0 || line.transit !== 0 || line.sold || line.lastReceipt)
  })
  if (occupied) fail(409, sku.color + ' / ' + sku.size + ' 尚有库存、在途、销售或入库记录，不能移除')
  const ordered = db.orders.some((order) =>
    order.items.some((item) => item.productId === product.id && item.skuId === sku.id),
  )
  const moved = db.documents.some(
    (doc) => doc.productId === product.id && doc.lines.some((line) => line.skuId === sku.id),
  )
  if (hasOpenRedemption(db, product.id, undefined, sku.id)) fail(409, '该规格仍有未完成的积分兑换单')
  if (ordered || moved) fail(409, '该规格关联订单或调拨单据，不能移除')
}

function skuKey(color: string, size: string) {
  return JSON.stringify([color, size]).toUpperCase()
}

function reconcileSkus(
  db: Ledger,
  data: ProductInput,
  kind: Product['kind'],
  original?: StockedProduct,
) {
  if (!Array.isArray(data.skus) || !data.skus.length) fail(400, '至少添加一个商品规格')
  if (data.skus.length > 500) fail(400, '每款商品最多添加 500 项规格')
  const previous = original?.byStore ?? { [cloud]: [], online: [] }
  const existing = previous[cloud]
  const byId = new Map(existing.map((row) => [row.id, row]))
  const byKey = new Map(existing.map((row) => [skuKey(row.color, row.size), row]))
  const removals = data.removedSkuIds === undefined ? [] : data.removedSkuIds
  if (!Array.isArray(removals) || removals.some((id) => typeof id !== 'string' || !id))
    fail(400, '待移除的规格编号不正确')
  const removing = new Set(removals)
  if (removing.size !== removals.length) fail(400, '不能重复移除同一规格')
  for (const id of removing) {
    const old = byId.get(id)
    if (!original || !old) fail(409, '待移除的规格已变化，请刷新')
    ensureRemovable(db, original, old)
  }

  const seen = new Set<string>()
  const retained = new Set<string>()
  const rows: Sku[] = Array.from(data.skus, (line) => {
    const color = field(line?.color, '颜色', 50)
    const size = field(line?.size, '尺码', 50)
    if (kind === 'general' && color !== '默认') fail(400, '普通商品的颜色应为默认')
    const key = skuKey(color, size)
    if (seen.has(key)) fail(400, '颜色和尺码组合不能重复')
    seen.add(key)
    if (!Number.isSafeInteger(line.stock) || line.stock < 0) fail(400, '库存须为非负整数')
    const old = line.id === undefined ? byKey.get(key) : byId.get(line.id)
    if (line.id !== undefined && !old) fail(409, '规格编号已变化，请刷新后重试')
    const barcode =
      line.barcode === undefined ? (old?.barcode ?? '') : field(line.barcode, '条形码', 50, false)
    const sortOrder =
      line.sortOrder === undefined ? (old?.sortOrder ?? 0) : integer(line.sortOrder, '规格排序')
    if (old) {
      if (removing.has(old.id)) fail(400, '同一规格不能同时保留和移除')
      if (removing.size && line.id === undefined) fail(409, '移除规格时必须提供保留规格的编号')
      if (old.color !== color || old.size !== size) fail(409, '既有规格的颜色和尺码不可修改')
      if (line.stock !== old.stock) fail(409, '既有库存不可直接修改，请刷新后核对最新库存')
      retained.add(old.id)
      return { ...old, barcode, sortOrder }
    }
    // 不用可编辑的货号或数组长度生成标识，避免删除后再次添加时重用旧编号。
    return {
      id: 'SKU-' + crypto.randomUUID(),
      color,
      size,
      barcode,
      sortOrder,
      stock: integer(line.stock, '初始库存'),
      transit: 0,
      sold: 0,
    }
  })
  if (existing.some((row) => !retained.has(row.id) && !removing.has(row.id)))
    fail(409, '规格列表不完整，请刷新后明确选择要移除的规格')
  rows.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))

  // 先准备所有仓位的变更。条码和排序跨店同步，库存、销量和入库记录留在原仓。
  const byStore: Record<string, Sku[]> = { [cloud]: rows }
  for (const [storeId, skus] of Object.entries(previous)) {
    if (storeId === cloud) continue
    const local = new Map(skus.map((s) => [s.id, s]))
    if (skus.some((s) => !byId.has(s.id)) || local.size !== skus.length)
      fail(409, '门店规格与云总库不一致，请先核对库存')
    byStore[storeId] = rows.map((row) => {
      const copy = local.get(row.id)
      if (!copy) return emptyRow(row)
      return { ...copy, barcode: row.barcode, sortOrder: row.sortOrder }
    })
  }
  byStore.online ??= rows.map(emptyRow)
  return byStore
}

export function saveProduct(
  db: Ledger,
  data: ProductInput,
  original?: StockedProduct,
  source: 'editor' | 'csv' = 'editor',
) {
  const code = field(data?.code, '货号', 40)
  if (db.catalog.some((p) => p.id !== original?.id && p.code.toUpperCase() === code.toUpperCase())) {
    fail(409, '货号已存在，请更换货号')
  }
  const fields = productFields(categoryRows(db), data, original, source)
  const result: StockedProduct = {
    ...fields,
    code,
    // 设置等级规则和积分上架是两个动作。兼容旧记录时保留编辑前的陈列状态。
    score_onshelf: original?.score_onshelf ?? (original?.exchangeEnabled ? 1 : 0),
    tags: original?.tags ?? [],
    warningThreshold: original?.warningThreshold ?? 0,
    id: original?.id ?? crypto.randomUUID().replaceAll('-', ''),
    byStore: reconcileSkus(db, data, fields.kind, original),
    branchActive: original?.branchActive ?? {},
  }
  if (original) return Object.assign(original, result)
  db.catalog.unshift(result)
  return result
}

export function presentMovement(doc: DocumentRow, actor: Profile): Movement {
  const { sourceId, ...fields } = doc
  return {
    ...fields,
    canReceive:
      doc.status === 'pending' &&
      doc.targetId === actor.storeId &&
      actor.permissions.includes(
        actor.scope === 'admin' ? 'movement:receive-return' : 'movement:receive',
      ),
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
  const returning = actor.scope === 'subbranch' && targetId === cloud
  if (!returning && !branches.some((b) => b.id === targetId)) fail(400, '请选择收货分店')
  if (!returning && !destinations(actor).some((store) => store.id === targetId))
    fail(403, '只能调拨给同区域门店')
  const product = lookup(db, productId)
  const from = product.byStore[sourceId]
  const to = product.byStore[targetId]
  if (
    !from ||
    !to ||
    (!returning && !Object.hasOwn(product.branchActive, targetId)) ||
    (sourceId !== cloud && !Object.hasOwn(product.branchActive, sourceId))
  )
    fail(403, '调出方和收货方均须先开通该商品的销售权限')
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

export function finalize(
  db: Ledger,
  actor: Profile,
  id: string,
  outcome: Exclude<Movement['status'], 'pending'>,
) {
  const row = db.documents.find((doc) => doc.id === id) ?? fail(404, '单据不存在')
  const receiving = outcome === 'received'
  const inbound = outcome !== 'cancelled'
  if (actor.storeId !== (inbound ? row.targetId : row.sourceId)) {
    fail(403, inbound ? '仅收货方可签收或拒收' : '仅调出方可撤销单据')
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
  row.resolvedAt = new Date().toISOString()
  return presentMovement(row, actor)
}
