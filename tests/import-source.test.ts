import assert from 'node:assert/strict'
import test from 'node:test'
import axios from 'axios'
import type { ImportRow } from '@weact/api'
import { parseCsv, headers } from '../apps/admin/src/pages/importCsv'

test('Java 导入仅提交预检内容，以凭据确认后核对未上架货号、规格及条码', async (t) => {
  const original = axios.defaults.adapter
  t.after(() => {
    axios.defaults.adapter = original
  })
  const operations: string[] = []
  let barcode = '00102'
  axios.defaults.adapter = async (config) => {
    const response = (data: unknown) => ({ config, data, status: 200, statusText: 'OK', headers: {} })
    if (config.url === '/auth/status') return response({ authenticated: true, csrfToken: 'test' })
    assert.equal(config.headers.get('X-CSRF-Token'), 'test')
    const action = config.url!.split('/').at(-1)!
    operations.push(action)
    switch (action) {
      case 'csvBatchHandle': {
        const file = (config.data as FormData).get('file') as File
        const lines = parseCsv(await file.text())
        assert.deepEqual(lines[0].cells, headers)
        assert.equal(lines[1].cells[0], '012')
        assert.equal(lines[1].cells[1], '外套,黑色')
        assert.equal(lines[1].cells[10], '00102')
        return response({ data: { relativepath: 'stage-1' } })
      }
      case 'batchProductHandle':
        assert.equal(new URLSearchParams(config.data).get('csvpath'), 'stage-1')
        return response({ data: { product_count: 1, sku_count: 1 } })
      case 'getAllProduct':
        return response({
          rows: [{ product_id: 'p', product_number: '012', nav_id: '-1', on_shelf: 0 }],
          total: 1,
        })
      case 'getProductStorage':
        return response({
          data: {
            detaillist: [
              { product_color: '黑色', product_size: 'S', central_total_left: 6, bar_code: barcode },
            ],
          },
        })
      default:
        throw Error('未预期的请求 ' + config.url)
    }
  }
  const input: ImportRow = {
    code: '012',
    name: '外套,黑色',
    color: '黑色',
    size: 'S',
    stock: 6,
    material: '棉',
    weight: 0.5,
    originalPrice: 100,
    price: 89,
    sex: '通用',
    barcode,
    unit: '件',
  }
  const { importProducts } = await import('../apps/admin/src/pages/catalog/importSource')
  assert.deepEqual(await importProducts([input]), { created: 1, skuCount: 1 })
  assert.deepEqual(operations, [
    'csvBatchHandle',
    'batchProductHandle',
    'getAllProduct',
    'getProductStorage',
  ])
  barcode = '102'
  await assert.rejects(importProducts([input]), /核对 ERP 台账/)
})
