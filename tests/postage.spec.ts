import { test, expect, type Page } from '@playwright/test'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
test('总店修改首费后，原金额不能提交。重新报价不重复加购，后续编辑不改成交快照', async ({
  page,
  context,
}) => {
  const admin = await context.newPage()
  await admin.goto('/admin/')
  await button(admin, '进入云总店后台').click()
  await expect(admin).toHaveURL(/#\/dashboard$/)
  await admin.goto('/admin/#/postage')
  const edit = async (fee: string) => {
    await button(admin, '编辑').click()
    const dialog = admin.getByRole('dialog', { name: '编辑邮费模板' })
    const input = dialog.locator('.regions').first().getByRole('spinbutton').first()
    await input.fill(fee)
    await input.blur()
    await button(admin, '保存模板').click()
    await expect(dialog).toBeHidden()
  }
  const events: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/CartRequest/addCart')) events.push(r.url())
  })
  await page.goto('/wemall/#/product/SC-26086')
  for (const name of ['立即购买', 'M', '确定', '填入演示地址']) await button(page, name).click()
  await expect(page.locator('footer .price')).toHaveText('¥507')
  await edit('11')
  await button(page, '提交订单').click()
  await expect(page.getByRole('alert')).toContainText('运费')
  await button(page, '重新报价').click()
  await expect(page.locator('footer .price')).toHaveText('¥510')
  await button(page, '提交订单').click()
  await expect(page).toHaveURL(/#\/orders\/WM/)
  expect(events).toHaveLength(1)
  await edit('13')
  await page.reload()
  await expect(page.getByText('¥510', { exact: true }).first()).toBeVisible()
})
