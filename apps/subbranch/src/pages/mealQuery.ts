import type { BranchMeal, MerchantApi } from '@weact/api'

export type MealFilter = 'all' | '0' | '1' | 'returned'
type MealQuery = { page: number; size: number; number: string; filter: MealFilter }
type Result = { rows: BranchMeal[]; total: number; page: number }
const batch = 100
const lastPage = (total: number, size: number) => Math.max(1, Math.ceil(total / size))

function matches(row: BranchMeal, filter: MealFilter) {
  if (row.fullyReturned) return filter === 'returned'
  return filter !== 'returned' && row.receive_status === Number(filter)
}

// Java 只按展示编号过滤。全部餐单仍用原分页，有状态条件时才汇总本店可见的编号匹配范围。
// 跨请求没有快照号。多页时复核有序主键和状态，变动、缺页或重复时有限重试，不展示残缺总数。
export async function readMealPage(
  list: MerchantApi['branchMeals']['list'],
  query: MealQuery,
  current: () => boolean = () => true,
): Promise<Result | undefined> {
  const { size, number, filter } = query
  const filtered = filter !== 'all'
  const limit = filtered ? batch : size
  let page = query.page
  let previous: string[] | undefined
  for (let attempt = 0; attempt < 3; attempt++) {
    const ids = new Set<string>()
    const signature: string[] = []
    const matchesInOrder: BranchMeal[] = []
    let expected: number | undefined
    for (let part = filtered ? 1 : page; ; part++) {
      if (!current()) return
      const { rows, total } = await list(part, limit, number)
      if (!current()) return
      if (!Number.isSafeInteger(total) || total < 0 || !Array.isArray(rows))
        throw new Error('餐单分页格式异常。')
      const last = lastPage(total, limit)
      if (filtered && last > 100000) throw new Error('超出可查询范围，请先输入订单编号缩小范围。')
      if (!filtered && page > last) {
        page = last
        break
      }
      expected ??= total
      for (const row of rows) if (row.order_id) ids.add(row.order_id)
      if (
        total !== expected ||
        rows.length !== Math.min(limit, total - (part - 1) * limit) ||
        ids.size !== (filtered ? (part - 1) * limit : 0) + rows.length
      ) {
        previous = undefined
        break
      }
      if (!filtered) return { rows, total, page }
      matchesInOrder.push(...rows.filter((r) => matches(r, filter)))
      signature.push(JSON.stringify(rows.map((r) => [r.order_id, r.receive_status, !!r.fullyReturned])))
      if (part < last) continue
      const stable = previous?.length === last && signature.every((s, i) => s === previous?.[i])
      if (last > 1 && !stable) {
        previous = signature
        break
      }
      page = Math.min(page, lastPage(matchesInOrder.length, size))
      return {
        total: matchesInOrder.length,
        page,
        rows: matchesInOrder.slice((page - 1) * size, page * size),
      }
    }
  }
  throw new Error('餐单在查询期间有变化或分页不完整，请重新查询。')
}
