import { test, expect, type Page, type Locator } from '@playwright/test'
import type { MallOrder, Review } from '@weact/api'

const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true })
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true })
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const row = (page: Page, text: string) => page.getByRole('row').filter({ hasText: text })
const product = '/wemall/#/product/SC-26103'
const item = '燕麦色很温柔，M 码里面还能叠穿一件薄毛衣。'
const service = '陈溪帮我量了袖长，推荐的尺码很合适。'
const reply = '谢谢分享，羊毛大衣建议干洗。'

async function switchStore(page: Page, name: string) {
  await button(page, '切换门店').click()
  await button(page, name).click()
  await expect(button(page, '切换门店')).toContainText(name)
}

async function complete(page: Page, merchant: Page, online: boolean) {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(product)
  if (online) {
    await expect(page.getByText(/仅支持快递配送/)).toBeVisible()
    await expect(page.getByText(/到店自提/)).toHaveCount(0)
  }
  await button(page, '立即购买').click()
  await button(page, 'M').click()
  await button(page, '确定').click()
  await button(page, '填入演示地址').click()
  const created = page.waitForResponse(
    (r) => r.request().method() === 'GET' && /\/api\/wemall\/orders\/WM\d+$/.test(r.url()),
  )
  await button(page, '提交订单').click()
  const order: MallOrder = await (await created).json()
  await button(page, '模拟支付').click()
  await button(page, '确认支付').click()
  await expect(page.getByRole('heading', { name: '待发货', exact: true })).toBeVisible()
  await expect(link(page, '去评价')).toHaveCount(0)
  const scope = online ? 'admin' : 'subbranch'
  await merchant.goto('/' + scope + '/')
  await button(merchant, online ? '进入云总店后台' : '进入分店后台').click()
  await expect(merchant).toHaveURL(/#\/dashboard$/)
  await merchant.goto('/' + scope + '/#/orders')
  const current = row(merchant, order.number)
  await button(current, '接单').click()
  await button(dialog(merchant, '接单'), '确认接单').click()
  await button(current, '发货').click()
  const ship = dialog(merchant, '发货')
  await ship.getByPlaceholder('请输入快递公司').fill('顺丰速运')
  await ship.getByPlaceholder('请输入快递单号').fill('SF330088889999')
  await button(ship, '确认发货').click()
  await expect(current).toContainText('已发货')
  await page.reload()
  await button(page, '确认收货').click()
  await button(page, '确认签收').click()
  await expect(link(page, '去评价')).toBeVisible()
  return order
}
async function publish(page: Page, order: MallOrder) {
  await button(page, '提交评价').click()
  const posted = page.waitForResponse(
    (r) => r.url().endsWith('/orders/' + order.id + '/reviews') && r.request().method() === 'POST',
  )
  await button(page, '确认发表').click()
  const response = await posted
  expect(response.ok()).toBeTruthy()
  await expect(page.getByRole('heading', { name: '评价已发表' })).toBeVisible()
  await expect(button(page, '提交评价')).toHaveCount(0)
  return { body: response.request().postDataJSON(), entries: (await response.json()) as Review[] }
}

test('签收后分别评价商品和成交导购，分店回复后在订单与对应口碑可见', async ({ page, context }) => {
  const branch = await context.newPage()
  const order = await complete(page, branch, false)
  expect(order.guideName).toBe('陈溪')
  await link(page, '我的订单').click()
  await button(page, '待评价').click()
  await page.getByRole('link').filter({ hasText: order.number }).click()
  await link(page, '去评价').click()
  await expect(page.getByRole('checkbox', { name: '匿名评价' })).toBeChecked()
  await expect(page.getByText(/商城匿名展示，商家可核对订单/)).toBeVisible()
  await button(page, '提交评价').click()
  await expect(page.getByText('请先选择星级')).toHaveCount(2)
  await button(page, '双面羊毛大衣 5 星').click()
  await page.getByLabel('双面羊毛大衣评价内容').fill(item)
  await button(page, '导购陈溪 4 星').click()
  await expect(page.getByText('请填写评价内容')).toBeVisible()
  await page.getByLabel('导购陈溪评价内容').fill(service)
  const { entries } = await publish(page, order)
  expect(entries).toHaveLength(2)
  for (const entry of entries) {
    expect(entry).toMatchObject({ anonymous: true, author: '匿名顾客', storeId: 'jinhua' })
    expect(entry).not.toHaveProperty('orderNumber')
  }

  await branch.goto('/subbranch/#/reviews')
  await branch.getByRole('textbox', { name: '搜索评价' }).fill(order.number)
  await expect(row(branch, service)).toContainText('匿名顾客')
  await button(row(branch, item), '回复').click()
  const form = dialog(branch, '回复评价')
  await form.locator('textarea').fill(reply)
  await button(form, '发布回复').click()
  await expect(row(branch, item)).toContainText('已回复')
  await button(page, '刷新评价').click()
  await expect(page.getByText(reply)).toBeVisible()
  await link(page, '已评价订单').click()
  await page.getByRole('link').filter({ hasText: order.number }).click()
  await link(page, '查看评价').click()
  await expect(page.getByText(reply)).toBeVisible()
  await expect(button(page, '提交评价')).toHaveCount(0)

  await page.goto(product)
  const feed = page.getByRole('region', { name: '商品评价' })
  await expect(feed).toContainText(item)
  await expect(feed).toContainText(reply)
  await expect(feed).not.toContainText(order.number)
  await expect(feed).not.toContainText(service)
  await page.goto('/wemall/#/guides')
  await button(page.getByRole('article').filter({ hasText: '浙江金华店' }), '查看服务评价').click()
  const reviews = page.getByRole('region', { name: '服务评价' })
  await expect(reviews).toContainText(service)
  await expect(reviews).not.toContainText(item)
  await page.goto('/wemall/')
  await button(page, '选择导购').click()
  await button(page, '陈溪的服务评价').click()
  await expect(reviews).toContainText(service)
  await button(page, '返回列表').click()
  await expect(button(page, '陈溪')).toHaveAttribute('aria-pressed', 'true')
})

for (const online of [true, false]) {
  test(
    (online ? '线上云总店' : '未绑定导购的实体店') + '订单切换门店或导购后仍仅评价商品',
    async ({ page, context }) => {
      await page.goto('/wemall/')
      if (online) {
        await switchStore(page, '线上云总店')
        await expect(button(page, '选择导购')).toHaveCount(0)
        await page.goto('/wemall/#/guides')
        await expect(page.getByText('当前为线上云总店')).toBeVisible()
        await expect(button(page, '选择导购')).toHaveCount(0)
      } else {
        await button(page, '选择导购').click()
        await button(page, '暂不选择').click()
        await expect(button(page, '暂不选择')).toBeHidden()
      }
      const order = await complete(page, await context.newPage(), online)
      expect(order).toMatchObject({ storeId: online ? 'online' : 'jinhua', guideId: '', guideName: '' })
      await page.goto('/wemall/')
      if (online) await switchStore(page, '浙江金华店')
      await button(page, '选择导购').click()
      await button(page, '方晴').click()
      await expect(button(page, '选择导购')).toContainText('方晴')
      await page.goto('/wemall/#/orders/' + order.id)
      await link(page, '去评价').click()
      await expect(page.getByText('已完成 0 / 1')).toBeVisible()
      await expect(page.getByRole('main')).not.toContainText('导购')
      await expect(page.getByRole('textbox')).toHaveCount(1)
      await button(page, '双面羊毛大衣 5 星').click()
      await page.getByLabel('双面羊毛大衣评价内容').fill(item)
      await page.getByRole('checkbox', { name: '匿名评价' }).uncheck()
      const { body, entries } = await publish(page, order)
      expect(body).not.toHaveProperty('guide')
      expect(entries).toHaveLength(1)
      expect(entries[0]).toMatchObject({ kind: 'product', anonymous: false, storeId: order.storeId })
      expect(entries[0].author).toMatch(/^.\*\*$/u)
      const feed = page.getByRole('region', { name: '商品评价' })
      if (online) {
        await page.goto(product)
        await expect(feed).toContainText('浙江金华店 · 1 条')
        await expect(feed).not.toContainText(item)
        await page.goto('/wemall/')
        await switchStore(page, '线上云总店')
      }
      await page.goto(product)
      await expect(feed).toContainText(item)
      await expect(feed).toContainText(entries[0].author)
    },
  )
}
