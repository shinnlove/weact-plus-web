import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true })
const offer = (page: Page) => page.getByRole('article').filter({ hasText: '圆领羊毛打底衫' })
const main = (page: Page) => page.getByRole('main')
test.use({ viewport: { width: 375, height: 812 } })

async function submit(page: Page) {
  await button(page, '提交兑换').click()
  const response = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/Home/ExchangeOrder/orderConfirm'),
  )
  await button(page, '确认兑换').click()
  const result = await response
  expect(result.ok()).toBeTruthy()
  const {
    data: { oid: id, score_pay: points },
  } = await result.json()
  const form = new URLSearchParams(result.request().postData()!)
  expect(result.request().headers()['idempotency-key']).toBeTruthy()
  const [item] = JSON.parse(form.get('shoppingListJson')!)
  expect(item.rule_id).toMatch(/^[a-z0-9]{32}$/)
  const order = {
    id,
    points,
    skuId: item.skuId,
    deliveryMethod: form.get('sendType') === '1' ? 'pickup' : 'express',
    deliveryId: form.get('deliveryId'),
  }
  await expect(page).toHaveURL(new RegExp('#/redemptions[?]id=' + order.id + '$'))
  await expect(main(page)).toContainText(order.id)
  return order
}

test('积分商城自提用会员资料，取消后退回原积分和库存，兑换流水可回到详情', async ({ page }) => {
  await page.goto('/wemall/#/points?tab=offers')
  await offer(page).getByRole('link', { name: '去兑换' }).click()
  await button(page, 'M').click()
  await expect(main(page)).toContainText('余 32 件')
  await button(page, '到店自提').click()
  await expect(page.getByLabel('自提人', { exact: true })).toHaveValue('顾客小禾')
  await expect(page.getByPlaceholder('详细收货地址')).toHaveCount(0)
  await expect(main(page)).toContainText('兑换后预计剩余 100 分')
  const order = await submit(page)
  expect(order).toMatchObject({
    skuId: 'SC-26126-OT-M',
    points: 200,
    deliveryMethod: 'pickup',
  })
  await expect(button(page, '确认收货')).toHaveCount(0)
  await link(page, '积分明细').click()
  const spent = page.getByRole('article').filter({ hasText: '积分兑换' })
  await expect(spent).toContainText('-200')
  await expect(spent).toContainText('余额 100')
  await spent.getByRole('link', { name: '兑换单 ' + order.id }).click()
  await button(page, '取消兑换').click()
  await button(page, '确认取消').click()
  await expect(page.getByRole('alert')).toContainText('请填写取消原因')
  await page.getByLabel('取消原因', { exact: true }).fill('尺码选错')
  await button(page, '确认取消').click()
  await expect(main(page)).toContainText('已退回 200 积分 · 尺码选错')
  await expect(button(page, '取消兑换')).toHaveCount(0)
  await link(page, '全部兑换单').click()
  await button(page, '已取消').click()
  await page.getByRole('link', { name: new RegExp(order.id) }).click()
  await link(page, '积分明细').click()
  const returned = page.getByRole('article').filter({ hasText: '取消返分' })
  await expect(returned).toContainText('+200')
  await expect(returned).toContainText('余额 300')
  await button(page, '积分换购').click()
  await offer(page).getByRole('link', { name: '去兑换' }).click()
  await button(page, 'M').click()
  await expect(main(page)).toContainText('余 32 件')
})

test('积分商城快递仅用地址编号，兑换页可新增并复用本人地址簿', async ({ page }) => {
  await page.goto('/wemall/#/points?tab=offers')
  await offer(page).getByRole('link', { name: '去兑换' }).click()
  await button(page, 'M').click()
  await expect(button(page, '到店自提')).toBeVisible()
  await button(page, '提交兑换').click()
  await expect(page.getByRole('alert')).toContainText('请从地址簿选择收货地址')
  await button(page, '地址簿').click()
  await button(page, '新增地址').click()
  const form = page.locator('form.account-form')
  for (const [name, value] of Object.entries({
    收货人: '小满',
    手机号码: '13900000001',
    省份: '上海市',
    城市: '上海市',
    区县: '静安区',
    详细地址: '示例路 2 号',
  }))
    await form.getByLabel(name, { exact: true }).fill(value)
  await button(page, '保存地址').click()
  await button(page, '使用地址').click()
  await expect(page.getByPlaceholder('详细收货地址')).toHaveValue('上海市静安区示例路 2 号')
  await page.reload()
  await expect(page.getByPlaceholder('详细收货地址')).toHaveValue('上海市静安区示例路 2 号')
  await button(page, 'M').click()
  const order = await submit(page)
  expect(order).toMatchObject({
    deliveryMethod: 'express',
    points: 200,
  })
  expect(order.deliveryId).toHaveLength(32)
  await expect(main(page)).toContainText('小满')
  await expect(main(page)).toContainText('上海市静安区示例路 2 号')
  await expect(main(page)).toContainText('快递配送 · 免运费')
  await expect(main(page)).toContainText('总部积分商城')
})

test('跨窗口已消费积分时拒绝重复消费，重新报价保留规格并展示差额', async ({ page, context }) => {
  const other = await context.newPage()
  for (const tab of [page, other]) {
    await tab.goto('/wemall/#/redeem/SC-26126')
    await button(tab, 'M').click()
    await button(tab, '到店自提').click()
    await expect(button(tab, '提交兑换')).toBeEnabled()
  }
  await submit(other)
  await button(page, '提交兑换').click()
  await button(page, '确认兑换').click()
  await expect(page.getByRole('alert')).toContainText('可用积分不足')
  await button(page, '重新报价').click()
  await expect(main(page)).toContainText('还差 100 分')
  await expect(button(page, 'M')).toHaveAttribute('aria-pressed', 'true')
  await expect(main(page)).toContainText('余 31 件')
  await expect(button(page, '提交兑换')).toHaveCount(0)
  await page.goto('/wemall/#/redemptions')
  await expect(page.getByRole('link', { name: /圆领羊毛打底衫/ })).toHaveCount(1)
})
