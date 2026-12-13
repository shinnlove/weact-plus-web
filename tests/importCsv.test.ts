import test from 'node:test'
import assert from 'node:assert/strict'
import {
  decodeCsv,
  encodeCsv,
  examples,
  headers,
  parseCsv,
  previewCsv,
} from '../apps/admin/src/pages/importCsv'

const file = (...lines: string[][]) => encodeCsv([headers, ...lines])
const replace = (i: number, value: string, row = examples[0]) => row.map((s, j) => (i === j ? value : s))

test('12 列 CSV 兼容引号、英文逗号、前导零和多行单元格，报错保留物理行号', () => {
  const name = '宽松,"秋冬"\n牛仔裤'
  const raw = file(
    replace(0, '000125', replace(1, name)),
    replace(0, '000125', replace(1, name, examples[1])),
  )
  const result = previewCsv(raw, [])
  assert.deepEqual(
    result.map((r) => r.line),
    [2, 4],
  )
  assert.equal(result[0].row?.code, '000125')
  assert.equal(result[0].row?.barcode, '001258060027')
  assert.equal(result[1].row?.name, name)
  assert.equal(result[1].row?.price, 179)
  assert.equal(result[1].row?.weight, 0.7)
  assert.equal(decodeCsv(Uint8Array.of(0xc9, 0xcc, 0xc6, 0xb7).buffer), '商品')
})

test('导入检查同款属性、已存在货号、色码重复和非整数库存', () => {
  const issue = (line: string[]) => previewCsv(file(examples[0], line), [])[1].errors.join()
  assert.match(issue(replace(6, '20', examples[1])), /同款/)
  assert.match(issue(replace(0, 'nz 12506')), /重复/)
  for (const raw of ['-1', '1.5', '1e2', '1000000', '']) assert.match(issue(replace(9, raw)), /库存/)
  for (const raw of ['0', '1.001', '-2', '1e3']) assert.match(issue(replace(6, raw)), /现售价/)
  assert.match(previewCsv(file(...examples), ['nz 12506'])[0].errors.join(), /已存在/)
  assert.equal(previewCsv(file(replace(3, '', replace(10, ''))), [])[0].row?.barcode, '')
})

test('缺列、表头错误、破损引号与超限文件不能提交', () => {
  assert.throws(() => previewCsv(file(), []), /表头/)
  assert.throws(() => previewCsv('商品编号,商品名称\nA,B', []), /12 列/)
  assert.match(previewCsv(file(examples[0].slice(1)), [])[0].errors.join(), /列数/)
  assert.match(previewCsv(file() + '\n"未闭合', [])[0].errors.join(), /未闭合/)
  assert.throws(() => previewCsv(file(...Array(501).fill(examples[0])), []), /500/)
  assert.equal(previewCsv(file(...Array(500).fill(examples[0])), []).length, 500)
})

test('导出阻止公式注入并对双引号转义', () => {
  const unsafe = ['=1+1', ' +1', '-5', '@SUM(A1)', '\t1', '＝1', '"引号",逗号']
  const text = encodeCsv([unsafe])
  assert.ok(text.startsWith('\uFEFF'))
  assert.deepEqual(
    parseCsv(text)[0].cells,
    unsafe.map((s, i) => (i === 6 ? s : "'" + s)),
  )
})
