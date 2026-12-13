import { test, expect, type Page } from '@playwright/test'

const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const row = (page: Page, code: string) => page.getByRole('row').filter({ hasText: code })
async function photo(page: Page, color: string) {
  const content = await page.evaluate((fill) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 72
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, 72, 72)
    return canvas.toDataURL('image/png').split(',')[1]
  }, color)
  return { name: color + '.png', mimeType: 'image/png', buffer: Buffer.from(content, 'base64') }
}

test.beforeEach(async ({ page }) => {
  await page.goto('/admin/')
  await page.getByRole('button', { name: '进入云总店后台' }).click()
  await expect(page).toHaveURL(/#\/dashboard$/)
  await page.goto('/admin/#/products')
  await expect(row(page, 'SC-26103')).toBeVisible()
})

test('普通商品按末级分类保存图集、图文和自提规则，返分与会员换购分开校验', async ({ page }) => {
  await page.getByRole('button', { name: '新增商品' }).click()
  const edit = dialog(page, '新增商品')
  await edit.getByText('普通商品', { exact: true }).click()
  await expect(edit.getByText('适用性别')).toHaveCount(0)
  await edit.getByPlaceholder('请输入商品名称').fill('柔软毛巾')
  await edit.getByPlaceholder('请输入唯一货号').fill('HOUSE-001')
  const save = edit.getByRole('button', { name: '保存商品' })
  await save.click()
  await expect(edit.getByText(/请选择当前商品类型下的末级分类/)).toBeVisible()
  await edit.locator('.el-select__wrapper').filter({ hasText: '请选择末级分类' }).click()
  await page.getByText('家居用品', { exact: true }).click()
  await edit.getByPlaceholder('请输入零售价').fill('35')
  await edit.getByPlaceholder('请输入吊牌价').fill('48')
  await edit.getByPlaceholder('请输入重量').fill('0.2')
  await edit.getByPlaceholder('件、套、双').fill('条')
  await save.click()
  await expect(edit.getByText(/请为商品选择 1 至 5 张图片/)).toBeVisible()
  const blue = await photo(page, 'blue')
  const orange = await photo(page, 'orange')
  const file = edit.locator('.product-gallery input[type="file"]')
  await file.setInputFiles([blue, orange])
  await edit.getByRole('button', { name: '第 2 张图片前移' }).click()
  await expect(edit.getByAltText('商品封面预览')).toHaveAttribute(
    'src',
    'data:image/png;base64,' + orange.buffer.toString('base64'),
  )
  await expect(edit.getByLabel('规格 1 颜色')).toHaveValue('默认')
  await edit.getByLabel('规格 1 名称').fill('小号')
  await edit.getByLabel('规格 1 库存').fill('8')
  await edit.getByText('免邮', { exact: true }).click()
  await page.getByRole('option', { name: '使用邮费模板' }).click()
  await edit.getByText('快递或到店自提', { exact: true }).click()
  await page.getByRole('option', { name: '仅到店自提' }).click()
  await expect(edit.getByRole('combobox', { name: '邮费规则' })).toBeDisabled()
  await edit.getByText('不提成', { exact: true }).click()
  await page.getByRole('option', { name: '固定金额' }).click()
  await edit.getByLabel('提成数值').fill('36')
  await save.click()
  await expect(edit.getByText(/固定提成须大于 0/)).toBeVisible()
  await edit.getByLabel('提成数值').fill('5')
  await edit.getByRole('switch', { name: '购买返分' }).press('Space')
  await edit.getByLabel('返还积分').fill('15')
  await edit.getByRole('switch', { name: '积分换购' }).press('Space')
  await save.click()
  await expect(edit.getByText(/至少选择一个会员等级/)).toBeVisible()
  await edit.getByText('2 级会员', { exact: true }).click()
  await edit.getByLabel('2 级换购积分').fill('90')
  await edit.getByRole('button', { name: '添加小标题' }).click()
  await edit.getByPlaceholder('请输入图文小标题').fill('洗护提示')
  await edit.getByRole('button', { name: '添加正文' }).click()
  await edit.getByPlaceholder('请输入图文正文').fill('请低温洗涤。<em>分色清洗</em>')
  await edit.locator('input[aria-label="图文配图文件"]').setInputFiles(blue)
  await expect(edit.getByAltText('图文配图 3')).toBeVisible()
  await save.click()
  await expect(edit).toBeHidden()
  await page.reload()
  await row(page, 'HOUSE-001').getByText('柔软毛巾').click()
  const detail = dialog(page, '商品详情')
  for (const text of [
    '仅到店自提',
    '免邮',
    '固定金额 5 元',
    '15 分',
    '2 级会员 · 90 分',
    '洗护提示',
    '请低温洗涤。<em>分色清洗</em>',
  ]) {
    await expect(detail.getByText(text, { exact: true })).toBeVisible()
  }
  await expect(detail.getByAltText('商品图片 2')).toBeVisible()
  await expect(detail.getByAltText('图文配图 3')).toBeVisible()
})

test('服装原规格可改条码与排序，库存和已售受保护，无库存新规格可显式移除', async ({ page }) => {
  const product = row(page, 'SC-26103')
  const open = () => product.getByRole('button', { name: '编辑' }).click()
  const edit = dialog(page, '编辑商品')
  const save = edit.getByRole('button', { name: '保存商品' })
  await open()
  await expect(edit.getByRole('button', { name: '删除规格 1' })).toBeDisabled()
  await edit.getByLabel('规格 1 条形码').fill('000157')
  await edit.getByLabel('规格 1 排序').fill('99')
  await edit.getByRole('button', { name: '添加规格' }).click()
  await edit.getByLabel('规格 4 颜色').fill('烟灰')
  await edit.getByLabel('规格 4 尺码').fill('XXL')
  await edit.getByLabel('规格 4 排序').fill('1')
  await save.click()
  await expect(edit).toBeHidden()
  await open()
  await expect(edit.getByLabel('规格 1 颜色')).toHaveValue('烟灰')
  await expect(edit.getByLabel('规格 4 条形码')).toHaveValue('000157')
  await edit.getByRole('button', { name: '删除规格 1' }).click()
  await page.getByRole('button', { name: '确认移除' }).click()
  await save.click()
  await expect(edit).toBeHidden()
  await page.reload()
  await product.getByText('SC-26103', { exact: true }).click()
  const detail = dialog(page, '商品详情')
  await expect(detail.getByText('烟灰')).toHaveCount(0)
  await expect(detail.getByText('000157', { exact: true })).toBeVisible()
  await expect(detail.getByText('已售', { exact: true })).toBeVisible()
})
