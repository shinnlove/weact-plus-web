import { readFile } from 'node:fs/promises'
import { test, expect, type Locator, type Page } from '@playwright/test'
import type { Redemption } from '@weact/api'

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
    (r) => r.url().endsWith('/api/wemall/redemptions') && r.request().method() === 'POST',
  )
  await button(page, '确认兑换').click()
  const order: Redemption = await (await created).json()
  expect(order).toMatchObject({
    status: 'pending',
    points: 200,
    storeId: 'jinhua',
    size: 'M',
    deliveryMethod: method,
  })
  await expect(page).toHaveURL(new RegExp('/redemptions\\?id=' + order.id + '$'))
  await expect(
    page.getByRole('heading', { name: method === 'pickup' ? '待自提' : '待发货' }),
  ).toBeVisible()
  return order.id
}
async function sign(page: Page) {
  await button(page, '确认收货').click()
  await button(page, '确认签收').click()
  await expect(page.getByRole('heading', { name: '已完成' })).toBeVisible()
}

test('金华分店发货，顾客签收，总店通过积分流水定位兑换单并导出', async ({ page, context }) => {
  const id = await redeem(page, 'express')
  const store = await context.newPage()
  await merchant(store, 'subbranch')
  const current = row(store, id)
  await expect(current).toContainText('待发货')
  await expect(button(current, '确认自提')).toHaveCount(0)
  await button(current, '发货').click()
  const ship = dialog(store, '发货')
  await ship.getByPlaceholder('请输入快递公司').fill('顺丰速运')
  await ship.getByPlaceholder('请输入快递单号').fill('------')
  await button(ship, '确认发货').click()
  await expect(ship.getByText(/不能全部为连字符/)).toBeVisible()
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

test('自提兑换单只允许本店和总店查看，Pro200 无履约权，禁止发货', async ({ page, context }) => {
  const id = await redeem(page, 'pickup')
  const other = await context.newPage()
  await merchant(other, 'subbranch', 'hangzhou.lin')
  await other.goto('/subbranch/#/redemptions?id=' + id)
  await expect(other.getByText('暂无积分兑换单')).toBeVisible()
  await expect(dialog(other, '兑换单详情')).toHaveCount(0)
  const limited = await context.newPage()
  await merchant(limited, 'admin', 'suchuan.pro200')
  await expect(row(limited, id)).toContainText('待自提')
  await expect(button(limited, '确认自提')).toHaveCount(0)
  await expect(button(limited, '取消兑换')).toHaveCount(0)
  const admin = await context.newPage()
  await merchant(admin, 'admin')
  const current = row(admin, id)
  await expect(current).toContainText('待自提')
  await expect(button(current, '发货')).toHaveCount(0)
  await button(current, '确认自提').click()
  await button(dialog(admin, '确认自提'), '确认已取货').click()
  await expect(current).toContainText('已交付')
  await button(page, '刷新兑换单').click()
  await sign(page)
})

test('商户取消兑换退回积分，分店旧窗口不能再发货', async ({ page, context }) => {
  const id = await redeem(page, 'express')
  const store = await context.newPage()
  await merchant(store, 'subbranch')
  await button(row(store, id), '发货').click()
  const ship = dialog(store, '发货')
  await ship.getByPlaceholder('请输入快递公司').fill('顺丰速运')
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
