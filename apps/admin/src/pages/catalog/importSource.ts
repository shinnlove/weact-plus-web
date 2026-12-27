import { spring, type ImportRow, type MerchantApi, type ProductKind, type Profile } from '@weact/api'
import { headers, previewCsv, downloadCsv, examples } from '../importCsv'
import { balances, ledger, productPath, productPost } from './productSource'

export async function previewImport(text: string, api: MerchantApi, profile: Profile) {
  if (__WEACT_BACKEND__ !== 'api') {
    const [items, recycled] = await Promise.all([
      api.products(),
      profile.permissions.includes('product:recycle') ? api.recycledProducts() : [],
    ])
    return previewCsv(
      text,
      [...items, ...recycled].map((p) => p.code),
    )
  }
  // 在线预检只需货号，避免为库内每个商品分别请求规格。
  const rows = previewCsv(
    text,
    (await ledger()).map((p) => p.product_number || ''),
  )
  const codes = new Map<string, string>()
  for (const line of rows) {
    const row = line.row
    if (!row) continue
    const key = row.code.toUpperCase()
    if (codes.has(key) && codes.get(key) !== row.code) line.errors.push('同款商品编号的大小写须一致')
    codes.set(key, row.code)
    for (const [index, max] of [
      [0, 32],
      [1, 50],
      [3, 50],
      [7, 5],
      [10, 50],
    ]) {
      if (!line.cells[index]) line.errors.push(headers[index] + '不能为空')
      else if (line.cells[index].length > max)
        line.errors.push(headers[index] + '最多 ' + max + ' 个字符')
    }
    if (row.originalPrice < row.price) line.errors.push('吊牌价不得低于现售价')
    if (line.errors.length) line.row = undefined
  }
  return rows
}

function uploadCsv(rows: ImportRow[]) {
  // 按预览内容重建 UTF-8 CSV，货号和条码始终按字符串传输，不能套用导出表格的公式转义。
  const data = [
    headers,
    ...rows.map((r) => [
      r.code,
      r.name,
      r.sex,
      r.material,
      r.weight,
      r.originalPrice,
      r.price,
      r.color,
      r.size,
      r.stock,
      r.barcode,
      r.unit,
    ]),
  ]
  return (
    '\uFEFF' +
    data
      .map((row) => row.map((value) => '"' + String(value).replaceAll('"', '""') + '"').join(','))
      .join('\r\n')
  )
}

export async function importProducts(rows: ImportRow[]) {
  if (!rows.length) throw Error('请选择已预检的商品文件')
  const send = spring({ token: () => '' })
  const form = new FormData()
  form.append('file', new Blob([uploadCsv(rows)], { type: 'text/csv;charset=utf-8' }), 'products.csv')
  const { data } = await send<{ data: { relativepath: string } }>(productPath + 'csvBatchHandle', form)
  if (!data?.relativepath) throw Error('未收到有效的上传凭据，请重新选择文件')
  const receipt = await productPost<{ product_count: number; sku_count: number }>('batchProductHandle', {
    csvpath: data.relativepath,
  })
  const codes = new Set(rows.map((r) => r.code))
  const warning = '请核对 ERP 台账，勿重复导入'
  if (receipt?.product_count !== codes.size || receipt.sku_count !== rows.length)
    throw Error('导入回执与预检数量不一致，' + warning)
  try {
    const imported = (await ledger()).filter((p) => codes.has(p.product_number))
    if (
      imported.length !== codes.size ||
      new Set(imported.map((p) => p.product_number)).size !== codes.size ||
      imported.some((p) => p.on_shelf !== 0 || p.nav_id !== '-1')
    )
      throw Error('商品状态未确认')
    for (let i = 0; i < imported.length; i += 4) {
      await Promise.all(
        imported.slice(i, i + 4).map(async (p) => {
          const saved = await balances(p.product_id)
          const expected = rows.filter((r) => r.code === p.product_number)
          if (
            saved.length !== expected.length ||
            expected.some(
              (r) =>
                !saved.some(
                  (s) =>
                    s.product_color === r.color &&
                    s.product_size === r.size &&
                    s.bar_code === r.barcode &&
                    Number(s.central_total_left) === r.stock,
                ),
            )
          )
            throw Error('规格未确认')
        }),
      )
    }
  } catch {
    throw Error('已收到导入回执，未能确认全部商品和库存。' + warning)
  }
  return { created: receipt.product_count, skuCount: receipt.sku_count }
}

export type Leaf = { id: string; name: string; kind: ProductKind }
export async function loadCategories(api: MerchantApi): Promise<Leaf[]> {
  if (__WEACT_BACKEND__ !== 'api') {
    const all = await api.categories()
    const parents = new Set(all.map((item) => item.parentId))
    return all.filter((c) => !parents.has(c.id))
  }
  const { navlist } = await productPost<{
    navlist: { nav_id: string; nav_name: string; nav_type: number; parent_name?: string }[]
  }>('cloudNav', {})
  return navlist
    .filter((c) => c.nav_type === 2 || c.nav_type === 5)
    .map((c) => ({
      id: c.nav_id,
      name: [c.parent_name, c.nav_name].filter(Boolean).join(' / '),
      kind: c.nav_type === 2 ? 'apparel' : 'general',
    }))
}

export function workbooks(profile: Profile, storeId: string) {
  if (!profile.permissions.includes('erp')) return []
  const path = '/Admin/ProductManage/exportProduct'
  const optval = storeId === 'cloud' ? '0' : storeId === 'online' ? '1' : storeId
  return [
    { href: path + '2', title: '导出商品详情', description: '全部商品详情（XLS）' },
    {
      href: path + '?' + new URLSearchParams({ optval }),
      title: '导出规格库存',
      description: '当前库存范围内全部商品（XLS）',
    },
  ]
}

export function downloadTemplate() {
  if (__WEACT_BACKEND__ !== 'api') return downloadCsv('商品批量导入模板.csv', [headers, ...examples])
  const link = document.createElement('a')
  link.href = productPath + 'csvTemplate'
  link.download = '商品批量导入模板.csv'
  link.click()
}

export function templateInstructions() {
  return __WEACT_BACKEND__ === 'api'
    ? '十二列均须填写，SKU 颜色最多 5 字，吊牌价不能低于现售价。'
    : '质地和条形码可留空。'
}
