import { expect, test, type Page } from '@playwright/test'

const menu = '/cateindustry/?e_id=demo-cafe&sid=cafe-jinhua'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const cart = (p: Page) => p.getByRole('dialog', { name: '我的餐车' })
const click = async (page: Page, ...names: string[]) => {
  for (const name of names) await button(page, name).click()
}
async function submit(page: Page) {
  await click(page, '增加拿铁咖啡')
  await expect(button(page, '我的餐车')).toContainText('28')
  await click(page, '我的餐车', '提交订单', '确认点单')
  await expect(page.getByRole('heading', { name: '订单详情' })).toBeVisible()
  await expect(page.locator('.orderinfo')).toContainText('拿铁咖啡')
}
test.use({ viewport: { width: 320, height: 568 } })

test('空餐车能查单。提交后直接进入详情，刷新、模拟付款与历史读的是同一张餐单', async ({ page }) => {
  const calls: { method: string; url: URL; body: string | null }[] = []
  page.on('request', (req) => {
    if (/\/(CateOrder|wechat\/cate\/pay)\//.test(req.url()))
      calls.push({ method: req.method(), url: new URL(req.url()), body: req.postData() })
  })
  await page.goto(menu + '&tid=T15')
  await click(page, '确认使用 T15 桌', '我的餐车')
  await cart(page).locator('#mycateorder').click()
  await expect(page.getByText('暂时没有任何您的订单信息。')).toBeVisible()
  await click(page, '继续点餐')
  await submit(page)
  await expect(page.getByRole('status')).toContainText('您的订单已经提交')
  await expect(page).toHaveURL(/#\/CateOrder\/orderInfo\?.*oid=/)
  const oid = new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('oid')
  expect(oid).toBeTruthy()
  await page.reload()
  await expect(page.locator('.orderinfo')).toContainText('T15')
  await expect(page.getByText(/您的订单已经提交/)).toHaveCount(0)
  await expect(page.locator('.pay_status')).toContainText('未支付')
  await click(page, '微信支付', '继续微信支付', '确认模拟付款')
  await expect(page.locator('.pay_status')).toContainText('已支付')
  await expect(button(page, '取消订单')).toHaveCount(0)
  await expect(button(page, '微信支付')).toHaveCount(0)
  await click(page, '我的订单')
  await page.reload()
  await expect(page.locator('.oneHistory')).toHaveCount(1)
  await expect(page.locator('.orderinfo')).toContainText('已支付')
  await expect(button(page, '编辑')).toHaveCount(0)
  await expect(button(page, '删除')).toHaveCount(0)
  await click(page, '展开明细')
  await expect(page.getByRole('article')).toContainText('拿铁咖啡')
  await click(page, '查看详情')
  await expect(page.locator('.pay_status')).toContainText('已支付')
  expect(calls.filter((r) => r.url.pathname.endsWith('/orderConfirm'))).toHaveLength(1)
  const method = calls.find((r) => r.url.pathname.endsWith('/payMethodConfirm'))
  expect(Object.fromEntries(new URLSearchParams(method?.body ?? ''))).toEqual({
    order_id: oid,
    method: '2',
  })
  const base = '/wechat/cate/pay/' + oid
  expect(calls.find((r) => r.url.pathname === base + '/JSAPI')).toMatchObject({
    method: 'POST',
    body: null,
  })
  expect(
    calls.some((r) => r.method === 'GET' && r.url.pathname === base && r.url.searchParams.get('pay_id')),
  ).toBeTruthy()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

test('暂不付款后可查询，未关单不能换现金，关闭后刷卡只登记方式。编辑预检后取消回补原做法', async ({
  page,
}) => {
  await page.goto(menu)
  await click(page, '拿铁咖啡')
  await page.getByLabel('制作要求').fill('少糖')
  await click(page, '保存到餐车')
  await expect(button(page, '我的餐车')).toContainText('28')
  await click(page, '我的餐车', '提交订单', '确认点单')
  await expect(page.locator('.orderinfo')).toContainText('少糖')
  await click(page, '我的订单')
  const check = page.waitForRequest(
    (r) => r.url().endsWith('/CateOrder/editOrderCheck') && r.method() === 'POST',
  )
  await click(page, '编辑')
  expect(new URLSearchParams((await check).postData() ?? '').get('oid')).toBeTruthy()
  await click(page, '微信支付', '继续微信支付', '暂不付款')
  await expect(page.locator('.notice-message')).toContainText('尚未完成')
  await click(page, '微信支付', '查询微信付款')
  await expect(page.locator('.notice-message')).toContainText('尚未完成')
  await click(page, '现金/刷卡', '现金', '确认选择')
  await expect(page.getByRole('alert')).toContainText('渠道支付')
  await click(page, '微信支付', '关闭未付微信单', '确认关单')
  await expect(page.locator('.notice-message')).toContainText('已终止')
  await click(page, '现金/刷卡', '刷卡', '确认选择')
  await expect(page.locator('.orderinfo')).toContainText('未支付')
  await expect(page.locator('.orderinfo')).toContainText('刷卡')
  await click(page, '查看详情')
  await click(page, '取消订单', '确认取消')
  await expect(cart(page)).toContainText('拿铁咖啡')
  await expect(cart(page)).toContainText('少糖')
})

test('历史删除须确认且不把未接单菜品放回餐车', async ({ page }) => {
  await page.goto(menu)
  await submit(page)
  await click(page, '我的订单', '删除', '暂不')
  await expect(page.locator('.oneHistory')).toHaveCount(1)
  await click(page, '删除', '确认删除')
  await expect(page.getByText('暂时没有任何您的订单信息。')).toBeVisible()
  await click(page, '我的餐车')
  await expect(cart(page)).toContainText('餐车里还没有菜品')
})
