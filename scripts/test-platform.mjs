// 离线门户和企业授权共享 Admin 构建，切换时保持各自的会话与路由。
import { chromium, expect } from '@playwright/test'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const button = (root, name) => root.getByRole('button', { name, exact: true })
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 888 }, offline: true })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) errors.push('外部请求')
  })
  await page.goto(new URL('../dist-demo/WeAct.html', import.meta.url).href)
  await expect(page.getByText('新版后台')).toHaveCount(0)
  await page.locator('[data-app="admin"]').click()
  const admin = page.frameLocator('#admin')
  await button(admin, '进入云总店后台').click()
  await expect(admin.getByRole('heading', { name: '经营工作台' })).toBeVisible()
  await page.locator('[data-app="platform"]').click()
  const platform = page.frameLocator('#platform')
  const row = platform.getByRole('row').filter({ hasText: '商品与库存管理' })
  await expect(row).toContainText('生效中')
  for (const [label, result] of [
    ['暂停', '已暂停'],
    ['开通', '生效中'],
  ]) {
    await button(row, label).click()
    await platform.locator('.el-message-box .el-button--primary').click()
    await expect(row).toContainText(result)
  }
  await page.locator('[data-app="admin"]').click()
  await expect(admin.getByRole('heading', { name: '经营工作台' })).toBeVisible()
  await page.locator('[data-app="platform"]').click()
  await button(platform, '退出').click()
  await expect(page.locator('#directory')).toBeVisible()
  expect(errors).toEqual([])
  console.log('平台授权暂停、开通、返回目录和总店会话隔离通过，无外部请求。')
} finally {
  await browser.close()
}
