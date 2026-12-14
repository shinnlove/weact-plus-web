import { readFile } from 'node:fs/promises'
import { test, expect, type Locator, type Page } from '@playwright/test'

const button = (within: Locator | Page, name: string) =>
  within.getByRole('button', { name, exact: true })
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const row = (page: Page, id: string) => page.getByRole('row').filter({ hasText: id })
async function merchant(page: Page, scope: 'admin' | 'subbranch', user?: string) {
  await page.goto('/' + scope + '/')
  if (user) await page.locator('#username').fill(user)
  await button(page, scope === 'admin' ? '进入云总店后台' : '进入分店后台').click()
  await expect(page).toHaveURL(/#\/dashboard$/)
  await page.goto('/' + scope + '/#/redemptions')
  await expect(
    page.getByRole('heading', { name: scope === 'admin' ? '积分兑换单' : '本店兑换单' }),
  ).toBeVisible()
}
async function redeem(page: Page, method: 'express' | 'pickup') {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/wemall/#/redeem/SC-26126')
  await button(page, 'M').click()
  await button(page, method === 'pickup' ? '到店自提' : '填入演示地址').click()
  await button(page, '提交兑换').click()
  const created = page.waitForResponse(
    (r) => r.url().endsWith('/Home/ExchangeOrder/orderConfirm') && r.request().method() === 'POST',
  )
  await button(page, '确认兑换').click()
  const reply = await created
  const {
    data: { oid: id, score_pay: points },
  } = await reply.json()
  const form = new URLSearchParams(reply.request().postData()!)
  expect(form.get('sendType')).toEqual(method === 'pickup' ? '1' : '0')
  expect(points).toEqual(200)
  expect(JSON.parse(form.get('shoppingListJson')!)[0].skuId).toBe('SC-26126-OT-M')
  const order = { id }
  await expect(page).toHaveURL(new RegExp('/redemptions\\?id=' + order.id + '$'))
  await expect(
    page.getByRole('heading', { name: method === 'pickup' ? '待备货' : '待发货' }),
  ).toBeVisible()
  return order.id
}
async function sign(page: Page) {
  await button(page, '确认收货').click()
  await button(page, '确认签收').click()
  await expect(page.getByRole('heading', { name: '已完成' })).toBeVisible()
}

test('总部发货，顾客签收，总店通过积分流水定位兑换单并导出', async ({ page, context }) => {
  const id = await redeem(page, 'express')
  const store = await context.newPage()
  await merchant(store, 'admin')
  const current = row(store, id)
  await expect(current).toContainText('待发货')
  await expect(button(current, '确认备货')).toHaveCount(0)
  await button(current, '发货').click()
  const ship = dialog(store, '发货')
  await expect(ship.getByPlaceholder('请输入快递公司')).toHaveCount(0)
  await ship.getByPlaceholder('请输入快递单号').fill('   ')
  await button(ship, '确认发货').click()
  await expect(ship.getByText(/请填写 1 至 64 位快递单号/)).toBeVisible()
  await ship.getByPlaceholder('请输入快递单号').fill('SF3300190098')
  await button(ship, '确认发货').click()
  await expect(current).toContainText('已发货')
  await expect(button(current, '取消兑换')).toHaveCount(0)
  await button(page, '刷新兑换单').click()
  await expect(page.getByText(/SF3300190098/)).toBeVisible()
  await sign(page)
  const admin = await context.newPage()
  await merchant(admin, 'admin')
  await admin.goto('/admin/#/points')
  await button(row(admin, id), id).click()
  const detail = dialog(admin, '兑换单详情')
  await expect(detail).toContainText(id)
  await expect(detail).toContainText('已完成')
  await expect(detail).toContainText('SF3300190098')
  await button(detail, '关闭').click()
  await expect(admin.getByRole('textbox', { name: '搜索兑换单' })).toHaveValue(id)
  const download = admin.waitForEvent('download')
  await button(admin, '导出兑换单').click()
  const csv = await readFile(await (await download).path(), 'utf8')
  expect(csv).toContain(id)
  expect(csv).toContain('SF3300190098')
})

test('新单分店不可见，Pro200 无履约权，总部自提先备货后签收', async ({ page, context }) => {
  const id = await redeem(page, 'pickup')
  const other = await context.newPage()
  await merchant(other, 'subbranch', 'hangzhou.lin')
  await other.goto('/subbranch/#/redemptions?id=' + id)
  await expect(other.getByText('暂无积分兑换单')).toBeVisible()
  await expect(dialog(other, '兑换单详情')).toHaveCount(0)
  const limited = await context.newPage()
  await merchant(limited, 'admin', 'suchuan.pro200')
  await expect(row(limited, id)).toContainText('待备货')
  await expect(button(limited, '确认备货')).toHaveCount(0)
  await expect(button(limited, '取消兑换')).toHaveCount(0)
  const admin = await context.newPage()
  await merchant(admin, 'admin')
  const current = row(admin, id)
  await expect(current).toContainText('待备货')
  await expect(button(current, '发货')).toHaveCount(0)
  await button(current, '确认备货').click()
  await button(dialog(admin, '确认备货'), '确认已备货').click()
  await expect(current).toContainText('待自提')
  await button(page, '刷新兑换单').click()
  await sign(page)
})

test('总部取消兑换退回积分，旧窗口不能再发货', async ({ page, context }) => {
  const id = await redeem(page, 'express')
  const store = await context.newPage()
  await merchant(store, 'admin')
  await button(row(store, id), '发货').click()
  const ship = dialog(store, '发货')
  await expect(ship.getByPlaceholder('请输入快递公司')).toHaveCount(0)
  await ship.getByPlaceholder('请输入快递单号').fill('SF3300190099')
  const admin = await context.newPage()
  await merchant(admin, 'admin')
  await button(row(admin, id), '取消兑换').click()
  const close = dialog(admin, '取消兑换')
  await button(close, '确认取消兑换').click()
  await expect(close.getByText('请填写取消原因', { exact: true })).toBeVisible()
  await close.locator('textarea').fill('顾客希望改选大一码')
  await button(close, '确认取消兑换').click()
  await expect(row(admin, id)).toContainText('已取消')
  await button(ship, '确认发货').click()
  await button(ship, '刷新兑换单').click()
  await expect(row(store, id)).toContainText('已取消')
  await button(page, '刷新兑换单').click()
  await expect(page.getByText(/已退回 200 积分.*顾客希望改选大一码/)).toBeVisible()
  await admin.goto('/admin/#/points')
  await expect(row(admin, id)).toHaveCount(2)
  await expect(row(admin, id).filter({ hasText: '兑换退回' })).toContainText('300')
})
