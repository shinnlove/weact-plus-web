import { expect, test, type Page } from '@playwright/test'
import type { MallOrder } from '@weact/api'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const coupon = (page: Page, name: string) => page.getByRole('article').filter({ hasText: name })
const act = (page: Page, name: string, action: string) =>
  coupon(page, name).getByRole('button', { name: action, exact: true }).click()

async function checkout(page: Page, id: string, size = 'M') {
  await page
    .locator('[data-product-id="' + id + '"]')
    .getByRole('link')
    .click()
  await button(page, '立即购买').click()
  await button(page, size).click()
  await button(page, '确定').click()
  await button(page, '填入演示地址').click()
  await button(page, '选择优惠券').click()
}

test.use({ viewport: { width: 375, height: 812 } })

test('领券后可在结算换券、撤销，未支付锁券，付款后进入已使用', async ({ page }) => {
  await page.goto('/wemall/')
  await page.getByRole('link', { name: '领券中心' }).click()
  await act(page, '金华新客礼', '立即领取')
  await button(page, '我的优惠券').click()
  await act(page, '金华新客礼', '使用说明')
  await expect(coupon(page, '金华新客礼')).toContainText('浙江金华店')
  await button(page, '返回').click()

  await checkout(page, 'SC-26103')
  const total = page.locator('footer .price')
  await act(page, '金华新客礼', '使用')
  await expect(total).toHaveText('¥1,249')
  await button(page, '选择优惠券').click()
  await act(page, '春日衣橱', '领取并使用')
  await expect(total).toHaveText('¥1,169.10')
  await button(page, '选择优惠券').click()
  await button(page, '不使用优惠券').click()
  await expect(total).toHaveText('¥1,299')
  await button(page, '选择优惠券').click()
  await act(page, '金华新客礼', '使用')
  await expect(page.getByPlaceholder('收货人姓名')).toHaveValue('示例顾客')

  const result = page.waitForResponse(
    (r) => r.request().method() === 'GET' && /\/api\/wemall\/orders\/WM\d+$/.test(r.url()),
  )
  await button(page, '提交订单').click()
  const order: MallOrder = await (await result).json()
  expect(order).toMatchObject({ payable: 1249, coupon: { name: '金华新客礼', amount: 50 } })
  await expect(page).toHaveURL(new RegExp('#/orders/' + order.id + '$'))
  await page.goto('/wemall/#/coupons?tab=mine')
  await button(page, '已锁定').click()
  await coupon(page, '金华新客礼').getByRole('link', { name: '待付款订单' }).click()
  await button(page, '模拟支付').click()
  await button(page, '确认支付').click()
  await expect(page.getByRole('heading', { name: '待发货', exact: true })).toBeVisible()
  await page.goto('/wemall/#/me')
  await page.getByRole('link', { name: '我的优惠券' }).click()
  await button(page, '已使用').click()
  await expect(coupon(page, '金华新客礼').getByRole('link', { name: '查看订单' })).toBeVisible()
  await expect(button(page, '出示券码')).toHaveCount(0)
})

test('运费不计入用券门槛，切店不能使用原店限定券', async ({ page }) => {
  await page.goto('/wemall/')
  await checkout(page, 'SC-26086')
  // 裤子 ¥499 加 ¥8 运费虽超过 ¥500，但商品未达门槛。领到的券仍应保留。
  await act(page, '金华新客礼', '领取并使用')
  await expect(coupon(page, '金华新客礼')).toContainText('未满 500 元')
  await expect(button(page, '使用')).toHaveCount(0)
  await button(page, '不使用优惠券').click()
  await expect(page.locator('footer .price')).toHaveText('¥507')
  await page.getByRole('link', { name: '回到首页' }).click()
  await button(page, '切换门店').click()
  await button(page, '杭州银泰店').click()
  await expect(button(page, '切换门店')).toContainText('杭州银泰店')
  await checkout(page, 'SC-26103')
  await expect(coupon(page, '金华新客礼')).toContainText('不适用于本店')
  await expect(button(page, '使用')).toHaveCount(0)
  await act(page, '春日衣橱', '领取并使用')
  await expect(page.locator('footer .price')).toHaveText('¥1,169.10')
})

test('另一页锁券后原报价失效，顾客可保留地址并主动取消用券', async ({ page, context }) => {
  await page.goto('/wemall/')
  await checkout(page, 'SC-26103')
  await act(page, '金华新客礼', '领取并使用')
  await expect(page.locator('footer .price')).toHaveText('¥1,249')

  const other = await context.newPage()
  await other.goto('/wemall/')
  await checkout(other, 'SC-26103', 'L')
  await act(other, '金华新客礼', '使用')
  await button(other, '提交订单').click()
  await expect(other).toHaveURL(/#\/orders\/WM\d+$/)

  await button(page, '提交订单').click()
  await expect(page.getByRole('alert')).toContainText('优惠券已被待付款订单锁定')
  await expect(button(page, '提交订单')).toHaveCount(0)
  await button(page, '不使用优惠券').click()
  await expect(page.locator('footer .price')).toHaveText('¥1,299')
  await expect(page.getByPlaceholder('收货人姓名')).toHaveValue('示例顾客')
  await expect(button(page, '提交订单')).toBeEnabled()
  await button(other, '取消订单').click()
  await button(other, '确认取消订单').click()
  await expect(other.getByRole('heading', { name: '已关闭', exact: true })).toBeVisible()
  await button(page, '选择优惠券').click()
  await act(page, '金华新客礼', '使用')
  await expect(page.locator('footer .price')).toHaveText('¥1,249')
})
