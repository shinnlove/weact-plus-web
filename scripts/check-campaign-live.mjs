// 仅在导入 check-inventory-live.sql 的隔离演示库运行，创建活动并通过原页面重新读取。
import assert from 'node:assert/strict'
import { expect as baseExpect } from '@playwright/test'
import { launch, login } from './live-browser.mjs'

const expect = baseExpect.configure({ timeout: 30000 })
const browser = await launch()
const failures = []
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
try {
  const page = await login(browser, 'admin', 'merchant')
  page.on('pageerror', (error) => failures.push(error.message))
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname
    if (response.status() >= 400 || path.startsWith('/api/') || response.fromServiceWorker()) {
      failures.push(response.status() + ' ' + path)
    }
    if (response.request().method() === 'POST' && !response.request().headers()['x-csrf-token'])
      failures.push('缺少 CSRF ' + path)
  })
  await page.locator('.entries a[href="#/coupons"]').click()
  await expect(page.getByRole('heading', { name: '优惠券管理' })).toBeVisible()
  await button(page, '新建优惠券').click()
  const editor = page.getByRole('dialog', { name: '新建优惠券' })
  const title = '联调抵用券' + Date.now()
  await editor.locator('#coupon-name').fill(title)
  await editor.locator('#coupon-value').fill('5')
  await editor.getByText('仅商城', { exact: true }).click()
  await editor.getByText('领取后计时', { exact: true }).click()
  await editor.getByLabel('领券有效天数').fill('5')
  await editor.getByText('指定商品', { exact: true }).click()
  await editor.getByText('在途演练分类', { exact: true }).click()
  const [result] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/Admin/CouponRequest/addCouponConfirm'),
    button(editor, '确认创建').click(),
  ])
  const receipt = await result.json()
  assert.equal(receipt.status, 1, receipt.errMsg)
  assert.ok(receipt.coupon_id)
  await expect(editor).toBeHidden()
  const row = page.getByRole('row').filter({ hasText: title })
  await expect(row).toContainText('领取后 5 天')
  await button(row, '详情').click()
  const drawer = page.getByRole('dialog', { name: '优惠券详情' })
  for (const text of [receipt.coupon_id, '库存验收外套', '库存验收卫衣', '领取后 5 天', '仅商城'])
    await expect(drawer).toContainText(text)
  await page.keyboard.press('Escape')
  await expect(drawer).toBeHidden()
  const claimsResponse = () =>
    page.waitForResponse((r) => new URL(r.url()).pathname === '/Admin/CouponRequest/readUserCoupon')
  await Promise.all([claimsResponse(), button(page, '全部领券记录').click()])
  const claims = page.getByRole('dialog', { name: '领券与核销记录' })
  await claims.getByLabel('领券关键词').fill(title)
  const [response] = await Promise.all([claimsResponse(), button(claims, '查询').click()])
  const query = new URLSearchParams(response.request().postData())
  assert.equal(query.get('coupon_id'), '')
  assert.equal(query.get('searchcondition'), 'coupon_name')
  assert.equal(query.get('searchcontent'), title)
  assert.equal((await response.json()).total, 0)
  await expect(claims).toContainText('共 0 条记录')
  await page.keyboard.press('Escape')
  await expect(claims).toBeHidden()
  // 仅核验本次新建活动的风险提示和取消路径。即使页面误发请求也绝不执行删除。
  await page.route('**/Admin/CouponRequest/delMyCoupon', (route) => {
    failures.push('取消前发起了删除')
    return route.abort()
  })
  await button(row, '删除模板').click()
  const confirmation = page.locator('.el-message-box')
  await expect(confirmation).toContainText('已有 0 条领取记录')
  await expect(confirmation).toContainText(receipt.coupon_id)
  await button(confirmation, '取消').click()
  await expect(confirmation).toBeHidden()
  await expect(row).toBeVisible()
  assert.deepEqual(failures, [])
  console.log('PASS 优惠券管理、分类选品、领后计时、发券与回读、领券检索和取消删除')
} finally {
  await browser.close()
}
