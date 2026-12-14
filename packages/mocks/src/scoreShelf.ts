import { removeScoreRules } from './score'
import type { Profile } from '@weact/api'
import type { Ledger, StockedProduct } from './fixtures'
import { fail } from './productRules'

const forms = new Map([
  ['/Admin/ScoreExchangeRequest/onShelf', 'proid'],
  ['/Admin/ScoreExchangeRequest/removeProduct', 'proid'],
  ['/Admin/ScoreExchangeRequest/removebatch', 'proidlist'],
  ['/Admin/ScoreProductManageRequest/delProductExchangeRule', 'pidlist'],
])
export function changeScoreShelf(
  db: Ledger,
  actor: Profile | undefined,
  method: string,
  path: string,
  body?: string,
  contentType?: string,
) {
  if (
    actor?.scope !== 'admin' ||
    !actor.permissions.includes('member:points') ||
    !actor.permissions.includes('product:write')
  )
    fail(403, '当前账号不能管理积分商品')
  if (method !== 'POST') fail(405, '请使用 POST 管理积分商品')
  if (contentType?.split(';')[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded')
    fail(415, '请用表单提交积分商品编号')
  const key = forms.get(path) ?? fail(404, '未找到积分商品操作')
  const form = new URLSearchParams(body)
  if (!form.has(key)) fail(400, '请提供 ' + key)
  const keys = [...new Set(form.get(key)!.split(','))].sort()
  const selected: StockedProduct[] = []
  if (keys.length > 100) return { errCode: 10001, errMsg: '单次最多处理 100 件商品' }
  const publish = path.endsWith('/onShelf')
  const drop = path.endsWith('/delProductExchangeRule')
  // 整批校验后一次提交，避免末行无效时留下半批货架变化。
  for (const id of keys) {
    if (!id || id.length > 32) return { errCode: 10001, errMsg: '商品编号无效' }
    const product =
      db.catalog.find((p) => p.id === id && !p.recycledAt) ?? fail(404, '未找到该商品，请刷新列表')
    if (
      publish &&
      (!product.exchangeEnabled || !product.exchangeRules?.some((r) => r.enabled && r.points > 0))
    )
      return { errCode: 10004, errMsg: '请先启用至少一个会员等级的兑换规则' }
    selected.push(product)
  }
  const now = Math.floor(Date.now() / 1000)
  for (const product of selected) {
    if (drop) {
      removeScoreRules(db, product)
      product.score_onshelf ??= product.exchangeEnabled ? 1 : 0
      product.exchangeEnabled = false
      product.exchangeRules = ([1, 2, 3] as const).map((level) => ({ level, points: 0, enabled: false }))
    } else {
      product.score_onshelf = publish ? 1 : 0
      product.score_onshelf_time = publish ? now : -1
    }
  }
  return { errCode: 0, errMsg: 'ok', data: true }
}
