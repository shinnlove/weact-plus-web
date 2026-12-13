import { expect, test, type Page } from '@playwright/test'
import { encodeCsv, headers, examples } from '../apps/admin/src/pages/importCsv'

async function download(page: Page, name: string) {
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name }).click()
  const stream = await (await pending).createReadStream()
  return Buffer.concat(await stream.toArray()).toString('utf8')
}

test.beforeEach(async ({ page }) => {
  await page.goto('/admin/')
  await page.getByRole('button', { name: '进入云总店后台' }).click()
  await expect(page).toHaveURL(/#\/dashboard$/)
  await page.goto('/admin/#/erp')
  await expect(page.getByText('SC-26103', { exact: true })).toBeVisible()
})

test('按 SKU 筛选导出，切换分店后只能查看门店库存', async ({ page }) => {
  await page.getByPlaceholder('商品名称、货号、SKU 或条形码').fill('SC-26103-OT-M')
  await expect(page.getByText('共 1 款商品')).toBeVisible()
  const detail = await download(page, '导出 SKU 明细')
  expect(detail).toContain('SC-26103-OT-M')
  expect(detail).not.toContain('SC-26086')
  const scope = page.getByRole('combobox', { name: '库存范围' })
  await scope.press('Enter')
  await page.getByRole('option', { name: '浙江金华店' }).click()
  await expect(page.getByText('SC-26103', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '入库', exact: true })).toHaveCount(0)
  expect(await download(page, '导出 SKU 明细')).toContain('浙江金华店')
  const stores = await download(page, '导出门店汇总')
  for (const name of ['云总库', '线上商城', '浙江金华店', '杭州银泰店']) expect(stores).toContain(name)
})

test('导入预检拦截重复规格，通过后一次新增两条规格并保留前导零', async ({ page }) => {
  await page.getByRole('button', { name: '批量导入' }).click()
  const template = await download(page, '下载 CSV 模板')
  const choose = (text: string) =>
    page
      .locator('input[type=file]')
      .setInputFiles({ name: 'test.csv', mimeType: 'text/csv', buffer: Buffer.from(text) })
  await choose(encodeCsv([headers, examples[0], examples[0]]))
  await expect(page.getByText(/颜色和尺码重复/)).toBeVisible()
  const confirm = page.getByRole('button', { name: '确认导入' })
  await expect(confirm).toBeDisabled()
  await choose(template)
  await expect(page.getByText(/预检通过/)).toBeVisible()
  await confirm.click()
  await page.getByRole('button', { name: '确认新增' }).click()
  await expect(page.getByRole('heading', { name: '导入成功' })).toBeVisible()
  await page.getByRole('button', { name: '查看 ERP 台账' }).click()
  await page.getByPlaceholder('商品名称、货号、SKU 或条形码').fill('001258060027')
  await expect(page.getByText('NZ 12506', { exact: true })).toBeVisible()
  expect(await download(page, '导出 SKU 明细')).toContain('001258060028')
})

test('两个窗口同时入库，库存变化时阻止旧窗口重复提交', async ({ page, context }) => {
  const second = await context.newPage()
  await second.goto('/admin/')
  await second.getByRole('button', { name: '进入云总店后台' }).click()
  await second.getByRole('menuitem', { name: 'ERP 商品台账' }).click()
  const row = (p: Page) => p.getByRole('row').filter({ hasText: 'SC-26103' })
  async function prepare(p: Page) {
    await row(p).getByRole('button', { name: '入库', exact: true }).click()
    const dialog = p.getByRole('dialog', { name: '云总库入库' })
    await dialog.getByLabel('本次新增数量').fill('3')
    await dialog.getByLabel('入库原因').fill('采购到货')
    return dialog.getByRole('button', { name: '确认入库' })
  }
  const first = await prepare(page)
  const stale = await prepare(second)
  await first.click()
  await expect(row(page).getByText('483', { exact: true })).toBeVisible()
  await stale.click()
  await expect(second.getByRole('alert')).toContainText('库存已变化')
  await second.reload()
  await expect(row(second).getByText('483', { exact: true })).toBeVisible()
})
