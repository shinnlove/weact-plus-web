import type { Profile, ProductDistribution } from '@weact/api'
import { categories } from './categories'
import { directory } from './directory'
import { type Ledger, type StockedProduct, cloud } from './fixtures'
import { fail, emptyRow, lookup, rememberThresholds } from './inventory'

function id(value: string | null) {
  // 旧演示生成的 P-UUID 只用于读取已有账本，新增一律用 32 位标识。
  if (!value?.trim() || (value.trim().length > 32 && !/^P-[0-9a-f-]{36}$/.test(value)))
    fail(400, '请检查商品或分店编号')
  return value.trim()
}
function ids(value: string | null) {
  const list = [...new Set((value ?? '').split(',').map(id))]
  if (list.length > 100) fail(400, '单次最多100项')
  return list
}
const shops = (db: Ledger) => directory(db).filter((b) => !b.is_del && b.e_id === 'demo')
function view(db: Ledger, p: StockedProduct): ProductDistribution {
  const branches = shops(db).map((b) => {
    const sid = b.subbranch_id
    const skus = p.byStore[sid]
    return {
      subbranch_id: sid,
      subbranch_name: b.subbranch_name,
      sub_pro_id: skus ? sid + '@' + p.id : null,
      on_shelf: skus ? Number(!!p.branchActive[sid]) : null,
      closed_status: b.closed_status,
      distribution_enabled: Number(!!skus && Object.hasOwn(p.branchActive, sid)),
      current_storage: skus?.reduce((n, s) => n + s.stock, 0) ?? 0,
    }
  })
  return {
    branches,
    head_sku: p.byStore[cloud].map((s) => ({
      sizecolor_id: s.id,
      product_size: s.size,
      product_color: s.color,
      available: s.stock,
    })),
    branch_sku: branches.flatMap(({ subbranch_id }) =>
      (p.byStore[subbranch_id] || []).map((s) => ({
        sub_sku_id: subbranch_id + '@' + s.id,
        subbranch_id,
        sizecolor_id: s.id,
        sku_color: s.color,
        sku_size: s.size,
        available: s.stock,
      })),
    ),
  }
}

export function distributionRequest(
  db: Ledger,
  profile: Profile | undefined,
  method: string,
  path: string,
  body?: string,
  contentType?: string,
) {
  const url = new URL(path, 'https://weact.invalid')
  if (url.pathname === '/Admin/ProductManageRequest/getAllCategory') {
    if (!profile || profile.scope !== 'admin') fail(403, '无商品分类读取权限')
    if (method !== 'GET') fail(405, '请使用 GET 查询商品分类')
    const type = url.searchParams.get('type')
    if (type !== '2' && type !== '5') fail(400, '请指定商品类型')
    const id = url.searchParams.get('id') || '-1'
    const data = categories(db, profile).filter((c) => c.kind === (type === '2' ? 'apparel' : 'general'))
    const parents = new Set(data.map((row) => row.parentId))
    return data
      .filter((c) => (id === '-1' ? c.isRoot : c.parentId === id))
      .map((c) => ({ id: c.id, text: c.name, state: parents.has(c.id) ? 'closed' : 'open' }))
  }
  if (profile?.scope !== 'admin' || !profile.permissions.includes('product:authorize'))
    fail(403, '无商品授权权限')
  if (url.pathname === '/Admin/SubbranchProduct/distributeProduct') {
    if (method !== 'GET') fail(405, '请使用 GET 查询商品授权')
    return view(db, lookup(db, id(url.searchParams.get('pid'))))
  }
  const batch = url.pathname === '/Admin/SubbranchProductRequest/batchAllocateProduct'
  if (!batch && url.pathname !== '/Admin/SubbranchProductRequest/handleDistributor')
    fail(404, '操作不存在')
  if (method !== 'POST') fail(405, '请使用 POST 保存商品授权')
  if (contentType?.split(';')[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded')
    fail(415, '请使用表单提交商品授权')
  const data = new URLSearchParams(body)
  const keys = batch ? ids(data.get('pidlist')) : [id(data.get('pid'))]
  const selected = new Set(data.get('sidlist')?.trim() ? ids(data.get('sidlist')) : [])
  if (keys.length * selected.size > 1000) fail(400, '单批处理超过1000个商品门店组合')
  const products = keys.map((pid) => lookup(db, pid))
  const list = shops(db)
  for (const sid of selected) {
    const shop = list.find((b) => b.subbranch_id === sid) ?? fail(400, '门店不存在或不属于当前商家')
    if (shop.closed_status && products.some((p) => !Object.hasOwn(p.branchActive, sid)))
      fail(409, '停业门店不能新增销售资格')
  }
  // 资格与货位分开。撤销只移除陈列资格，历史订单与在途收货仍使用原仓位。
  for (const p of products)
    for (const { subbranch_id: sid } of list) {
      if (!selected.has(sid)) {
        delete p.branchActive[sid]
        continue
      }
      p.byStore[sid] ??= p.byStore[cloud].map(emptyRow)
      p.branchActive[sid] ??= p.active
    }
  for (const p of products) rememberThresholds(p)
  return { errCode: 0, errMsg: 'ok' }
}
