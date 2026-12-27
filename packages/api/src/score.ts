import type { Product } from './types'
import type { MemberLevel } from './members'
import type { Redemption } from './aftercare'
import { spring, type WireOptions } from './trade'

export interface ScoreRule {
  rule_id: string
  member_level: MemberLevel
  score_amount: number
  is_use: 0 | 1
}
export interface ScoreSku {
  sizecolor_id: string
  skuId: string
  product_color: string
  product_size: string
  available: number
  sku_storage_left: number
  score_sell_amount: number
}
export interface ScoreStorage {
  skulist: ScoreSku[]
  detaillist: ScoreSku[]
  scorearealist: ScoreRule[]
}
export type ScoreItem = Omit<ScoreRule, 'is_use'> & { product_id: string }
export type ScoreOffer = ScoreItem & {
  product_name: string
  product_number: string
  macro_path: string
  product_type: number
}
export type ScoreDetail = ScoreItem & {
  product_name: string
  product_type: number
  html_description: string
  units: string
  preview_images: { macro_path: string; micro_path: string }[]
  skulist: ScoreSku[]
}
export type ScoreDraft = {
  key: string
  line: ScoreItem & { amount: number; skuId: string }
} & (
  { sendType: 0; deliveryId: string } | { sendType: 1; receiveName: string; receiveCellphone: string }
)
export interface ScoreOrder {
  order_id: string
  visual_number: string
  order_time: number
  score_pay: number
  logistics_method: number
  normal_status: number
  cancel_reason?: string
  tracking_number: string | null
  receive_person: string
  receive_tel: string
  receive_address: string
  items: {
    order_id: string
    product_id: string
    product_name: string
    pro_color: string
    pro_size: string
    amount: number
    unit_score: number
  }[]
}
type Ajax<T> = { errCode: number; errMsg: string; data: T }
const admin = '/Admin/ScoreProductManageRequest/'
const member = '/Home/ExchangeOrder/'
function form(input: Record<string, string | number>) {
  return new URLSearchParams(Object.entries(input).map(([k, v]) => [k, String(v)]))
}

export function scoreAdmin(options: WireOptions) {
  const send = spring(options)
  const storage = async (pid: string) =>
    (await send<Ajax<ScoreStorage>>(admin + 'getScoreProductStorage?' + form({ pid }))).data
  return {
    storage,
    async catalog(includeOrdinaryProducts = true): Promise<Product[]> {
      type Listing = Pick<
        ScoreOffer,
        'product_id' | 'product_name' | 'product_number' | 'macro_path'
      > & { current_price: number; score_onshelf: 0 | 1; score_onshelf_time: number }
      const products: Product[] = []
      const listings = new Map<string, Listing>()
      // 积分列表只含已启用的规则，关闭最后一档后仍须能在普通商品目录找到并重新设置。
      for (let nextstart = 0; includeOrdinaryProducts; nextstart += 100) {
        try {
          const { data } = await send<Ajax<Omit<Listing, 'score_onshelf' | 'score_onshelf_time'>[]>>(
            '/Admin/ProductManageRequest/getAllProduct?' + form({ nextstart }),
          )
          for (const row of data)
            listings.set(row.product_id, { ...row, score_onshelf: 0, score_onshelf_time: -1 })
          if (data.length < 100) break
        } catch (error) {
          if ((error as { status?: number }).status !== 403) throw error
          break
        }
      }
      // 只获积分权限的账号仍可管理原先的商品。货架独立于规则状态。
      for (const url of [
        admin + 'getAllProduct',
        '/Admin/ScoreExchangeRequest/getScoreExchangeProduct',
      ]) {
        for (let page = 1; ; page++) {
          const { rows, total } = await send<{ rows: Listing[]; total: number }>(
            url + '?' + form({ page, rows: 100 }),
          )
          for (const row of rows) listings.set(row.product_id, row)
          if (!rows.length || page * 100 >= total) break
        }
      }
      const rows = [...listings.values()]
      // 老列表不附加规则及库存。限制展开并发，避免一个页面同时请求全库。
      for (let i = 0; i < rows.length; i += 5) {
        const batch = await Promise.all(
          rows.slice(i, i + 5).map(async (row): Promise<Product> => {
            const { skulist, scorearealist } = await storage(row.product_id)
            const exchangeRules = scorearealist.map((r) => ({
              level: r.member_level,
              enabled: r.is_use === 1,
              points: r.score_amount,
            }))
            return {
              id: row.product_id,
              code: row.product_number || '',
              name: row.product_name,
              category: '总部商品',
              price: row.current_price,
              image: row.macro_path || '',
              tags: [],
              description: '',
              active: true,
              warningThreshold: 0,
              score_onshelf: row.score_onshelf,
              score_onshelf_time: row.score_onshelf_time,
              exchangeRules,
              exchangeEnabled: exchangeRules.some((r) => r.enabled),
              skus: skulist.map((s) => ({
                id: s.skuId,
                color: s.product_color || '',
                size: s.product_size || '',
                stock: s.available,
                transit: 0,
              })),
            }
          }),
        )
        products.push(...batch)
      }
      return products
    },
    save: async (rule: Omit<ScoreRule, 'rule_id'> & { product_id: string }) =>
      (await send<Ajax<{ rule_id: string }>>(admin + 'saveRule', form(rule))).data,
    change: async (rule: Omit<ScoreRule, 'member_level'>) =>
      (await send<Ajax<boolean>>(admin + 'changeProductExchangeRule', form(rule))).data,
    deliver: async (oid: string, tracking_number = '') =>
      (
        await send<Ajax<boolean>>(
          '/Admin/ScoreProductManage/deliverConfirm',
          form({ oid, tracking_number }),
        )
      ).data,
  }
}
export function scoreMember(options: WireOptions, checkSession?: Parameters<typeof spring>[1]) {
  const send = spring(options, checkSession)
  return {
    offers: (querytype: number, nextstart = 0) =>
      send<Ajax<{ prolist: ScoreOffer[] }> & { nextstart: number }>(
        '/Home/MemberHandle/customerScoreShop?' + form({ querytype, nextstart }),
      ),
    detail: async (product_id: string, member_level: number) =>
      (
        await send<Ajax<ScoreDetail>>(
          '/Home/ProductView/scoreProductShow?' + form({ product_id, member_level }),
        )
      ).data,
    confirm: async ({ key, line, ...delivery }: ScoreDraft) =>
      (
        await send<Ajax<{ oid: string; score_pay: number }>>(
          member + 'orderConfirm',
          form({ shoppingListJson: JSON.stringify([line]), ...delivery }),
          key,
        )
      ).data,
    cancel: async (oid: string, reason: string) =>
      (await send<Ajax<boolean>>(member + 'cancel', form({ oid, reason }))).data,
    sign: async (oid: string) =>
      (await send<Ajax<boolean>>(member + 'signExchangeReceiveOrder', form({ oid }))).data,
  }
}

