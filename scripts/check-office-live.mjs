// 在本机新演示库导入后端工程的 scripts/fixtures/check-office-live.sql 后执行。禁止指向线上商户。
import { expect } from '@playwright/test'
import { launch, login } from './live-browser.mjs'
const browser = await launch()
async function run(site) {
  const admin = site === 'admin'
  const page = await login(browser, site, admin ? 'merchant' : 'branch')
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (req) => {
    if (new URL(req.url()).pathname.startsWith('/api/')) errors.push('误用演示接口')
    if (req.method() === 'POST' && !req.headers()['x-csrf-token']) errors.push('缺少防伪令牌')
  })
  try {
    const menu = page.locator('.entries')
    await expect(menu).toContainText(admin ? '全部订单' : '本店订单')
    if (admin) {
      for (const label of ['商品列表', '添加商品', 'ERP 商品台账', '优惠券管理']) {
        const url = await menu.getByText(label, { exact: true }).getAttribute('href')
        expect(url).toMatch(/^#\//)
        const response = await page.evaluate(async (url) => {
          const r = await fetch(url, { redirect: 'error' })
          return { status: r.status, type: r.headers.get('content-type') }
        }, { '#/products': '/Admin/ProductManage/productView', '#/create': '/Admin/ProductManage/addProduct', '#/erp': '/Admin/ProductManage/ERPProductView', '#/coupons': '/Admin/Coupon/preMyCoupon' }[url])
        expect(response.status, label).toBe(200)
        expect(response.type).toContain('text/html')
      }
    }
    await menu.locator('a[href="#/orders"]').click()
    const rows = page.locator('.orders .el-table__body')
    const number = admin ? 'P0-HQ' : 'P0-POS'
    await expect(rows).toContainText(number)
    if (!admin) await expect(rows).not.toContainText('P0-HQ')
    await page.getByPlaceholder('收件人电话').fill(admin ? '00000000000' : '00000000001')
    await page.getByRole('button', { name: '查询', exact: true }).click()
    await expect(rows).not.toContainText(admin ? 'P0-POS' : 'P0-HQ')
    const row = page.getByRole('row').filter({ hasText: number })
    await row.getByRole('button', { name: '接单' }).click()
    const confirm = page.getByRole('dialog')
    await confirm.getByRole('button', { name: '确认接单' }).click()
    await row.getByRole('button', { name: admin ? '录入运单' : '确认自提' }).click()
    if (admin) await confirm.getByPlaceholder('请输入快递单号').fill('EXP-P0-01')
    await confirm.locator('.el-button--primary').click()
    await expect(row).toContainText('待签收')
    await page.reload()
    await expect(row).toContainText(admin ? 'EXP-P0-01' : '待签收')
    expect(errors).toEqual([])
    console.log(site, '登录、权限、电话筛选、接单、履约和刷新回读通过')
  } catch (e) {
    console.error((await page.locator('body').innerText()).slice(-520), errors)
    throw e
  } finally {
    await page.context().close()
  }
}
try {
  if (process.env.WEACT_OFFICE_SITE && !['admin', 'subbranch'].includes(process.env.WEACT_OFFICE_SITE))
    throw Error('未知测试站点')
  for (const site of ['admin', 'subbranch'])
    if (!process.env.WEACT_OFFICE_SITE || process.env.WEACT_OFFICE_SITE === site) await run(site)
} finally {
  await browser.close()
}
