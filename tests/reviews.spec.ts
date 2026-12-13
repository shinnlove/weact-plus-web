import { readFile } from 'node:fs/promises'
import { test, expect, type Page, type Locator } from '@playwright/test'

const button = (within: Page | Locator, name: string) =>
  within.getByRole('button', { name, exact: true })
const entry = (page: Page, term: string) => page.getByRole('row').filter({ hasText: term })
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const first = '燕麦棕比照片里暖一点'
const anonymous = '肩线很利落'
async function open(page: Page, scope: 'admin' | 'subbranch', user?: string) {
  await page.goto('/' + scope + '/')
  if (user) await page.locator('#username').fill(user)
  await button(page, scope === 'admin' ? '进入云总店后台' : '进入分店后台').click()
  await expect(page).toHaveURL(/#\/dashboard$/)
  await page.goto('/' + scope + '/#/reviews')
  await expect(entry(page, first)).toBeVisible()
}
test('云总店按星级、商品和门店导出评价，匿名评价与公开回复均可查看', async ({ page }) => {
  await open(page, 'admin', 'suchuan.pro200')
  await expect(button(page, '回复')).toHaveCount(0)
  for (const [label, choice] of [
    ['评价类型', '商品评价'],
    ['评价门店', '杭州银泰店'],
    ['评价星级', '4 星'],
  ]) {
    await page.getByRole('combobox', { name: label }).press('Enter')
    await page.getByRole('option', { name: choice, exact: true }).click()
  }
  await expect(entry(page, first)).toHaveCount(0)
  const current = entry(page, anonymous)
  await expect(current).toContainText('匿名顾客')
  await button(current, '详情').click()
  const details = dialog(page, '评价详情')
  await expect(details).toContainText('商家回复')
  await expect(details).toContainText('袖长')
  await button(details, '关闭').click()
  const download = page.waitForEvent('download')
  await button(page, '导出评价').click()
  const csv = await readFile(await (await download).path(), 'utf8')
  expect(csv).toContain('匿名顾客')
  expect(csv).toContain(anonymous)
  expect(csv).not.toContain(first)
})

test('分店仅可见本店评价，总店和分店并发回复时只发布一次', async ({ page, context }) => {
  await open(page, 'subbranch')
  await expect(entry(page, anonymous)).toHaveCount(0)
  const admin = await context.newPage()
  await open(admin, 'admin')
  for (const view of [page, admin]) {
    await view.getByRole('textbox', { name: '搜索评价' }).fill(first)
    await button(entry(view, first), '回复').click()
  }
  const branch = dialog(page, '回复评价')
  const hq = dialog(admin, '回复评价')
  await button(branch, '发布回复').click()
  await expect(branch.getByText('请填写回复内容', { exact: true })).toBeVisible()
  await branch.locator('textarea').fill('这套搭配也很适合叠穿。')
  await button(branch, '发布回复').click()
  await expect(entry(page, first)).toContainText('已回复')
  await hq.locator('textarea').fill('旧窗口重复回复')
  await button(hq, '发布回复').click()
  await button(hq, '刷新评价').click()
  await expect(entry(admin, first)).toContainText('已回复')
  await expect(button(entry(admin, first), '回复')).toHaveCount(0)
  await button(entry(admin, first), '详情').click()
  const details = dialog(admin, '评价详情')
  await expect(details).toContainText('这套搭配也很适合叠穿。')
  await expect(details).not.toContainText('旧窗口重复回复')
})
