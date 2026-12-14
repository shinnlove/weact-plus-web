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
  return {
    storage: async (pid: string) =>
      (await send<Ajax<ScoreStorage>>(admin + 'getScoreProductStorage?' + form({ pid }))).data,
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
export function scoreMember(options: WireOptions) {
  const send = spring(options)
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
    sign: async (oid: string) =>
      (await send<Ajax<boolean>>(member + 'signExchangeReceiveOrder', form({ oid }))).data,
  }
}

// 旧演示单缺少 Java 所需的总部归属，取消也没有现行 Java 接口。仅演示环境附加本地历史与展示字段。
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
    for (let offset = 0; ; offset += 30) {
      const { data } = await send<Ajax<ScoreOrder[]>>(path + '?nextstart=' + offset)
      for (const row of data) {
        const line = row.items[0]
        if (!line) throw new Error('兑换单缺少明细，请核对 ' + row.order_id)
        const old = snapshots.get(row.order_id)
        rows.push({
          id: row.order_id,
          version: old?.version ?? row.normal_status,
          status:
            row.normal_status === 3 ? 'completed' : row.normal_status === 2 ? 'delivered' : 'pending',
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
          productId: line.product_id,
          productName: line.product_name,
          amount: line.amount,
          color: line.pro_color,
          size: line.pro_size,
          skuId: old?.skuId ?? '',
          code: old?.code ?? line.product_id,
          image: old?.image ?? '',
          deliveredAt: old?.deliveredAt,
          completedAt: old?.completedAt,
        })
      }
      if (data.length < 30) break
    }
    return [...rows, ...details.filter((x) => x.storeId !== 'cloud' || x.status === 'cancelled')].sort(
      (a, b) => b.createdAt.localeCompare(a.createdAt),
    )
  }
}
