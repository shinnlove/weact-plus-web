import type { Movement, Product } from '@weact/api'

export const available = (p: Product) => p.skus.reduce((total, item) => total + item.stock, 0)
export const transit = (p: Product) => p.skus.reduce((total, item) => total + item.transit, 0)
export const quantity = (m: Movement) => m.lines.reduce((total, item) => total + item.quantity, 0)
export const lowStock = (p: Product) => p.warningThreshold > 0 && available(p) <= p.warningThreshold
export function matchesInventory(p: Product, keyword: string) {
  const term = keyword.trim().toLowerCase()
  return (
    !term ||
    [p.name, p.code, ...p.skus.flatMap((s) => [s.id, s.barcode ?? ''])].some((s) =>
      s.toLowerCase().includes(term),
    )
  )
}
export const saleState = (p: Product) => (!p.active ? '已下架' : available(p) ? '在售' : '缺货')
export const price = (n: number) =>
  n.toLocaleString('zh-CN', {
    style: 'currency',
    currency: 'CNY',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })
export const errorText = (error: unknown) =>
  error instanceof Error && error.message ? error.message : '暂时无法连接服务，请稍后重试。'

// 电子表格会执行以公式前缀开头的文本。导出时转义外部字段并保留中文。
function csvCell(value: string | number) {
  const raw = String(value)
  const text = typeof value === 'string' && /^[\s\uFEFF]*[=+@-]/.test(raw) ? "'" + raw : raw
  return '"' + text.replace(/"/g, '""') + '"'
}

export function downloadInventory(store: string, products: Product[]) {
  const lines = [
    [
      '门店',
      '货号',
      '名称',
      '分类',
      '状态',
      '本店售价（元）',
      '规格编码',
      '颜色',
      '尺码',
      '本店可用',
      '在途',
      '本店已售',
      '条形码',
      '整款预警值',
      '整款预警状态',
    ].join(','),
  ]
  for (const p of products) {
    for (const sku of p.skus) {
      lines.push(
        [
          store,
          p.code,
          p.name,
          p.category,
          saleState(p),
          p.price,
          sku.id,
          sku.color,
          sku.size,
          sku.stock,
          sku.transit,
          sku.sold ?? 0,
          sku.barcode ?? '',
          p.warningThreshold,
          p.warningThreshold === 0 ? '未开启' : lowStock(p) ? '预警' : '正常',
        ]
          .map(csvCell)
          .join(','),
      )
    }
  }
  const href = URL.createObjectURL(
    new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
  )
  const link = document.createElement('a')
  link.href = href
  link.download = store + '-库存-' + new Date().toLocaleDateString('sv-SE') + '.csv'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(href), 1500)
}
