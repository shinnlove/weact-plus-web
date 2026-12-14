/** MerchantOrderSearch 本页实际使用的字段。rtel 与 searchcondition 可以同时提交。 */
export interface MerchantOrderQuery {
  searchcondition: 'customer_tel' | 'receive_tel' | 'receive_status' | 'normal_status'
  searchcontent: string
  rtel?: string
}

/** MerchantOrderVO 的查询投影，交易操作仍需要订单版本、明细和操作权限。 */
export interface MerchantOrderHit {
  order_id: string
  visual_number: string
  customer_tel?: string | null
  receive_tel?: string | null
  receive_status?: number | null
  status_flag: number
  normal_status?: number | null
}

export interface MerchantOrderPage {
  total: number
  rows: MerchantOrderHit[]
}

type Search = (query: MerchantOrderQuery, page: number, rows: number) => Promise<MerchantOrderPage>

// 原表格网格按服务端分页。取全匹配的订单编号后再和门店、日期、交易状态取交集。
export async function merchantMatches(
  search: Search,
  query: MerchantOrderQuery,
  current: () => boolean,
) {
  const hits = new Map<string, MerchantOrderHit>()
  for (let page = 1; current(); page++) {
    const { total, rows } = await search(query, page, 100)
    if (!current()) break
    if (!Number.isSafeInteger(total) || total < 0 || !Array.isArray(rows))
      throw new Error('未取得订单查询结果')
    for (const row of rows) {
      if (!row.order_id || hits.has(row.order_id)) throw new Error('订单列表已变更，请刷新后重试')
      hits.set(row.order_id, row)
    }
    if (hits.size === total) return hits
    if (!rows.length || hits.size > total) throw new Error('订单列表已变更，请刷新后重试')
  }
}
