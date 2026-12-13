import { expect, test, type Page } from '@playwright/test'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
async function admin(page: Page) {
  await page.goto('/admin/')
  await button(page, '进入云总店后台').click()
  await expect(page).toHaveURL(/#\/dashboard$/)
  await page.getByRole('menuitem', { name: '分店管理' }).click()
  await expect(page.getByRole('heading', { name: '分店管理' })).toBeVisible()
}
test('云总店编辑门店并停复业，独立的商城目录按位置显示营业分店', async ({ page, context }) => {
  await admin(page)
  const row = page.getByRole('row').filter({ hasText: '浙江金华店' })
  await page.getByPlaceholder('输入查询内容').fill('金华')
  await button(page, '查询').click()
  await expect(page.getByText('杭州银泰店', { exact: true })).toHaveCount(0)
  await row.getByText('编辑', { exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '编辑分店' })
  await dialog.getByLabel('街道地址').fill('演示街 12 号')
  await dialog.getByLabel('纬度').fill('91')
  await button(page, '保存分店').click()
  await expect(dialog).toContainText('有效经纬度')
  await dialog.getByLabel('纬度').fill('29.08')
  await button(page, '保存分店').click()
  await expect(row).toContainText('演示街 12 号')
  const mall = await context.newPage()
  await mall.setViewportSize({ width: 390, height: 830 })
  const assets: number[] = []
  mall.on('response', (r) => {
    if (r.url().includes('/wemall/assets/')) assets.push(r.status())
  })
  await mall.goto('/wemall/')
  await button(mall, '切换门店').click()
  await mall.getByText('查看所有实体门店与地址').click()
  await expect(mall.locator('main').getByText('线上云总店', { exact: true })).toHaveCount(0)
  await button(mall, '使用金华示例位置').click()
  await expect(mall.locator('.shop').first()).toContainText('浙江金华店')
  await expect(mall.locator('.shop').first()).toContainText('0 米')
  await mall.locator('.shop').first().click()
  await expect(mall.getByText('演示街 12 号')).toBeVisible()
  await expect(mall.getByText('我的导购')).toBeVisible()
  expect(assets.filter((status) => status >= 400)).toEqual([])
  await row.getByRole('button', { name: '停业' }).click()
  await button(page, '确认变更').click()
  await expect(row).toContainText('恢复营业')
  await mall.reload()
  await expect(mall.getByRole('alert')).toContainText('停业')
  await mall.getByText('查看所有店铺').click()
  await expect(mall.locator('.shop')).toHaveCount(2)
  await row.getByRole('button', { name: '恢复营业' }).click()
  await button(page, '确认变更').click()
  await expect(row).toContainText('营业中')
  await mall.reload()
  await expect(mall.locator('.shop')).toHaveCount(3)
})
test('新增分店时标志和店招各上传一次，新增不分配导购、账户或库存', async ({ page, context }) => {
  await admin(page)
  await button(page, '新增分店').click()
  const modal = page.getByRole('dialog', { name: '新增分店' })
  for (const [label, value] of [
    ['分店名称', '示例体验店'],
    ['省份', '浙江省'],
    ['城市', '金华市'],
    ['区县', '婺城区'],
    ['街道地址', '示例街 7 号'],
    ['店铺描述', '虚构门店说明'],
  ])
    await modal.getByLabel(label, { exact: true }).fill(value)
  await button(page, '保存分店').click()
  await expect(modal).toContainText('请上传店铺标志')
  const image = await page.locator('h2').first().screenshot({ type: 'png' })
  for (const label of ['店铺标志', '店招图片']) {
    const uploaded = page.waitForResponse((r) => r.url().endsWith('/subImgUpload'))
    await modal
      .getByLabel(label, { exact: true })
      .setInputFiles({ name: 'sample.png', mimeType: 'image/png', buffer: image })
    expect((await (await uploaded).json()).errCode).toBe(0)
    await expect(modal.getByAltText(label + '预览')).toBeVisible()
  }
  await button(page, '保存分店').click()
  await expect(page.getByRole('row').filter({ hasText: '示例体验店' })).toContainText('营业中')
  const mall = await context.newPage()
  await mall.goto('/wemall/#/stores')
  await expect(mall.locator('body')).toContainText('示例体验店')
  await mall.getByText('示例体验店').click()
  await expect(mall.getByText('虚构门店说明')).toBeVisible()
  await expect(mall.getByText('本店导购')).toHaveCount(0)
})
