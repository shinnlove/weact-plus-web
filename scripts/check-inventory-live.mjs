// 只针对新建的 --demo 隔离库。先导入 scripts/fixtures/check-inventory-live.sql。
import assert from 'node:assert/strict'
import { expect as baseExpect } from '@playwright/test'
import { launch, login } from './live-browser.mjs'
const expect = baseExpect.configure({ timeout: 30000 })
const browser = await launch()
const failures = []
const button = (page, name) => page.getByRole('button', { name, exact: true })
const row = (page, name) => page.getByRole('row').filter({ hasText: name })
const sku = 'P1SKU001'
const sent = []
function watch(page) {
  page.on('pageerror', (error) => failures.push(error.message))
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname
    if (response.status() >= 400 || path.startsWith('/api/') || response.fromServiceWorker()) {
      failures.push(response.status() + ' ' + path)
    }
    if (response.request().method() === 'POST') {
      if (!response.request().headers()['x-csrf-token']) failures.push('缺少 CSRF ' + path)
      sent.push(path)
    }
  })
}
async function submit(page, path, click) {
  const [res] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === path && r.request().method() === 'POST'),
    click(),
  ])
  assert.equal(res.status(), 200, path)
  if (path.endsWith('/addCouponConfirm')) {
    // 创建后会切换文档，保存结果用列表回读与适用商品明细核对。
    await page.waitForURL((url) => url.pathname === '/Admin/Coupon/preMyCoupon')
    return
  }
  const data = await res.json()
  assert.ok(!data.errCode, path + ' ' + (data.errMsg || ''))
  return data
}
function isAdmin(page) {
  return new URL(page.url()).hostname.startsWith('admin.')
}
async function verify(page, available, incoming, outgoing) {
  const admin = isAdmin(page)
  const hash = admin ? '#/allocate' : '#/transfer'
  if (new URL(page.url()).hash !== hash) await page.goto(new URL(hash, page.url()).href)
  if (!admin && (await button(page, '继续调拨').isVisible())) await button(page, '继续调拨').click()
  const search = page.getByPlaceholder('商品名称、货号或规格编号')
  await expect(button(page, '查询库存')).toBeEnabled()
  await search.fill(sku)
  await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url().includes('/Inventory/options?') && new URL(r.url()).searchParams.get('term') === sku,
    ),
    button(page, '查询库存').click(),
  ])
  const cells = row(page, 'p1-sku-a').locator('td')
  for (const [i, n] of [available, incoming, outgoing].entries())
    await expect(cells.nth(i + (admin ? 2 : 3))).toHaveText(String(n))
}
async function dispatch(admin) {
  await admin.locator('#allocate-store').click()
  await admin.getByRole('option', { name: '样例一店' }).click()
  await admin.getByLabel('p1-sku-a 分拨数量').fill('2')
  const data = await submit(admin, '/Admin/Inventory/dispatch', () => button(admin, '提交分拨').click())
  assert.deepEqual(
    [data.sku, data.target, data.state, data.quantity],
    ['p1-sku-a', 'demo-branch', 'PENDING', 2],
  )
  await admin.waitForURL((url) => url.hash.startsWith('#/movements'))
  await verify(admin, 4, 0, 2)
  return data.id
}
async function finish(page, id, operation, state) {
  const admin = isAdmin(page)
  const prefix = admin ? '/Admin' : '/Subbranch'
  const action =
    operation === '签收' ? '确认收货' : operation === '撤销' && !admin ? '撤销调拨' : operation
  const confirm = action === '撤销' || action === '拒收' ? '确认' + action : action
  await page.goto(new URL('#/movements', page.url()).href)
  await button(row(page, id), action).click()
  const result = await submit(page, prefix + '/Inventory/settle', () =>
    button(page.locator('.el-message-box'), confirm).click(),
  )
  assert.deepEqual([result.id, result.state], [id, state])
  await expect(row(page, id)).toContainText(operation === '签收' ? '已收货' : '已' + operation)
}
async function inventory(admin, branch) {
  await admin.locator('.entries a[href="#/allocate"]').click()
  await branch.locator('.entries a[href="#/transfer"]').click()
  await verify(admin, 6, 0, 0)
  await button(admin, '销售授权').click()
  const grant = admin.getByRole('dialog')
  await grant.locator('label').filter({ hasText: '样例一店' }).click()
  await grant.locator('label').filter({ hasText: '同城调拨二店' }).click()
  await submit(admin, '/Admin/SubbranchProductRequest/handleDistributor', () =>
    button(grant, '保存授权').click(),
  )
  await verify(admin, 6, 0, 0)
  await verify(branch, 0, 0, 0)

  const cancelled = await dispatch(admin)
  await finish(admin, cancelled, '撤销', 'CANCELLED')
  await verify(admin, 6, 0, 0)
  const rejected = await dispatch(admin)
  await verify(branch, 0, 2, 0)
  await finish(branch, rejected, '拒收', 'REJECTED')
  await verify(admin, 6, 0, 0)
  const received = await dispatch(admin)
  await verify(branch, 0, 2, 0)
  await finish(branch, received, '签收', 'RECEIVED')
  await verify(admin, 4, 0, 0)
  await verify(branch, 2, 0, 0)
  await branch.reload()
  await verify(branch, 2, 0, 0)
  console.log('库存授权、分拨、撤销、拒收、签收及跨会话回读通过')
  for (const [target, name] of [
    ['p1-stock-store', '同城调拨二店'],
    ['', '云总库 · 退回总部'],
  ]) {
    await branch.locator('#transfer-target').click()
    await branch.getByRole('option', { name }).click()
    await branch.getByLabel('p1-sku-a 调拨数量').fill('1')
    const move = await submit(branch, '/Subbranch/Inventory/dispatch', () =>
      button(branch, '提交调拨').click(),
    )
    await expect(button(branch, '继续调拨')).toBeVisible()
    assert.deepEqual([move.source, move.target, move.quantity], ['demo-branch', target, 1])
    await verify(branch, 1, 0, 1)
    if (target) {
      await finish(branch, move.id, '撤销', 'CANCELLED')
      await verify(branch, 2, 0, 0)
    } else {
      await verify(admin, 4, 1, 0)
      await finish(admin, move.id, '签收', 'RECEIVED')
      await verify(admin, 5, 0, 0)
      await verify(branch, 1, 0, 0)
    }
  }
  console.log('同城门店调拨并撤销、实际退回总部及双方签收后核数通过')
}
async function erp(admin) {
  await admin.goto(new URL('#/erp', admin.url()).href)
  const filter = admin.getByLabel('检索商品')
  const scope = admin.getByRole('combobox', { name: '库存范围' })
  const product = row(admin, sku)
  async function check(available, name) {
    if (name) {
      await scope.press('Enter')
      await admin.getByRole('option', { name, exact: true }).click()
    }
    await expect(scope).toBeEnabled()
    await filter.fill(sku)
    await expect(product.locator('strong').filter({ hasText: /^\d+$/ })).toHaveText(String(available))
  }
  await check(5)
  await product.locator('.el-table__expand-icon').click()
  const cells = admin.locator('.detail table tbody tr').filter({ hasText: 'p1-sku-a' }).locator('td')
  await expect(cells.nth(6)).toHaveText('19 / 0')
  await expect(cells.nth(7)).toHaveText('5 / 2')
  await expect(cells.nth(8)).toHaveText('0')
  await check(19, '线上商城')
  await check(1, '样例一店')
  await expect(button(product, '入库')).toHaveCount(0)
  await check(0, '同城调拨二店')
  console.log('ERP 云总库、线上商城及两家门店库存与调拨签收结果一致')
}
async function coupon(admin) {
  const campaign = 'P1分类选品验收'
  await admin.goto(new URL('/Admin/Coupon/addCouponFirst', admin.url()).href)
  await admin.locator('[name=coupon_name]').fill(campaign)
  await admin.locator('[name=denomination]').fill('5')
  await admin.locator('[name=publish_amount]').fill('12')
  await admin.locator('[name=o2otype]').selectOption('2')
  await admin.locator('[name=obsolete_type]').selectOption('1')
  await admin.locator('[name=obsolete_countdown]').fill('5')
  const root = admin.getByRole('checkbox', { name: '在途演练分类', exact: true })
  await root.check()
  await expect(admin.locator('#goodsCount')).toContainText('已选 2 款')
  const filter = admin.locator('#goodsFilter')
  await filter.fill('P1SKU002')
  await admin.getByRole('checkbox', { name: /库存验收卫衣/ }).uncheck()
  await filter.clear()
  await expect(admin.locator('input[name=pids][value="p1-stock-a"]')).toBeChecked()
  await expect(root).toHaveJSProperty('indeterminate', true)
  await expect(admin.locator('#goodsCount')).toContainText('已选 1 款')
  await submit(admin, '/Admin/CouponRequest/addCouponConfirm', () => button(admin, '创建优惠券').click())
  const table = admin.locator('table[data-kind=coupon]')
  const item = table.getByRole('row').filter({ hasText: campaign })
  await expect(item).toContainText('12')
  await item.getByRole('link', { name: '适用商品' }).click()
  await expect(admin.locator('tbody tr')).toHaveCount(1)
  await expect(admin.locator('tbody tr')).toContainText(sku)
  console.log('建券按父类选品、检索取消单品、保存及回读通过')
}
try {
  const admin = await login(browser, 'admin', 'merchant')
  const branch = await login(browser, 'subbranch', 'branch')
  watch(admin)
  watch(branch)
  await inventory(admin, branch)
  await erp(admin)
  await coupon(admin)
  assert.deepEqual(failures, [])
  console.log(sent.length + ' 个带 CSRF 的请求成功')
} finally {
  await browser.close()
}
