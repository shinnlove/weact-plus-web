import { expect, test, type Page } from '@playwright/test'
const menu = '/cateindustry/?e_id=demo-cafe&sid=cafe-jinhua'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const basket = (p: Page) => p.getByRole('dialog', { name: '我的餐车' })
test.use({ viewport: { width: 390, height: 844 } })
test('扫码前验证门店、别名和分类，打开或跳过均不改桌，确认后同店再扫会显示新桌', async ({ page }) => {
  const scans: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/MenuView/checkScanTable')) scans.push(r.postData() ?? '')
  })
  for (const suffix of [
    '&tid=T1&table_id=T2',
    '&tid=T1&category=other',
    '&tid=T1&subbranch_id=unknown',
  ]) {
    await page.goto(menu + suffix)
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(button(page, '确认使用 T1 桌')).toHaveCount(0)
  }
  await page.goto(menu + '&tid=A%2B2')
  await button(page, '跳过').click()
  await expect(page).not.toHaveURL(/tid=/)
  expect(scans).toEqual([])
  await page.goto(menu + '&tid=A%2B2')
  await button(page, '确认使用 A+2 桌').click()
  await expect(page).not.toHaveURL(/tid=/)
  expect(scans).toHaveLength(1)
  expect(Object.fromEntries(new URLSearchParams(scans[0]))).toEqual({
    subbranch_id: 'cafe-jinhua',
    table_id: 'A+2',
  })
  await button(page, '增加拿铁咖啡').click()
  await expect(button(page, '我的餐车')).toContainText('28')
  await page.goto(menu + '&table_id=B6')
  await button(page, '确认使用 B6 桌').click()
  await button(page, '我的餐车').click()
  await expect(basket(page).getByLabel('已扫码桌号')).toHaveValue('B6')
  await expect(basket(page).getByLabel('已扫码桌号')).toHaveJSProperty('readOnly', true)
  expect(scans).toHaveLength(2)
})
test('同菜两种做法分行。末份移除会确认，加餐只回菜单，按实际餐车凭证提交本轮', async ({ page }) => {
  const orders: { form: Record<string, string>; key: string; contentType: string }[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/CateOrder/orderConfirm'))
      orders.push({
        form: Object.fromEntries(new URLSearchParams(r.postData() ?? '')),
        key: r.headers()['idempotency-key'],
        contentType: r.headers()['content-type'],
      })
  })
  await page.goto(menu)
  await button(page, '增加拿铁咖啡').click()
  await expect(button(page, '我的餐车')).toContainText('28')
  await button(page, '拿铁咖啡').click()
  await page.getByLabel('制作要求').fill('少糖')
  await page.getByLabel('份数', { exact: true }).fill('2')
  await button(page, '保存到餐车').click()
  await expect(button(page, '我的餐车')).toContainText('84')
  await button(page, '我的餐车').click()
  const cart = basket(page)
  await expect(cart.getByRole('listitem')).toHaveCount(2)
  await expect(cart.getByRole('listitem').filter({ hasText: '少糖' })).toHaveCount(1)
  const original = cart.getByRole('listitem').filter({ hasNotText: '少糖' })
  await original.getByRole('button', { name: '减少一份' }).click()
  await button(page, '取消').click()
  await expect(cart.getByRole('listitem')).toHaveCount(2)
  await original.getByRole('button', { name: '减少一份' }).click()
  await button(page, '确认移除').click()
  await expect(cart.getByRole('listitem')).toHaveCount(1)
  await button(page, '加餐').click()
  await expect(cart).toBeHidden()
  expect(orders).toHaveLength(0)
  await button(page, '增加美式咖啡').click()
  await expect(button(page, '我的餐车')).toContainText('78')
  await button(page, '我的餐车').click()
  await cart.getByLabel('桌号（选填）').fill('C09')
  await cart.getByRole('button', { name: /提交订单/ }).click()
  await button(page, '确认点单').click()
  await expect(page.getByRole('heading', { name: '订单详情' })).toBeVisible()
  expect(orders).toHaveLength(1)
  expect(orders[0].form).toEqual({
    subbranch_id: 'cafe-jinhua',
    table_id: 'C09',
    cart_token: expect.stringMatching(/^[a-f0-9]{64}$/),
  })
  expect(orders[0].key).toMatch(/^[!-~]{1,64}$/)
  expect(orders[0].contentType).toMatch(/^application\/x-www-form-urlencoded/)
  await expect(page.getByText('少糖', { exact: false }).first()).toBeVisible()
  await button(page, '我的订单').click()
  await expect(page.getByRole('heading', { name: '我的订单' })).toBeVisible()
  await expect(cart).toBeHidden()
  await button(page, '我的餐车').click()
  await expect(cart).toContainText('餐车里还没有菜品')
})
test('320px 宽度下，店长在顾客点餐后沽清，结算必须保留原行供顾客移除', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto(menu)
  await button(page, '增加拿铁咖啡').click()
  await expect(button(page, '我的餐车')).toContainText('28')
  const shop = await context.newPage()
  await shop.setViewportSize({ width: 1360, height: 855 })
  await shop.goto('/subbranch/')
  await shop.locator('#username').fill('cafe.chen')
  await button(shop, '进入分店后台').click()
  const row = shop.getByRole('row').filter({ hasText: '拿铁咖啡' })
  await row.getByRole('button', { name: '沽清' }).click()
  await expect(row).toContainText('已沽清')
  await button(page, '我的餐车').click()
  const cart = basket(page)
  await expect(cart).toContainText('请移除')
  await expect(cart.getByRole('button', { name: /提交订单/ })).toBeDisabled()
  await expect(cart.getByRole('listitem')).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await button(page, '移除').click()
  await button(page, '确认移除').click()
  await expect(cart).toContainText('餐车里还没有菜品')
})

test('确认前店长改价，旧报价被拒绝，顾客再次确认后才生成一张新价餐单', async ({ page, context }) => {
  const accepted: number[] = []
  page.on('response', (response) => {
    if (response.url().endsWith('/CateOrder/orderConfirm')) accepted.push(response.status())
  })
  await page.goto(menu)
  await button(page, '增加拿铁咖啡').click()
  await expect(button(page, '我的餐车')).toContainText('28')
  await button(page, '我的餐车').click()
  const cart = basket(page)
  const order = cart.getByRole('button', { name: /提交订单/ })
  await expect(order).toContainText('28.00')
  const shop = await context.newPage()
  await shop.setViewportSize({ width: 1360, height: 855 })
  await shop.goto('/subbranch/')
  await shop.locator('#username').fill('cafe.chen')
  await button(shop, '进入分店后台').click()
  const row = shop.getByRole('row').filter({ hasText: '拿铁咖啡' })
  await row.getByRole('button', { name: '编辑', exact: true }).click()
  await shop
    .getByRole('dialog', { name: '编辑菜品' })
    .getByLabel('售价（元）', { exact: true })
    .fill('29.50')
  await button(shop, '保存菜品').click()
  await expect(row).toContainText('29.50')
  await order.click()
  await button(page, '确认点单').click()
  await expect(cart.getByRole('alert')).toContainText('价格已变化')
  expect(accepted).toEqual([409])
  await expect(order).toContainText('29.50')
  await order.click()
  await button(page, '确认点单').click()
  await expect(page.getByRole('heading', { name: '订单详情' })).toBeVisible()
  expect(accepted).toEqual([409, 200])
})
