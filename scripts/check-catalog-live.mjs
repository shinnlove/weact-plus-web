// 只在独立 --demo 数据库中运行。使用本轮登录后创建的分类、两款商品和临时邮费模板。
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { expect as base } from '@playwright/test'
import { launch, login } from './live-browser.mjs'
const expect = base.configure({ timeout: 15000 })
const browser = await launch()
const code = 'T' + Date.now().toString(36).toUpperCase()
const title = '库存联调' + code
const leaf = title + '外套'
const imported = code + 'CSV'
let page
const errors = []
const requests = new Set()
const control = (locator, key) => locator.locator('[name=' + key + ']')
const button = (name, parent = page) => parent.getByRole('button', { name, exact: true })
const link = (name, parent = page) => parent.getByRole('link', { name, exact: true })
const field = (key) => control(page, key)
const fill = async (values, parent = page) => {
  for (const [name, value] of Object.entries(values)) await control(parent, name).fill(String(value))
}
async function send(endpoint, click) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) => new URL(r.url()).pathname.endsWith('/' + endpoint) && r.request().method() === 'POST',
    ),
    click(),
  ])
  assert.equal(response.status(), 200, endpoint)
  // 保存后立刻跳转的表单通过目标页和重新打开编辑页核对。跳走后 Chromium 不再保留响应体。
  if (
    [
      'addCostumesConfirm',
      'editCostumesConfirm',
      'addPostageModeCfm',
      'editPostageModeCfm',
      'changeStatus',
      'delPostageMode',
    ].includes(endpoint)
  )
    return
  const result = await response.json()
  assert.ok(!Number(result.errCode), endpoint + ': ' + result.errMsg)
  return result.data ?? result
}
async function download(locator) {
  const [file] = await Promise.all([page.waitForEvent('download'), locator.click()])
  return readFile(await file.path())
}
async function createCategory(name, parent) {
  const form = page.locator('form').filter({ has: button('创建栏目') })
  await fill({ nav_name: name }, form)
  await control(form, 'nav_type_selected').selectOption('2')
  if (parent) await control(form, 'father_nav_selected').selectOption(parent)
  const id = await send('addNavConfirm', () => button('创建栏目').click())
  assert.equal(typeof id, 'string')
  await expect(page.locator('strong').filter({ hasText: name }).last()).toBeVisible()
  return id
}
async function categories() {
  await page.locator('.entries a[href="#/products"]').click()
  await button('商品分类').click()
  await expect(page.getByRole('heading', { name: '商品分类' })).toBeVisible()
  // 对原生表单单独进行兼容性验收。统一 Vue 表单另见 check-product-editor、check-import。
  await page.goto(new URL('/Admin/ProductManage/productView', page.url()).href)
  await readyLedger()
  await link('商品分类').click()
  const root = await createCategory(title)
  const category = await createCategory(leaf, root)
  await page.goto(new URL('/Admin/ProductManage/productView', page.url()).href)
  console.log('已通过商城导航新增两级商品分类')
  return category
}
let imagePath
async function createProduct(id) {
  await readyLedger()
  await link('＋ 添加商品').click()
  await page.locator('button[value="2"]').click()
  await field('nav_id').selectOption(id)
  await fill({
    product_name: title,
    product_number: code,
    material: '纯棉',
    units: '件',
    original_price: 99,
    current_price: 69,
    weight: 0.4,
    html_description: '<p>商品图文验收</p>',
    retamo: 18,
  })
  await field('sex').selectOption('2')
  await field('cutinp').selectOption('1')
  await field('expinp').selectOption('1')
  await field('proper').fill('8.5')
  await page.locator('#new-sku').click()
  for (const [i, color] of ['红', '蓝'].entries()) {
    await fill(
      { colorList: color, sizeList: i ? 'M' : 'S', amountList: i ? 4 : 6, codeList: '00' + code + i },
      page.locator('#skus tr').nth(i),
    )
  }
  const image = {
    name: 'sample.png',
    mimeType: 'image/png',
    buffer: await page.locator('h1').screenshot(),
  }
  await send('productImageUpload', () => page.locator('#image').setInputFiles(image))
  await expect(page.locator('#gallery img')).toBeVisible()
  await send('addCostumesConfirm', () => button('保存商品').click())
  const main = page.locator('main')
  await expect(main).toContainText(title)
  await expect(page.locator('#hero')).toHaveJSProperty('complete', true)
  assert.ok(await page.locator('#hero').evaluate((img) => img.naturalWidth > 0))
  imagePath = new URL(await page.locator('#hero').getAttribute('src'), page.url()).pathname
  assert.match(imagePath, /^\/media\/product-file\/[a-f0-9]{32}$/)
  for (const text of [leaf, /按比例提成 8\.5(0)?%/, '18 分', '2 个 SKU', '00' + code + '1'])
    await expect(main).toContainText(text)
  await link('编辑商品').click()
  await page.waitForLoadState('networkidle')
  await expect(field('material')).toHaveValue('纯棉')
  await expect(field('expinp')).toHaveValue('1')
  await expect(field('sex')).toHaveValue('2')
  await expect(field('retamo')).toHaveValue('18')
  await field('cutinp').selectOption('2')
  await fill({ proamo: 5, retamo: 22 })
  await send('editCostumesConfirm', () => button('保存商品').click())
  await expect(main).toContainText('22 分')
  await link('编辑商品').click()
  await page.waitForLoadState('networkidle')
  await expect(field('cutinp')).toHaveValue('2')
  assert.equal(Number(await field('proamo').inputValue()), 5)
  await link('返回商品台账').click()
  console.log('商品属性、封面、双 SKU、条形码、百分比/固定提成与返分回读通过')
}
async function readyLedger() {
  await expect(page.locator('#count')).toContainText('页')
  await expect(page.locator('#shops option').first()).toHaveText('总商品库')
  await page.waitForLoadState('networkidle')
}
async function search(number) {
  await readyLedger()
  await field('pnum').fill(number)
  const result = await send('conditionSearch', () => button('查询').click())
  assert.equal(result.total, 1)
  assert.equal(result.rows[0].product_number, number)
  const row = page.locator('#items > tr:not(.detail)').filter({ hasText: number })
  await expect(row).toBeVisible()
  return row
}
async function stock() {
  const row = await search(code)
  const skus = await send('getProductStorage', () => button('库存', row).click())
  assert.equal(skus.detaillist.length, 2)
  const sku = page.locator('tr.detail tbody tr').filter({ hasText: '00' + code + '0' })
  await sku.getByLabel('线上增量').fill('3')
  await sku.getByLabel('总库增量').fill('7')
  await send('setNewStorage', () => button('调整库存', sku).click())
  await expect(sku).toHaveCount(0)
  const reread = await send('getProductStorage', () => button('库存', row).click())
  const updated = reread.detaillist.find((s) => s.bar_code === '00' + code + '0')
  assert.equal(updated.sku_storage_left, 9)
  assert.equal(
    updated.central_total_left,
    skus.detaillist.find((s) => s.bar_code === '00' + code + '0').central_total_left + 7,
  )
  await send('setStorageWarning', () => row.getByRole('button', { name: /· 调整$/ }).click())
  await expect(row).toContainText('5 · 调整')
  await row.getByRole('checkbox').check()
  await send('productFromShelf', () => button('上架').click())
  await expect(row).toContainText('已上架')
  for (const site of ['home', 'subbranch', 'wemall']) {
    const guest = await browser.newPage({ ignoreHTTPSErrors: true })
    try {
      const res = await guest.goto('https://' + site + '.weact.test:8443' + imagePath)
      assert.equal(res.status(), 200)
      assert.match(res.headers()['content-type'], /^image\/png/)
      assert.ok((await res.body()).length > 8)
    } finally {
      await guest.close()
    }
  }
  console.log('规格线上/总库增量、库存预警、上架与跨站图片读取通过')
}
async function imports(id) {
  await link('批量导入').click()
  const header = await download(link('十二列 CSV 模板'))
  const csv =
    header.toString('utf8').trimEnd() +
    '\r\n' +
    ['蓝,S,4,001', '绿,L,6,002']
      .map((s) => imported + ',导入联调' + code + ',通用,棉,0.2,89,79,' + s + ',件\r\n')
      .join('')
  await field('file').setInputFiles({
    name: 'catalog.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv),
  })
  await send('csvBatchHandle', () => button('上传文件').click())
  const result = await send('batchProductHandle', () => button('确认导入').click())
  assert.equal(result.product_count, 1)
  assert.equal(result.sku_count, 2)
  await link('进入 ERP 台账归类并上架').click()
  const row = await search(imported)
  await expect(row).toContainText('未分类')
  await row.getByRole('checkbox').check()
  await page.locator('#category').selectOption(id)
  await send('cloudOnshelf', () => button('归类并上架').click())
  await expect(row).toContainText(leaf)
  await expect(row).toContainText('已上架')
  for (const entry of [link('导出商品详情'), button('导出规格库存')]) {
    const file = await download(entry)
    assert.equal(file.subarray(0, 8).toString('hex'), 'd0cf11e0a1b11ae1')
    for (const key of [code, imported])
      assert.ok(
        file.includes(Buffer.from(key)) || file.includes(Buffer.from(key, 'utf16le')),
        key + ' 未出现在 XLS',
      )
  }
  console.log('从模板导入 1 款 2 个规格、ERP 归类上架、两份真实 XLS 内容核对通过')
}
async function postage() {
  await page.goto(new URL('/admin/#/dashboard', page.url()).href)
  await page.locator('.entries a[href="#/postage"]').click()
  await expect(page.locator('.postage h2')).toContainText(/邮费|运费/)
  await page.goto(new URL('/Admin/PostageManage/postageModeView', page.url()).href)
  await link('新增模板').click()
  await fill({ mna: title, cuc: '快递' + code, vallist: '江苏,浙江', deflist: 8, inclist: 3 })
  await button('添加分区').click()
  await fill({ vallist: '广东', deflist: 12, inclist: 5 }, page.locator('.district').last())
  await send('addPostageModeCfm', () => button('保存模板').click())
  const row = page.locator('tbody tr').filter({ hasText: title })
  await link('编辑', row).click()
  const region = page.locator('.district').filter({ has: page.locator('input[value="广东"]') })
  assert.equal(Number(await control(region, 'deflist').inputValue()), 12)
  await control(region, 'deflist').fill('13')
  await send('editPostageModeCfm', () => button('保存模板').click())
  await link('编辑', row).click()
  assert.equal(Number(await control(region, 'deflist').inputValue()), 13)
  await link('返回').click()
  await send('changeStatus', () => button('启用', row).click())
  await send('changeStatus', () => button('停用', row).click())
  await button('启用', row).waitFor()
  await send('delPostageMode', () => button('删除', row).click())
  await expect(row).toHaveCount(0)
  console.log('运费模板新增、多区报价、修改回读、启停和删除通过')
}
try {
  page = await login(browser, 'admin', 'merchant')
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? '5' : undefined))
  page.on('response', (r) => {
    const path = new URL(r.url()).pathname
    if (r.status() >= 400 || path.startsWith('/api/') || r.fromServiceWorker())
      errors.push(path + ' ' + r.status())
    if (path.startsWith('/Admin/')) requests.add(r.request().method() + ' ' + path)
    if (r.request().method() === 'POST' && !r.request().headers()['x-csrf-token'])
      errors.push('缺少 CSRF ' + path)
  })
  const id = await categories()
  await createProduct(id)
  await stock()
  await imports(id)
  await postage()
  assert.deepEqual(errors, [])
  console.log(requests.size + ' 个不同商家后台请求通过')
} catch (error) {
  if (!page) throw error
  console.error(
    new URL(page.url()).pathname,
    errors,
    (
      await page
        .locator('body')
        .innerText()
        .catch(() => '')
    ).slice(0, 420),
  )
  throw error
} finally {
  await browser.close()
}
