import { test, expect, type Page } from '@playwright/test'

async function admin(page: Page, path: string) {
  await page.goto('/admin/')
  await page.getByRole('button', { name: '进入云总店后台' }).click()
  await expect(page).toHaveURL(/#\/dashboard$/)
  await page.goto('/admin/#/' + path)
}

test('自定义会员卡和图文权益保存后同步至商城，手动撤销恢复原内容', async ({ page, context }) => {
  await admin(page, 'privileges')
  const title = page.getByRole('textbox', { name: '卡面名称' })
  await expect(title).toBeVisible()
  await title.fill('素川 · 冬季会员卡')
  await page.getByLabel('通用会员权益').fill('素川门店穿搭服务')
  await page.getByLabel('选择卡面图片').setInputFiles({
    name: 'cover.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
  })
  await expect(page.getByAltText('选择卡面图片预览')).toBeVisible()
  await page.getByRole('button', { name: '保存会员设置' }).click()
  await expect(page.getByText('会员卡、等级与权益已保存')).toBeVisible()
  await title.fill('误操作')
  await page.getByRole('button', { name: '撤销修改' }).click()
  await expect(title).toHaveValue('素川 · 冬季会员卡')
  const shop = await context.newPage()
  await shop.goto('/wemall/#/points?tab=tiers')
  await expect(shop.getByRole('heading', { name: '素川 · 冬季会员卡' })).toBeVisible()
  await expect(shop.getByText('素川门店穿搭服务')).toBeVisible()
})

test('总店设置一次领两张和人数上限，顾客从链接领取，领券明细区分人数与张数', async ({
  page,
  context,
}) => {
  await admin(page, 'coupons')
  await page.getByRole('button', { name: '新建优惠券' }).click()
  const editor = page.getByRole('dialog', { name: '新建优惠券' })
  await editor.getByLabel('优惠券名称').fill('金华冬季双券')
  await editor.locator('#per-claim').fill('2')
  await editor.locator('#max-recipients').fill('1')
  await editor.getByRole('button', { name: '确认创建' }).click()
  const row = page.getByRole('row').filter({ hasText: '金华冬季双券' })
  await row.getByRole('button', { name: '详情' }).click()
  const detail = page.getByRole('dialog', { name: '优惠券详情' })
  const link = await detail.getByLabel('演示领券链接').inputValue()
  const shop = await context.newPage()
  await shop.goto(link)
  await expect(shop.getByRole('article')).toHaveCount(1)
  await shop.getByRole('button', { name: '立即领取' }).click()
  await expect(shop.getByRole('article')).toHaveCount(0)
  await shop.getByRole('button', { name: '我的优惠券', exact: true }).click()
  await expect(shop.getByRole('article').filter({ hasText: '金华冬季双券' })).toHaveCount(2)
  await detail.getByRole('button', { name: '刷新' }).click()
  await expect(detail).toContainText('领券明细 · 1 人')
  await expect(detail).toContainText('已领 2 / 100 张')
})

test('旧优惠券录入只做必填校验，不提交凭据或伪造成功', async ({ page }) => {
  await admin(page, 'coupons')
  await page.getByRole('button', { name: '录入优惠券', exact: true }).click()
  const form = page.getByRole('dialog', { name: '录入优惠券' })
  await form.getByRole('button', { name: '核对录入信息' }).click()
  await expect(form.getByText('请填写优惠券编号')).toBeVisible()
  await form.getByLabel('优惠券编号').fill('TEST-001')
  await form.getByLabel('验证密码').fill('demo')
  await form.getByLabel('会员卡号').fill('TEST-001')
  await form.getByText('正价', { exact: true }).click()
  await form.getByLabel('录入人').fill('演示账号')
  await form.getByRole('button', { name: '核对录入信息' }).click()
  await page.getByRole('button', { name: '确认核对', exact: true }).click()
  await expect(form.getByLabel('验证密码')).toHaveValue('')
  await expect(form.getByText(/未核销或入账/)).toBeVisible()
})

test('积分商城批量下架保留等级规则，上架后顾客可再次换购', async ({ page, context }) => {
  await admin(page, 'points-products')
  const row = page.getByRole('row').filter({ hasText: 'SC-26103' })
  const other = page.getByRole('row').filter({ hasText: 'SC-26126' })
  const click = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  const selectBoth = async () => {
    await row.locator('label.el-checkbox').click()
    await other.locator('label.el-checkbox').click()
  }
  await selectBoth()
  await click('批量下架')
  await click('确认移出积分商城')
  await expect(row).toContainText('未上架')
  await expect(row).toContainText('1000 分')
  await expect(other).toContainText('未上架')
  const shop = await context.newPage()
  await shop.goto('/wemall/#/points?tab=offers')
  const offer = shop.getByRole('article').filter({ hasText: '双面羊毛大衣' })
  await expect(shop.getByRole('button', { name: '刷新积分' })).toBeVisible()
  await expect(offer).toHaveCount(0)
  await selectBoth()
  await click('批量上架')
  await click('确认上架积分商城')
  await expect(row).toContainText('已上架')
  await shop.getByRole('button', { name: '刷新积分' }).click()
  await expect(offer).toBeVisible()
})
