// 仅从本人未结堂食的历史记录带回，桌号用于显示，不能据此合并餐单。
export interface Addition {
  sessionId: string
  table: string
}

// Java CateMenuPageController 接受新旧链接。只解析业务参数，顾客身份来自登录会话。
const reviewKey = 'weact:review:route:cateindustry'
function entryUrl() {
  if (__WEACT_BACKEND__ === 'offline' && location.href === 'about:srcdoc') {
    const route = sessionStorage.getItem(reviewKey)
    sessionStorage.removeItem(reviewKey)
    if (route) return new URL(route, 'https://offline.invalid/')
  }
  return new URL(location.href)
}

export function menuEntry(demo: boolean) {
  const url = entryUrl()
  const query = url.searchParams
  const mark = url.hash.indexOf('?')
  if (mark !== -1)
    new URLSearchParams(url.hash.slice(mark + 1)).forEach((value, key) => query.append(key, value))
  let entryError = ''
  function parameter(...keys: string[]) {
    const values = keys.flatMap((key) => query.getAll(key)).filter(Boolean)
    if (new Set(values).size > 1) entryError = '点餐链接参数冲突，请核对门店链接。'
    const value = values[0] ?? ''
    if (value.length > 32 || value.trim() !== value || /[\x00-\x1f\x7f-\x9f]/.test(value))
      entryError = '点餐链接参数无效，请重新扫码。'
    return value
  }
  const tableId = parameter('tid', 'table_id')
  const eid = parameter('e_id', 'eid') || (demo ? 'demo-cafe' : '')
  // 普通演示入口直达示例店，带桌号的链接必须指明消费门店。
  const branchId =
    parameter('sid', 'subbranch_id') || (demo && eid === 'demo-cafe' && !tableId ? 'cafe-jinhua' : '')
  const navId = parameter('nav_id', 'nav')
  const category = parameter('category')
  if (tableId && !branchId && !entryError) entryError = '请先选择就餐门店，再确认桌号。'
  return {
    initialRoute: url.hash.slice(1) || url.pathname + url.search,
    eid,
    branchId,
    navId,
    category,
    tableId,
    entryError,
    example: demo && eid === 'demo-cafe' && branchId === 'cafe-jinhua',
  }
}

export function clearTableParameter() {
  if (location.protocol === 'about:') return
  const url = new URL(location.href)
  const mark = url.hash.indexOf('?')
  const hashQuery = new URLSearchParams(mark < 0 ? '' : url.hash.slice(mark + 1))
  for (const key of ['tid', 'table_id']) {
    url.searchParams.delete(key)
    hashQuery.delete(key)
  }
  if (mark >= 0) url.hash = url.hash.slice(0, mark) + (hashQuery.size ? '?' + hashQuery : '')
  // file: 页面可能禁止改写查询串。此时重新加载仍必须由用户显式确认。
  try {
    history.replaceState(history.state, '', url)
  } catch {}
}
