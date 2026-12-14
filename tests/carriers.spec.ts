import { test, expect, type Locator, type Page } from '@playwright/test'

const button = (view: Page | Locator, name: string) => view.getByRole('button', { name, exact: true })
const row = (view: Page, text: string) => view.getByRole('row').filter({ hasText: text })
const dialog = (view: Page, name: string) => view.getByRole('dialog', { name, exact: true })
async function login(page: Page, scope: 'admin' | 'subbranch' = 'admin') {
  await page.goto('/' + scope + '/')
  await button(page, scope === 'admin' ? '进入云总店后台' : '进入分店后台').click()
  await expect(page).toHaveURL(/#\/dashboard$/)
  if (scope === 'admin') {
    await page.getByRole('menuitem', { name: '常用快递公司', exact: true }).click()
    await expect(row(page, '顺丰速运')).toBeVisible()
  }
}
async function choose(page: Page, form: Locator, name: string) {
  await button(form, '常用快递').click()
  await page.getByRole('menuitem', { name, exact: true }).click()
  await expect(form.getByPlaceholder('请输入快递公司')).toHaveValue(name)
}
async function rename(page: Page, before: string, after: string) {
  await button(row(page, before), '编辑').click()
  const edit = dialog(page, '编辑快递公司')
  await edit.getByPlaceholder('例如 顺丰速运').fill(after)
  await button(edit, '保存').click()
  await expect(row(page, after)).toBeVisible()
}

test('总店维护常用列表并预览，校验重名、顺序和旧窗口冲突', async ({ page, context }) => {
  await login(page)
  const stale = await context.newPage()
  await login(stale)
  await button(page, '添加快递公司').click()
  const add = dialog(page, '添加快递公司')
  const name = add.getByPlaceholder('例如 顺丰速运')
  await name.fill(' 顺丰速运 ')
  await button(add, '保存').click()
  await expect(add.getByText('该快递公司已在列表中')).toBeVisible()
  await button(add, '京东物流').click()
  await button(add, '保存').click()
  await expect(row(page, '京东物流')).toContainText('7')
  await button(row(page, '京东物流'), '上移').click()
  await expect(row(page, '京东物流')).toContainText('6')
  await choose(page, page.locator('.sample'), '京东物流')
  await button(stale, '添加快递公司').click()
  const other = dialog(stale, '添加快递公司')
  await other.getByPlaceholder('例如 顺丰速运').fill('未保存公司')
  await button(other, '保存').click()
  await expect(stale.getByText('常用快递公司已更新，请刷新后重试')).toBeVisible()
  await button(stale, '重新加载').click()
  await expect(row(stale, '京东物流')).toContainText('6')
  await expect(row(stale, '未保存公司')).toHaveCount(0)
  await button(row(page, '京东物流'), '移除').click()
  await button(dialog(page, '移除快递公司'), '确认移除').click()
  await expect(row(page, '京东物流')).toHaveCount(0)
  await page.reload()
  await expect(row(page, '顺丰速运')).toBeVisible()
  await expect(row(page, '京东物流')).toHaveCount(0)
})

test('分店不能维护列表，普通单发货和修改物流可选新名称，旧快照不被覆盖', async ({ page, context }) => {
  await login(page)
  await rename(page, '顺丰速运', '同城专递')
  const branch = await context.newPage()
  await login(branch, 'subbranch')
  await expect(branch.getByRole('menuitem', { name: '常用快递公司' })).toHaveCount(0)
  await branch.goto('/subbranch/#/carriers')
  await expect(branch).toHaveURL(/#\/dashboard$/)
  await branch.goto('/subbranch/#/orders')
  const current = row(branch, 'SC202612130001')
  await button(current, '接单').click()
  await button(dialog(branch, '接单'), '确认接单').click()
  await button(current, '发货').click()
  const ship = dialog(branch, '发货')
  await choose(branch, ship, '同城专递')
  await ship.getByPlaceholder('请输入快递单号').fill('TC000123')
  await button(ship, '确认发货').click()
  await expect(current).toContainText('已发货')
  await rename(page, '同城专递', '城际配送')
  await button(current, '修改物流').click()
  const logistics = dialog(branch, '修改物流')
  await expect(logistics.getByPlaceholder('请输入快递公司')).toHaveValue('同城专递')
  await choose(branch, logistics, '城际配送')
  await button(logistics, '保存').click()
  await expect(logistics).toBeHidden()
  await page.goto('/admin/#/orders')
  await button(row(page, 'SC202612130001'), '详情').click()
  const detail = dialog(page, '订单详情')
  await expect(detail).toContainText('城际配送')
  await expect(detail).toContainText('同城专递')
})

test('总部兑换发货只提交兑换单号与运单号，常用快递改名不影响运单', async ({ page, context }) => {
  await login(page)
  await rename(page, '顺丰速运', '专线配送')
  const mall = await context.newPage()
  await mall.goto('/wemall/#/redeem/SC-26126')
  for (const action of ['M', '填入演示地址', '提交兑换', '确认兑换']) await button(mall, action).click()
  await expect(mall.getByRole('heading', { name: '待发货' })).toBeVisible()
  const id = mall.url().split('?id=')[1]
  await page.goto('/admin/#/redemptions')
  await button(row(page, id), '发货').click()
  const ship = dialog(page, '发货')
  // ScoreProductManage.deliverConfirm 没有快递公司字段。正常商品单另有选公司及快照回归。
  await expect(ship).toBeVisible()
  await expect(button(ship, '常用快递')).toHaveCount(0)
  await expect(ship.getByPlaceholder('请输入快递公司')).toHaveCount(0)
  await ship.getByPlaceholder('请输入快递单号').fill('ZX1234567')
  const delivery = page.waitForRequest(
    (r) =>
      r.method() === 'POST' && new URL(r.url()).pathname === '/Admin/ScoreProductManage/deliverConfirm',
  )
  await button(ship, '确认发货').click()
  const request = await delivery
  expect(request.headers()['content-type']).toContain('application/x-www-form-urlencoded')
  expect(Object.fromEntries(new URLSearchParams(request.postData()!))).toEqual({
    oid: id,
    tracking_number: 'ZX1234567',
  })
  await expect(row(page, id)).toContainText('已发货')
  await page.goto('/admin/#/carriers')
  await rename(page, '专线配送', '同城专线')
  await button(mall, '刷新兑换单').click()
  await expect(mall.getByText(/运单号.*ZX1234567/)).toBeVisible()
  await expect(mall.getByRole('main')).not.toContainText(/专线配送|同城专线/)
})
