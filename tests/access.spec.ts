import { expect, test, type Page } from '@playwright/test'

async function enter(page: Page, username: string, plan: string, choice?: RegExp) {
  const account = page.locator('#username')
  if (choice) {
    await page.locator('form .el-select').click()
    await page.getByRole('option', { name: choice }).click()
    await expect(account).toHaveValue(username)
  } else {
    await account.fill(username)
  }
  await page.getByRole('button', { name: '进入云总店后台' }).click()
  await expect(page).toHaveURL(/#\/dashboard$/)
  await expect(page.locator('aside .plan')).toContainText(plan)
  await expect(page.getByRole('region', { name: '经营指标' })).toBeVisible()
}

async function logout(page: Page) {
  await page.getByRole('button', { name: '账号菜单' }).click()
  await page.getByText('退出登录').click()
  await expect(page).toHaveURL(/#\/login$/)
}

async function blocked(page: Page, path: string) {
  await page.goto('/admin/#/' + path)
  await expect(page).toHaveURL(/#\/dashboard$/)
  await expect(page.locator('.crumb')).toContainText('工作台')
}

test('手工增补使 Plus 可查看订单，切换至已收回权限的 Pro200 后菜单和直达同时关闭', async ({ page }) => {
  await page.goto('/admin/')
  await enter(page, 'suchuan.extra', 'Plus', /手工增补订单查看/)
  await page.getByRole('menuitem', { name: '全部订单', exact: true }).click()
  await expect(page).toHaveURL(/#\/orders$/)
  await expect(page.getByRole('heading', { name: '全部订单' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^SC\d+$/ }).first()).toBeVisible()
  await expect(
    page.getByRole('button', { name: /^(批量接单|接单|发货|改价|关闭订单|申请退单)$/ }),
  ).toHaveCount(0)
  await logout(page)
  await enter(page, 'suchuan.limited', 'Pro200', /手工收回订单管理/)
  await expect(page.getByRole('menuitem', { name: /订单管理|全部订单/ })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: '云库分拨' })).toBeVisible()
  await blocked(page, 'orders')
  await page.reload()
  await expect(page.getByRole('menuitem', { name: '商品列表' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /订单管理|全部订单/ })).toHaveCount(0)
})

test('Pro100 不可直达 ERP，Pro200 可查看 ERP，导入与回收站仍受限', async ({ page }) => {
  await page.goto('/admin/')
  await enter(page, 'suchuan.pro100', 'Pro100')
  await expect(page.getByRole('menuitem', { name: '全部订单', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /ERP 商品台账|云库分拨/ })).toHaveCount(0)
  await blocked(page, 'categories')
  await blocked(page, 'erp')
  await blocked(page, 'allocate')
  await blocked(page, 'carriers')
  await blocked(page, 'refunds')
  await blocked(page, 'coupons')
  await blocked(page, 'members')
  await blocked(page, 'gifts')
  await blocked(page, 'guides')
  await blocked(page, 'redemptions')
  await blocked(page, 'support')
  await blocked(page, 'reviews')
  await logout(page)
  await enter(page, 'suchuan.pro200', 'Pro200')
  await expect(page.getByRole('menuitem', { name: 'ERP 商品台账', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /批量导入|商品回收站/ })).toHaveCount(0)
  await page.goto('/admin/#/erp')
  await expect(page.locator('.crumb')).toContainText('ERP 商品台账')
  await expect(page.getByRole('heading', { name: /ERP/ })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: /ERP/ })).toBeVisible()
  await blocked(page, 'carriers')
  await blocked(page, 'import')
  await blocked(page, 'recycle')
  await blocked(page, 'points')
  await blocked(page, 'points-products')
})
