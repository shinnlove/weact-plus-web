import { expect, test } from '@playwright/test'

test('线上商城单独入库，提交前展示增量，切回云库数量不变', async ({ page }) => {
  await page.goto('/admin/')
  await page.getByRole('button', { name: '进入云总店后台' }).click()
  await page.getByRole('menuitem', { name: 'ERP 商品台账' }).click()
  const scope = page.getByRole('combobox', { name: '库存范围' })
  const row = page.getByRole('row').filter({ hasText: 'SC-26103' })
  await expect(row.getByText('480', { exact: true })).toBeVisible()
  await scope.press('Enter')
  await page.getByRole('option', { name: '线上商城' }).click()
  await expect(row.getByText('120', { exact: true })).toBeVisible()
  const open = () => row.getByRole('button', { name: '入库', exact: true }).click()
  await open()
  const dialog = page.getByRole('dialog', { name: '线上商城入库' })
  await dialog.locator('#receipt-sku').press('Enter')
  await page.getByRole('option', { name: /SC-26103-OT-M/ }).click()
  const save = dialog.getByRole('button', { name: '确认入库' })
  await dialog.getByLabel('本次新增数量').fill('12')
  await expect(dialog.getByText(/入库后/)).toContainText('36')
  await expect(save).toBeDisabled()
  await dialog.getByLabel('入库原因').fill('冬季补货')
  await save.click()
  await expect(dialog).toBeHidden()
  await expect(row.getByText('132', { exact: true })).toBeVisible()
  await scope.press('Enter')
  await page.getByRole('option', { name: '云总库' }).click()
  await expect(row.getByText('480', { exact: true })).toBeVisible()
})

test('总店和金华店同时查看同一单，分店接单后总部旧版本不能覆盖，发货后两端工作台同步', async ({
  page,
  context,
}) => {
  const store = await context.newPage()
  const pending = (p: typeof page) => p.getByRole('link', { name: /待发货订单/ }).locator('strong')
  const row = (p: typeof page) => p.getByRole('row').filter({ hasText: 'SC202612130001' })
  async function login(p: typeof page, app: string) {
    await p.goto('/' + app + '/')
    await p.getByRole('button', { name: /进入.*后台/ }).click()
    await expect(pending(p)).toBeVisible()
    const count = Number(await pending(p).innerText())
    await p.getByRole('link', { name: /待发货订单/ }).click()
    await expect(row(p)).toBeVisible()
    return count
  }
  const total = await login(page, 'admin')
  const local = await login(store, 'subbranch')
  const accept = async (p: typeof page) => {
    await row(p).getByRole('button', { name: '接单', exact: true }).click()
    await p.getByRole('dialog', { name: '接单' }).getByRole('button', { name: '确认接单' }).click()
  }
  await accept(store)
  await expect(row(store)).toContainText('已接单')
  await accept(page)
  await expect(page.getByText(/订单信息已更新/).first()).toBeVisible()
  await row(store).getByRole('button', { name: '发货', exact: true }).click()
  const ship = store.getByRole('dialog', { name: '发货' })
  await ship.getByPlaceholder('请输入快递公司').fill('顺丰速运')
  await ship.getByPlaceholder('请输入快递单号').fill('SF88888888')
  await ship.getByRole('button', { name: '确认发货' }).click()
  await expect(row(store)).toHaveCount(0)
  await page.goto('/admin/#/dashboard')
  await store.goto('/subbranch/#/dashboard')
  await expect(pending(page)).toHaveText(String(total - 1))
  await expect(pending(store)).toHaveText(String(local - 1))
})
