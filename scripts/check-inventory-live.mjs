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
async function verify(page, available, incoming, outgoing) {
  await button(page, '刷新库存').click()
  const cells = row(page, sku).locator('td')
  for (const [i, n] of [available, incoming, outgoing].entries())
    await expect(cells.nth(i + 1)).toHaveText(String(n))
}
async function dispatch(admin) {
  await button(row(admin, sku), '分拨').click()
  const dialog = admin.getByRole('dialog')
  await dialog.locator('.el-select').click()
  await admin.getByRole('option', { name: '样例一店' }).click()
  await dialog.getByRole('spinbutton').fill('2')
  await dialog.getByRole('spinbutton').blur()
  const data = await submit(admin, '/Admin/Inventory/dispatch', () => button(dialog, '确认发出').click())
  assert.deepEqual(
    [data.sku, data.target, data.state, data.quantity],
    ['p1-sku-a', 'demo-branch', 'PENDING', 2],
  )
  await verify(admin, 4, 0, 2)
  return data.id
}
async function finish(page, id, operation, state) {
  const prefix = new URL(page.url()).hostname.startsWith('admin.') ? '/Admin' : '/Subbranch'
  await button(row(page, id), operation).click()
  const result = await submit(page, prefix + '/Inventory/settle', () =>
    button(page, '确认' + operation).click(),
  )
  assert.deepEqual([result.id, result.state], [id, state])
  await expect(row(page, id)).toContainText('已' + operation)
}
async function inventory(admin, branch) {
  for (const page of [admin, branch]) {
    await page.locator('.entries a[href="#/allocate"]').click()
    await expect(button(page, '刷新库存')).toBeEnabled()
  }
  await verify(admin, 6, 0, 0)
  await button(row(admin, sku), '销售授权').click()
  const grant = admin.getByRole('dialog')
  await grant.locator('label').filter({ hasText: '样例一店' }).click()
  await grant.locator('label').filter({ hasText: '同城调拨二店' }).click()
  await submit(admin, '/Admin/SubbranchProductRequest/handleDistributor', () =>
    button(grant, '保存授权').click(),
  )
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
  for (const [target, name] of [['p1-stock-store','同城调拨二店'],['','云总库 · 退回总部']]) {
    await button(row(branch,sku),'调拨').click()
    const modal = branch.getByRole('dialog', {name:'发出库存'})
    await modal.locator('.el-select').click()
    await branch.getByRole('option',{name}).click()
    const move=await submit(branch,'/Subbranch/Inventory/dispatch',()=>button(modal,'确认发出').click())
    assert.deepEqual([move.source,move.target,move.quantity],['demo-branch',target,1])
    await verify(branch,1,0,1)
    if (target) {
      await finish(branch,move.id,'撤销','CANCELLED')
      await verify(branch,2,0,0)
    } else {
      await verify(admin,4,1,0)
      await finish(admin,move.id,'签收','RECEIVED')
      await verify(admin,5,0,0)
      await verify(branch,1,0,0)
    }
  }
  console.log('同城门店调拨并撤销、实际退回总部及双方签收后核数通过')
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
  await coupon(admin)
  assert.deepEqual(failures, [])
  console.log(sent.length + ' 个带 CSRF 的请求成功')
} finally {
  await browser.close()
}
