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
  await expect(page.locator('nav [data-app="platform"]')).toHaveCount(0)
  const entry = button(page, '超级管理后台')
  await entry.click()
  const platform = page.frameLocator('#platform')
  const signIn = button(platform, '进入超级管理后台')
  const username = platform.locator('#username')
  const password = platform.locator('#password')
  const locked = async () => {
    await expect(platform.getByRole('heading', { name: '超级管理员登录' })).toBeVisible()
    await expect(platform.locator('.contracts, .el-table, .el-dialog')).toHaveCount(0)
    await expect(platform.locator('body')).not.toContainText('素川服饰')
    await expect(password).toHaveValue('')
    await expect(signIn).toBeDisabled()
  }
  await locked()
  await expect(username).toHaveValue('')
  for (const [account, secret] of [
    ['suchuan.owner', 'weact123'],
    ['platform', 'wrong'],
  ]) {
    await username.fill(account)
    await password.fill(secret)
    await signIn.click()
    await expect(platform.getByRole('alert')).toContainText('账号或密码错误')
    await locked()
  }
  await button(platform, '填入演示账号').click()
  await expect(username).toHaveValue('platform')
  await expect(platform.locator('.contracts')).toHaveCount(0)
  await signIn.click()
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
  await locked()
  await expect(username).toHaveValue('')
  await page.locator('[data-app="admin"]').click()
  await expect(admin.getByRole('heading', { name: '经营工作台' })).toBeVisible()
  await entry.click()
  await locked()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(entry).toBeInViewport()
  await expect(signIn).toBeInViewport()
  await username.fill('platform')
  await password.fill('weact123')
  await password.press('Enter')
  await expect(platform.locator('.contracts')).toBeVisible()
  await page.locator('#refresh').click()
  await locked()
  expect(errors).toEqual([])
  console.log(
    '超级管理员独立登录、错密与商户拒绝、暂停与开通、退出、刷新、手机宽度与总店会话隔离通过，无外部请求。',
  )
} finally {
  await browser.close()
}
