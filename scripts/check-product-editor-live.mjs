// 仅用于本机 --demo 库。先导入 check-inventory-live.sql，复用其“外套演练”末级分类。
// 测试只修改本次创建的下架商品。新增、上传、查询和编辑均由统一商品页发起。
import assert from 'node:assert/strict'
import { expect as base } from '@playwright/test'
import { launch, login } from './live-browser.mjs'

const expect = base.configure({ timeout: 25000 })
const browser = await launch()
const origin = 'https://admin.weact.test:8443'
const code = 'V' + Date.now().toString(36).toUpperCase()
const title = '编辑验收外套' + code
const category = '外套演练'
const description = '纯棉短外套，建议轻柔洗涤。'
const skus = [
  ['深蓝', 'M', '7', '00' + code + '1'],
  ['米白', 'L', '4', '00' + code + '2'],
]
const keys = ['颜色', '尺码', '库存', '条形码']
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const failures = []
const sent = []
const api = '/Admin/ProductManageRequest/'
let page
let productId
let imagePath
let stage = '商户登录'

async function save(editor, edit = false) {
  const endpoint = api + (edit ? 'editCostumesConfirm' : 'addCostumesConfirm')
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) => new URL(r.url()).pathname === endpoint && r.request().method() === 'POST',
    ),
    button(editor, '保存商品').click(),
  ])
  assert.equal(response.status(), 200, endpoint)
  const form = new URLSearchParams(response.request().postData())
  assert.equal(form.get('nav_id'), 'p1-inventory-a')
  assert.equal(form.get('product_number'), code)
  assert.equal(form.get('product_type'), '2')
  assert.deepEqual(form.getAll('codeList').sort(), skus.map((s) => s[3]).sort())
  const result = await response.json()
  assert.ok(!Number(result.errCode), result.errMsg || endpoint)
  assert.ok(result.data && result.data === form.get('product_id'), '商品编号回执不一致')
  if (edit) assert.equal(result.data, productId)
  else productId = result.data
  await expect(editor).toBeHidden()
  await expect(page).toHaveURL(/#\/products(?:\?|$)/)
}

async function reopen(name, price, summary) {
  await page.reload()
  await expect(button(page, '新增商品')).toBeEnabled()
  const search = page.getByPlaceholder('输入商品名称或货号')
  await search.fill(code)
  await search.press('Enter')
  const row = page.getByRole('row').filter({ hasText: code })
  await expect(row).toHaveCount(1)
  for (const value of [name, category, '已下架']) await expect(row).toContainText(value)
  await button(row, '编辑').click()
  const editor = page.getByRole('dialog', { name: '编辑商品' })
  await expect(editor.getByPlaceholder('请输入商品名称')).toHaveValue(name)
  await expect(editor.getByPlaceholder('请输入唯一货号')).toHaveValue(code)
  await expect(editor.getByPlaceholder('请输入零售价')).toHaveValue(price)
  await expect(editor.getByPlaceholder('可填写商品面料、版型与洗护说明')).toHaveValue(summary)
  await expect(editor.getByPlaceholder('请输入材质')).toHaveValue('纯棉')
  await expect(editor.getByPlaceholder('请输入重量')).toHaveValue('0.35')
  await expect(editor.getByPlaceholder('请输入吊牌价')).toHaveValue('159')
  const image = editor.getByAltText('商品封面预览')
  await expect(image).toBeVisible()
  await expect.poll(() => image.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0)
  const asset = new URL(await image.getAttribute('src'), origin)
  assert.equal(asset.origin, origin)
  assert.match(asset.pathname, /^\/media\/product-file\/[a-f0-9]{32}$/)
  if (imagePath) assert.equal(asset.pathname, imagePath, '编辑后封面丢失或重复上传')
  imagePath = asset.pathname
  const actual = []
  for (let i = 1; i <= skus.length; i++) {
    const values = []
    for (const field of keys) {
      const input = editor.getByLabel('规格 ' + i + ' ' + field, { exact: true })
      if (field !== '条形码') await expect(input).toBeDisabled()
      values.push(await input.inputValue())
    }
    actual.push(values)
  }
  assert.deepEqual(actual.sort(), [...skus].sort(), '回读规格、条码或库存不一致')
  return editor
}

