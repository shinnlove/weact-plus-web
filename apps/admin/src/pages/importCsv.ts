import type { ImportRow } from '@weact/api'

export const headers = [
  '商品编号',
  '商品名称',
  '性别',
  '质地',
  '重量',
  '吊牌价',
  '现售价',
  'SKU颜色',
  'SKU尺码',
  '库存量',
  '条形码',
  '单位',
]
export const examples = [
  [
    'NZ 12506',
    '直筒牛仔裤',
    '通用',
    '牛仔布',
    '0.70',
    '399.00',
    '179.00',
    '蓝色',
    '27',
    '12',
    '001258060027',
    '条',
  ],
  [
    'NZ 12506',
    '直筒牛仔裤',
    '通用',
    '牛仔布',
    '0.70',
    '399.00',
    '179.00',
    '蓝色',
    '28',
    '8',
    '001258060028',
    '条',
  ],
]
export const maxRows = 500

export function encodeCsv(rows: (string | number)[][]) {
  function cell(value: string | number) {
    const text = String(value)
    // Quoting alone does not prevent spreadsheet formula evaluation.
    const unsafe = /^[\s\u200b]*[=+@-]|^[\t\r\n]/u.test(text.normalize('NFKC'))
    return '"' + (unsafe ? "'" : '') + text.replaceAll('"', '""') + '"'
  }
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n')
}

export function downloadCsv(filename: string, rows: (string | number)[][]) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([encodeCsv(rows)], { type: 'text/csv;charset=utf-8' }))
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export function decodeCsv(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    // Some legacy Windows spreadsheets save CSV in GBK by default.
    try {
      return new TextDecoder('gb18030', { fatal: true }).decode(buffer)
    } catch {
      throw new Error('无法读取文件编码，请另存为 CSV UTF-8 后重试。')
    }
  }
}

type RecordLine = { line: number; cells: string[]; errors: string[] }
export type PreviewRow = RecordLine & { row?: ImportRow }

// Track physical line numbers even when a quoted field spans several lines.
export function parseCsv(input: string): RecordLine[] {
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const records: RecordLine[] = []
  let line = 1,
    start = 1
  let cells: string[] = []
  let value = ''
  let quoted = false,
    closed = false
  let invalid = ''
  function finish() {
    if (!cells.length && !value.trim() && !invalid && !closed) return
    if (records.length > maxRows) throw new Error('每次最多导入 500 行 SKU，请拆分文件。')
    records.push({ line: start, cells: [...cells, value], errors: invalid ? [invalid] : [] })
  }
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        value += '"'
        i++
      } else if (char === '"') {
        quoted = false
        closed = true
      } else {
        value += char
        if (char === '\n') line++
      }
    } else if (char === ',' || char === '\n') {
      if (char === ',') {
        if (cells.length < headers.length) cells.push(value)
      } else {
        finish()
        cells = []
        invalid = ''
        start = ++line
      }
      value = ''
      closed = false
    } else if (char === '"' && !value && !closed) {
      quoted = true
    } else {
      if (closed || char === '"') invalid = '双引号位置有误，字段中的双引号须写成两个双引号'
      value += char
    }
  }
  if (quoted) invalid = '双引号未闭合'
  finish()
  return records
}

function checkFields(cells: string[], errors: string[]): ImportRow | undefined {
  if (cells.length !== headers.length) {
    errors.push('列数不符，应为 12 列。含英文逗号的内容请用双引号包围')
    return
  }
  const [code, name, sex, material, weight, originalPrice, price, color, size, stock, barcode, unit] =
    cells
  for (const [index, max] of [
    [0, 40],
    [1, 80],
    [3, 80],
    [7, 24],
    [8, 24],
    [10, 40],
    [11, 10],
  ]) {
    if (!cells[index] && index !== 3 && index !== 10) errors.push(headers[index] + '不能为空')
    if (cells[index].length > max) errors.push(headers[index] + '最多 ' + max + ' 个字符')
  }
  if (!['男', '女', '通用'].includes(sex)) errors.push('性别应为男、女或通用')
  for (const index of [4, 5, 6]) {
    const raw = cells[index]
    if (!/^\d+(?:\.\d{1,2})?$/.test(raw) || Number(raw) > 999999.99 || (index === 6 && !Number(raw))) {
      errors.push(headers[index] + '应为 ' + (index === 6 ? '0.01' : '0') + '～999999.99，最多两位小数')
    }
  }
  if (!/^\d+$/.test(stock) || Number(stock) > 999999) errors.push('库存量应为 0～999999 的整数')
  if (errors.length) return
  return {
    code,
    name,
    sex: sex as ImportRow['sex'],
    material,
    weight: Number(weight),
    originalPrice: Number(originalPrice),
    price: Number(price),
    color,
    size,
    stock: Number(stock),
    barcode,
    unit,
  }
}

export function previewCsv(input: string, existingCodes: string[]): PreviewRow[] {
  const [header, ...records] = parseCsv(input)
  if (!header) throw new Error('文件为空，请选择已填写的 CSV。')
  if (
    header.errors.length ||
    header.cells.length !== headers.length ||
    header.cells.some((value, i) => value.trim() !== headers[i])
  ) {
    throw new Error('第 ' + header.line + ' 行表头不匹配，请使用模板中的 12 列并保留原有顺序。')
  }
  if (!records.length) throw new Error('文件只有表头，请至少填写一行 SKU。')
  const existing = new Set(existingCodes.map((code) => code.trim().toUpperCase()))
  const groups = new Map<string, { row: ImportRow; line: number }>()
  const combinations = new Map<string, number>()
  const fields = ['name', 'sex', 'material', 'weight', 'originalPrice', 'price', 'unit'] as const
  return records.map(({ line, cells: raw, errors }) => {
    const cells = raw.map((field) => field.trim())
    const row = checkFields(cells, errors)
    const key = cells[0].toUpperCase()
    if (existing.has(key)) errors.push('商品编号已存在，不能覆盖现有商品')
    if (row) {
      const first = groups.get(key)
      if (!first) groups.set(key, { row, line })
      else if (fields.some((field) => first.row[field] !== row[field])) {
        errors.push('同款基础信息与第 ' + first.line + ' 行不一致')
      }
      const spec = JSON.stringify([key, row.color, row.size]).toUpperCase()
      if (combinations.has(spec)) errors.push('与第 ' + combinations.get(spec) + ' 行的颜色和尺码重复')
      else combinations.set(spec, line)
    }
    return { line, cells, errors, row: errors.length ? undefined : row }
  })
}