// 旧演示单缺少 Java 所需的总部归属。仅演示环境附加本地历史与展示字段。
export function scoreHistory(
  options: WireOptions,
  merchant: boolean,
  legacy: () => Promise<Redemption[]>,
) {
  const send = spring(options)
  const path = merchant ? '/Admin/ScoreProductManage/orderList' : member + 'myOrder'
  return async () => {
    const details = options.mock || options.adapter ? await legacy() : []
    const snapshots = new Map(details.map((x) => [x.id, x]))
    const rows: Redemption[] = []
    const seen = new Set<string>()
    for (let offset = 0; ; offset += 30) {
      const { data } = await send<Ajax<ScoreOrder[]>>(path + '?nextstart=' + offset)
      for (const row of data) {
        if (seen.has(row.order_id)) throw Error('兑换记录已变化，请刷新后查看')
        seen.add(row.order_id)
        const line = row.items[0]
        const old = snapshots.get(row.order_id)
        rows.push({
          id: row.order_id,
          visualNumber: row.visual_number,
          scoreLines: row.items.map((item) => ({
            name: item.product_name || item.product_id,
            color: item.pro_color || '',
            size: item.pro_size || '',
            amount: item.amount,
            unitPoints: item.unit_score,
          })),
          canCancel:
            row.normal_status === 1 &&
            row.items.length === 1 &&
            line.amount > 0 &&
            row.score_pay > 0 &&
            line.unit_score * line.amount === row.score_pay,
          version: old?.version ?? row.normal_status,
          reason: row.cancel_reason || old?.reason,
          status:
            row.normal_status === -1
              ? 'cancelled'
              : row.normal_status >= 3
                ? 'completed'
                : row.normal_status === 2
                  ? 'delivered'
                  : 'pending',
          storeId: 'cloud',
          storeName: '总部积分商城',
          createdAt: new Date(row.order_time * 1000).toISOString(),
          points: row.score_pay,
          levelName: old?.levelName ?? '',
          receiver: row.receive_person,
          address: row.receive_address,
          phone: row.receive_tel,
          trackingNo: row.tracking_number || undefined,
          deliveryMethod: row.logistics_method === 1 ? 'pickup' : 'express',
          productId: line?.product_id ?? '',
          productName: line?.product_name || line?.product_id || '历史兑换单（明细缺失）',
          amount: line?.amount,
          color: line?.pro_color || '',
          size: line?.pro_size || '',
          skuId: old?.skuId ?? '',
          code: old?.code ?? line?.product_id ?? '',
          image: old?.image ?? '',
          deliveredAt: old?.deliveredAt,
          completedAt: old?.completedAt,
        })
      }
      if (data.length < 30) break
    }
    return [
      ...rows,
      ...details.filter((x) => !seen.has(x.id) && (x.storeId !== 'cloud' || x.status === 'cancelled')),
    ].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }
}
