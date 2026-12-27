// 隔离演示库，在商品订单、售后用例之后导入 check-fulfilment-live.sql。
import { expect as base } from '@playwright/test'
import { launch, login } from './live-browser.mjs'
const expect = base.configure({ timeout: 30000 })
const browser = await launch()
const button = (p, name) => p.getByRole('button', { name, exact: true })
let page
try {
  page = await login(browser, 'subbranch', 'branch')
  await page.locator('.entries a[href="#/orders"]').click()
  const row = (num) => page.getByRole('row').filter({ hasText: 'P1-T-' + num })
  await page.getByPlaceholder('下单人电话').fill('00000000042')
  await page.getByPlaceholder('收件人电话').fill('00000000077')
  const select = page.locator('.el-select').first()
  await select.click()
  await page.getByRole('option', { name: '已接单' }).click()
  const query = page.waitForResponse(
    (r) => r.url().includes('orders?') && r.url().includes('accepted=1'),
  )
  await button(page, '查询').click()
  expect((await (await query).json()).length).toBe(21)
  async function ship(num, name) {
    await button(row(num), name).click()
    const box = page.getByRole('dialog')
    await box.getByPlaceholder('请输入快递单号').fill('TEST-' + num)
    await box.locator('.el-button--primary').click()
    await expect(row(num)).toContainText('TEST-' + num)
    await expect(row(num)).toContainText('待签收')
  }
  await ship('21', '录入运单')
  await button(page, '下一页').click()
  await ship('01', '补录运单')
  const replay = (trackingNumber) =>
    page.evaluate(async (trackingNumber) => {
      const auth = await (await fetch('/auth/status')).json()
      const r = await fetch('/Subbranch/ProOrder/deliverConfirm', {
        method: 'POST',
        headers: { 'X-CSRF-Token': auth.csrfToken, Accept: 'application/json' },
        body: new URLSearchParams({ oid: 'p1-track-01', trackingNumber }),
      })
      return r.json()
    }, trackingNumber)
  expect((await replay('TEST-01')).data).toBe('p1-track-01')
  expect((await replay('changed')).errCode).toBeTruthy()
  await button(page, '上一页').click()
  await expect(row('21')).toContainText('TEST-21')
  await button(page, '下一页').click()
  await expect(row('01')).toContainText('TEST-01')
  console.log('分店下单人与收件人双电话、已接单筛选、跨页发货与补录、重复提交及拒绝改写通过')
} catch (e) {
  console.error((await page?.locator('body').innerText())?.slice(-380))
  throw e
} finally {
  await browser.close()
}
