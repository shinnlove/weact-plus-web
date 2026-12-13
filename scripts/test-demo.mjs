// file:// 与普通 Vite 页面使用不同传输和路由，单独回放一笔订单，浏览器无需联网。
import { chromium, expect } from '@playwright/test'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, offline: true })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const file = new URL('../dist-demo/WeAct.html', import.meta.url)
  await page.goto(file.href)
  async function open(app) {
    await page.locator('[data-app="' + app + '"]').click()
    return page.frameLocator('#' + app)
  }
  const click = (scope, name) =>
    scope.getByRole('button', { name, exact: true }).click({ timeout: 8000 })
  const mall = await open('wemall')
  await mall.getByRole('link', { name: '双面羊毛大衣', exact: true }).click()
  for (const name of ['立即购买', 'M', '确定', '填入演示地址', '提交订单', '模拟支付', '确认支付'])
    await click(mall, name)
  await expect(mall.getByText('待发货', { exact: true }).first()).toBeVisible()
  const branch = await open('subbranch')
  await click(branch, '进入分店后台')
  const orders = async (scope, name) => {
    await scope.getByRole('menuitem', { name: '订单管理' }).click()
    await scope.getByRole('menuitem', { name }).click()
    return scope.getByRole('row').filter({ hasText: 'WM' })
  }
  const row = await orders(branch, '本店订单')
  await click(row, '接单')
  await click(branch, '确认接单')
  await click(row, '发货')
  await branch.getByPlaceholder('请输入快递公司').fill('顺丰')
  await branch.getByPlaceholder('请输入快递单号').fill('SF12345678')
  await click(branch, '确认发货')
  await expect(row).toContainText('已发货')
  await open('wemall')
  await page.locator('#refresh').click()
  await expect(mall.getByText(/SF12345678/).first()).toBeVisible()
  await click(mall, '确认收货')
  await click(mall, '确认签收')
  await expect(mall.getByText('已完成', { exact: true }).first()).toBeVisible()
  const admin = await open('admin')
  await click(admin, '进入云总店后台')
  const sale = await orders(admin, '全部订单')
  await expect(sale).toContainText('已完成')
  await click(sale, '详情')
  const detail = admin.getByRole('dialog', { name: '订单详情' })
  await expect(detail).toContainText('64.95')
  await expect(detail).toContainText('20 分')
  expect(errors).toEqual([])
  console.log('离线演示通过顾客下单、模拟支付、门店发货、顾客签收与总店复核。')
} finally {
  await browser.close()
}