try {
  page = await login(browser, 'admin', 'merchant')
  assert.equal(new URL(page.url()).origin, origin)
  const merchant = await page.evaluate(async () => {
    const identity = await (await fetch('/auth/status')).json()
    return identity.authenticated && identity.tenantId === 'demo-shop' && identity.role === 'MERCHANT'
  })
  assert.ok(merchant, '仅允许操作 demo-shop 的演示商户')
  page.on('pageerror', (e) => failures.push(e.message))
  page.on('response', (response) => {
    const url = new URL(response.url())
    if (url.protocol !== 'https:') return
    const path = url.pathname
    if (response.status() >= 400 || response.fromServiceWorker() || path.startsWith('/api/'))
      failures.push(response.status() + ' ' + path)
    if (response.request().method() === 'POST') {
      if (url.origin !== origin || !response.request().headers()['x-csrf-token'])
        failures.push('请求来源或 CSRF 异常 ' + path)
      sent.push(path)
    }
  })
  stage = '打开商品列表'
  await page.locator('.entries a[href="#/products"]').click()
  await expect(page.getByRole('heading', { name: '商品列表' })).toBeVisible()
  await button(page, '新增商品').click()
  const editor = page.getByRole('dialog', { name: '新增商品' })
  stage = '填写服装和分类'
  await editor.getByPlaceholder('请输入商品名称').fill(title)
  await editor.getByPlaceholder('请输入唯一货号').fill(code)
  await expect(editor.getByRole('combobox', { name: '选择商品分类' })).toBeEnabled()
  await editor.locator('.el-select__wrapper').filter({ hasText: '请选择末级分类' }).click()
  await page.locator('.el-select-dropdown:visible').getByText(category, { exact: true }).click()
  await editor.getByPlaceholder('请输入零售价').fill('129.9')
  await editor.getByPlaceholder('请输入吊牌价').fill('159')
  await editor.getByPlaceholder('请输入重量').fill('0.35')
  await editor.getByPlaceholder('请输入材质').fill('纯棉')
  stage = '选择封面和录入 SKU'
  const cover = await editor.getByRole('heading', { name: '基本信息' }).screenshot()
  await editor
    .locator('.product-gallery input[type=file]')
    .setInputFiles({ name: 'coat.png', mimeType: 'image/png', buffer: cover })
  await expect(editor.getByAltText('商品封面预览')).toBeVisible()
  for (const [index, values] of skus.entries()) {
    if (index) await button(editor, '添加规格').click()
    for (const [i, key] of keys.entries())
      await editor.getByLabel('规格 ' + (index + 1) + ' ' + key, { exact: true }).fill(values[i])
  }
  await editor.getByPlaceholder('可填写商品面料、版型与洗护说明').fill(description)
  stage = '新增商品'
  await save(editor)
  stage = '刷新后校验新增结果'
  const edit = await reopen(title, '129.9', description)
  stage = '修改名称、价格与摘要'
  const changed = '改款' + title
  const updated = '纯棉短外套，建议冷水手洗。'
  await edit.getByPlaceholder('请输入商品名称').fill(changed)
  await edit.getByPlaceholder('请输入零售价').fill('119')
  await edit.getByPlaceholder('可填写商品面料、版型与洗护说明').fill(updated)
  await save(edit, true)
  stage = '再次刷新并回读编辑结果'
  const final = await reopen(changed, '119', updated)
  await button(final, '取消').click()
  await expect(final).toBeHidden()
  assert.equal(sent.filter((path) => path === api + 'productImageUpload').length, 1)
  assert.ok(sent.includes(api + 'getAllProduct') && sent.includes(api + 'getProductStorage'))
  assert.deepEqual(failures, [])
  console.log('PASS 商品弹窗创建服装、上传封面、双规格库存、编辑与两次刷新回读', code)
} catch (error) {
  console.error(stage, code, failures, sent.slice(-8))
  if (page)
    console.error(
      (
        await page
          .locator('[role=alert], .el-message, .validation')
          .allTextContents()
          .catch(() => [])
      )
        .join(' ')
        .slice(-400),
    )
  throw error
} finally {
  await browser.close()
}
