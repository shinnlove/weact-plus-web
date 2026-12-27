// 仅本机 --demo 隔离库。所有写操作均指向本轮新栏目和新货号，不改样例商品的授权与库存。
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect as base } from '@playwright/test'
import { launch, login } from './live-browser.mjs'

const browser = await launch()
const expect = base.configure({ timeout: 30000 })
const code = 'N' + randomUUID().slice(0, 8).toUpperCase()
const sid = 'demo-branch'
const goods = '/Admin/ProductManageRequest/'
const stores = '/Admin/SubbranchProductRequest/'
const nav = '/Admin/NavigationMenuRequest/'
const errors = []
let page
async function api(path, fields, options = {}) {
  const data = await page.evaluate(
    async ({ path, fields, options }) => {
      const headers = { Accept: 'application/json' }
      const init = { credentials: 'same-origin', cache: 'no-store', redirect: 'error', headers }
      if (fields) {
        const auth = await (await fetch('/auth/status', { cache: 'no-store' })).json()
        if (!auth.csrfToken || auth.tenantId !== 'demo-shop') throw Error('仅允许在演示商家会话内测试')
        headers['X-CSRF-Token'] = auth.csrfToken
        if (options.key) headers['Idempotency-Key'] = options.key
        if (options.json) headers['Content-Type'] = 'application/json'
        init.method = 'POST'
        init.body = options.json ? JSON.stringify(fields) : new URLSearchParams(fields)
      }
      const response = await fetch(path, init)
      if (!response.ok) throw Error(path + ' HTTP ' + response.status)
      if (options.zip) {
        const buf = new Uint8Array(await response.arrayBuffer())
        return {
          signature: Array.from(buf.slice(0, 4)),
          name: new TextDecoder().decode(buf.slice(0, 150)),
        }
      }
      return response.json()
    },
    { path, fields, options },
  )
  assert.ok(!Number(data.errCode), path + ' ' + data.errMsg)
  return data.data ?? data
}
async function open(name) {
  const resp = await page.goto(new URL('/Admin/ProductManage/' + name, page.url()).href)
  assert.equal(resp.status(), 200)
  await page.waitForLoadState('networkidle')
}
async function fill(fields) {
  for (const [key, value] of Object.entries(fields))
    await page.locator('[name=' + key + ']').fill(String(value))
}
async function send(name, action) {
  const [res] = await Promise.all([
    page.waitForResponse(
      (r) => new URL(r.url()).pathname === goods + name && r.request().method() === 'POST',
    ),
    action(),
  ])
  assert.equal(res.status(), 200, name)
  if (name.endsWith('Confirm')) {
    await page.waitForURL((url) => url.pathname === '/Admin/ProductManage/lookProductDetail')
    return
  }
  const value = await res.json()
  assert.ok(!Number(value.errCode), name + ' ' + value.errMsg)
  return value.data ?? value
}
async function product(category, suffix) {
  await open('addCommodityProduct')
  const number = code + suffix
  const title = '换季用品' + number
  const pid = await page.locator('[name=product_id]').inputValue()
  assert.ok(pid)
  await page.locator('[name=nav_id]').selectOption(category)
  await fill({
    product_name: title,
    product_number: number,
    material: '陶瓷',
    units: '个',
    original_price: 89,
    current_price: 59,
    weight: 0.2,
    sizeList: '350ml',
    amountList: 5,
    codeList: '00' + number,
    html_description: '<p>随行水杯</p>',
  })
  const picture = {
    name: 'catalog.png',
    mimeType: 'image/png',
    buffer: await page.locator('h1').screenshot(),
  }
  const inline = await send('ueditorImageUpload', () =>
    page.locator('#inline-image').setInputFiles(picture),
  )
  assert.ok(inline.url)
  await expect(page.locator('[name=html_description]')).toHaveValue(/\/media\/product-file\//)
  await send('productImageUpload', () => page.locator('#image').setInputFiles(picture))
  await expect(page.locator('#gallery img')).toBeVisible()
  await send('addCommodityConfirm', () => page.locator('#save').click())
  assert.equal(new URL(page.url()).searchParams.get('product_id'), pid)
  await expect(page.locator('main')).toContainText(title)
  await expect(page.locator('#rich-text img').first()).toHaveAttribute('src', inline.url)
  if (suffix === 'A') {
    await open('editProductDetail?product_id=' + encodeURIComponent(pid))
    await fill({ material: '细瓷', current_price: 56 })
    await send('editCommodityConfirm', () => page.locator('#save').click())
    await expect(page.locator('main')).toContainText('细瓷')
    await expect(page.locator('main')).toContainText('¥56')
  }
  return pid
}
async function tags(pid) {
  const search = async () =>
    (await api(goods + 'conditionSearch', { pnum: code + 'A', page: 1, rows: 10 })).rows.find(
      (item) => item.product_id === pid,
    )
  await api(goods + 'setProductTag', { pidlist: pid, tag: 'new' })
  assert.equal((await search()).is_new, 1)
  await api(goods + 'cancelProductTag', { pid, tag: 'new' })
  assert.equal((await search()).is_new, 0)
  const link = await api(goods + 'downloadQRCode?pid=' + encodeURIComponent(pid))
  assert.ok(link.zipfilepath.startsWith(goods + 'downloadQRCode?'))
  const archive = await api(link.zipfilepath, null, { zip: true })
  assert.deepEqual(archive.signature, [80, 75, 3, 4])
  assert.ok(archive.name.includes('product_logoqrcode_' + pid + '.png'))
  console.log('普通商品新增、编辑、富文本配图、标签切换与二维码压缩包通过')
}
const distribution = (pid) =>
  api('/Admin/SubbranchProduct/distributeProduct?pid=' + encodeURIComponent(pid))
async function allocate(pid, other) {
  const pidlist = [pid, other].join(',')
  await api(stores + 'batchAllocateProduct', { pidlist, sidlist: sid })
  const branch = (d) => d.branches.find((b) => b.subbranch_id === sid)
  const sku = (d) => d.branch_sku.find((s) => s.subbranch_id === sid)
  const initial = await distribution(pid)
  for (const data of [initial, await distribution(other)]) {
    assert.equal(branch(data).distribution_enabled, 1)
    assert.equal(sku(data).available, 0)
  }
  const move = (direction, key) =>
    api(
      stores + 'allocateStock',
      { pid, sub_sku_id: sku(initial).sub_sku_id, direction, quantity: 2 },
      { key },
    )
  const key = randomUUID()
  const first = await move('toBranch', key)
  assert.ok(first.command_id)
  assert.equal((await move('toBranch', key)).command_id, first.command_id)
  await api(stores + 'setBranchShelf', { pid, sid, on_shelf: 1 })
  const posted = await distribution(pid)
  assert.equal(branch(posted).on_shelf, 1)
  assert.deepEqual([posted.head_sku[0].available, sku(posted).available], [3, 2])
  await api(stores + 'setBranchShelf', { pid, sid, on_shelf: 0 })
  await move('toHead', randomUUID())
  const back = await distribution(pid)
  assert.deepEqual([branch(back).on_shelf, back.head_sku[0].available, sku(back).available], [0, 5, 0])
  await api(stores + 'batchAllocateProduct', { pidlist, sidlist: '' })
  for (const id of [pid, other]) assert.equal(branch(await distribution(id)).distribution_enabled, 0)
  console.log('两款批量授权、现场交接、同键重试、门店上下架、退回与撤权通过')
}
try {
  page = await login(browser, 'admin', 'merchant')
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('response', (r) => {
    const path = new URL(r.url()).pathname
    if (r.status() >= 400 || path.startsWith('/api/') || r.fromServiceWorker())
      errors.push(path + ' ' + r.status())
    if (r.request().method() === 'POST' && !r.request().headers()['x-csrf-token'])
      errors.push('缺少 CSRF ' + path)
  })
  await open('addCostumesProduct')
  await expect(page.locator('[name=product_type]')).toHaveValue('2')
  const category = await api(
    nav + 'addNavConfirm',
    { nav_name: '用品' + code, father_nav_selected: '-1', nav_type_selected: 5, nav_order: 9 },
    { json: true },
  )
  assert.equal(typeof category, 'string')
  const changed = '日用品' + code
  await api(nav + 'editNavConfirm', {
    nav_id: category,
    nav_name: changed,
    nav_order: 10,
    temporary_stop: 0,
  })
  assert.equal((await api(nav + 'allNavInit')).find((x) => x.nav_id === category).nav_name, changed)
  const first = await product(category, 'A')
  const other = await product(category, 'B')
  assert.notEqual(first, other)
  await tags(first)
  await allocate(first, other)
  await api(goods + 'recycleProduct', { pidlist: first })
  assert.equal(await api(goods + 'deleteProduct', { proid: other }), other)
  const query = await api(goods + 'conditionSearch', { pnum: code, page: 1, rows: 10 })
  assert.equal(query.total, 0)
  await api(nav + 'deleteNav', { nav_id: category })
  assert.ok(!(await api(nav + 'allNavInit')).some((x) => x.nav_id === category))
  assert.deepEqual(errors, [])
  console.log('商品回收、删除和自建栏目改查删除通过')
} catch (error) {
  console.error(
    code,
    errors,
    (
      await page
        ?.locator('body')
        .innerText()
        .catch(() => '')
    )?.slice(-400),
  )
  throw error
} finally {
  await browser.close()
}
