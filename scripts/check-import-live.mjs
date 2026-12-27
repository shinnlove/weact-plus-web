// 仅在已装入 scripts/fixtures/check-inventory-live.sql 的本机 --demo 隔离库中执行。
// 新建一款两规格服装，不修改夹具商品或分类。
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { expect as base } from '@playwright/test'
import { launch, login } from './live-browser.mjs'

const expect = base.configure({ timeout: 30000 })
const browser = await launch()
const code = 'IMP' + Date.now().toString(36).toUpperCase()
const leaf = '外套演练'
const failures = []
const writes = []
let page

const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
const endpoint = (name) => '/Admin/ProductManageRequest/' + name

async function download(locator) {
  const [file] = await Promise.all([page.waitForEvent('download'), locator.click()])
  assert.equal(await file.failure(), null)
  return readFile(await file.path())
}

async function response(name) {
  const res = await page.waitForResponse(
    (r) => new URL(r.url()).pathname === endpoint(name) && r.request().method() === 'POST',
  )
  assert.equal(res.status(), 200, name)
  const body = await res.json()
  assert.equal(body.errCode, 0, name + ' ' + (body.errMsg || ''))
  return { data: body.data, request: res.request() }
}

async function importClothing() {
  await page.locator('.entries a[href="#/import"]').click()
  await expect(page.getByRole('heading', { name: '批量导入商品' })).toBeVisible()
  const header = (await download(button('下载 CSV 模板'))).toString('utf8').trimEnd()
  assert.equal(header.trim().split(',').length, 12)
  const cells = ['蓝,S,4,001', '绿,L,6,002'].map(
    (sku) => code + ',导入联调' + code + ',通用,棉,0.2,89,79,' + sku + ',件',
  )
  const choose = (rows) =>
    page.locator('input[type=file]').setInputFiles({
      name: 'catalog.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from([header, ...rows].join('\r\n') + '\r\n'),
    })
  await choose([cells[0], cells[0]])
  await expect(page.getByText(/颜色和尺码重复/)).toBeVisible()
  await expect(button('确认导入')).toBeDisabled()
  await choose(cells)
  await expect(page.locator('.preview-head')).toContainText('预检通过，将新增 1 款商品，共 2 个 SKU')
  await button('确认导入').click()
  await expect(page.locator('.el-message-box')).toContainText('共 2 个 SKU')
  assert.deepEqual(writes, [], '预检和弹窗确认前不应写入')
  const [upload, receipt] = await Promise.all([
    response('csvBatchHandle'),
    response('batchProductHandle'),
    button('确认新增', page.locator('.el-message-box')).click(),
  ])
  assert.ok(upload.data.relativepath)
  assert.equal(new URLSearchParams(receipt.request.postData()).get('csvpath'), upload.data.relativepath)
  assert.deepEqual([receipt.data.product_count, receipt.data.sku_count], [1, 2])
  await expect(page.getByRole('heading', { name: '导入成功' })).toBeVisible()
  console.log('统一导入页预检拦截重复规格，确认后导入 1 款 2 个规格并核对回执通过')
}

async function findProduct() {
  await page.getByLabel('检索商品').fill(code)
  const row = page.getByRole('row').filter({ hasText: code })
  await expect(row).toHaveCount(1)
  await expect(row.getByText('10', { exact: true })).toBeVisible()
  return row
}

async function publish() {
  await button('查看 ERP 台账').click()
  const row = await findProduct()
  await expect(row).toContainText('未分类')
  await expect(row).toContainText('已下架')
  const target = new URL(await row.locator('a.product').getAttribute('href'), page.url())
  const pid = new URLSearchParams(target.hash.split('?')[1]).get('productId')
  assert.ok(pid)
  await row.locator('.el-checkbox').first().click()
  await expect(row.getByRole('checkbox')).toBeChecked()
  const [categories] = await Promise.all([response('cloudNav'), button('归类并上架').click()])
  const category = categories.data.navlist.find((item) => item.nav_id === 'p1-inventory-a')
  assert.equal(category?.nav_name, leaf, '请先导入库存验收夹具')
  const dialog = page.getByRole('dialog', { name: '归类并上架' })
  await expect(dialog).toContainText(code)
  await expect(button('确认上架', dialog)).toBeDisabled()
  await dialog.getByRole('combobox', { name: '末级分类' }).press('Enter')
  await page.getByRole('option', { name: /外套演练$/ }).click()
  const [result] = await Promise.all([response('cloudOnshelf'), button('确认上架', dialog).click()])
  const form = new URLSearchParams(result.request.postData())
  assert.equal(form.get('navid'), category.nav_id)
  assert.equal(form.get('onshelflist'), pid)
  await expect(dialog).toBeHidden()
  await expect(row).toContainText(leaf)
  await expect(row).toContainText('在售')
  await page.reload()
  const saved = await findProduct()
  await expect(saved).toContainText(leaf)
  await expect(saved).toContainText('在售')
  await saved.locator('.el-table__expand-icon').click()
  const details = page.locator('.detail table tbody tr')
  await expect(details).toHaveCount(2)
  for (const [color, size, barcode, qty] of [
    ['蓝', 'S', '001', '4 件'],
    ['绿', 'L', '002', '6 件'],
  ]) {
    const cells = details.filter({ hasText: color }).locator('td')
    await expect(cells.nth(2)).toHaveText(size)
    await expect(cells.nth(3)).toHaveText(barcode)
    await expect(cells.nth(4)).toHaveText(qty)
  }
  console.log('ERP 归类上架并刷新后核对商品分类、在售状态、条码和双规格库存通过')
}

try {
  page = await login(browser, 'admin', 'merchant')
  page.on('pageerror', (e) => failures.push(e.message))
  page.on('response', (res) => {
    const path = new URL(res.url()).pathname
    if (res.status() >= 400 || path.startsWith('/api/') || res.fromServiceWorker())
      failures.push(res.status() + ' ' + path)
    if (res.request().method() !== 'POST') return
    if (!res.request().headers()['x-csrf-token']) failures.push('缺少 CSRF ' + path)
    if (['csvBatchHandle', 'batchProductHandle', 'cloudOnshelf'].map(endpoint).includes(path))
      writes.push(path)
  })
  await importClothing()
  await publish()
  for (const name of ['导出商品详情', '导出规格库存']) {
    const file = await download(page.getByRole('link', { name, exact: true }))
    assert.equal(file.subarray(0, 8).toString('hex'), 'd0cf11e0a1b11ae1')
    assert.ok(
      file.includes(Buffer.from(code)) || file.includes(Buffer.from(code, 'utf16le')),
      name + ' XLS 未包含本次导入的商品',
    )
  }
  assert.deepEqual(writes, ['csvBatchHandle', 'batchProductHandle', 'cloudOnshelf'].map(endpoint))
  assert.deepEqual(failures, [])
  console.log('ERP 两份 XLS 格式、导入货号和三次写入的 CSRF 校验通过')
} catch (error) {
  if (page)
    console.error(new URL(page.url()).hash, failures, await page.getByRole('alert').allTextContents())
  throw error
} finally {
  await browser.close()
}
