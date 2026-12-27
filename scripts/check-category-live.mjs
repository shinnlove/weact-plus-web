// 只操作本轮在本机 demo-shop 新建的服装分类。
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { launch, login } from './live-browser.mjs'

const browser = await launch()
const name = '联调分类' + Date.now().toString(36)
const child = name + '子类'
const bad = []
try {
  const page = await login(browser, 'admin', 'merchant')
  const button = (scope, name) => scope.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const row = page.getByRole('row').filter({ hasText: child })
  const parent = page.locator('.roots article').filter({ hasText: name })
  page.on('pageerror', (e) => bad.push(e.message))
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname,
      req = response.request()
    if (
      path.startsWith('/api/') ||
      response.fromServiceWorker() ||
      response.status() >= 400 ||
      (req.method() === 'POST' && !req.headers()['x-csrf-token'])
    )
      bad.push(path)
  })
  await page.locator('.entries a[href="#/categories"]').click()
  async function save(label) {
    await button(dialog, label).click()
    await expect(dialog).toBeHidden({ timeout: 12000 })
  }
  for (const [index, title] of [name, child].entries()) {
    await button(page, '新增分类').click()
    await dialog.getByPlaceholder('请输入分类名称').fill(title)
    await dialog.locator('.el-select__wrapper').click()
    await page.getByRole('option', { name: index ? name : '作为一级分类', exact: true }).click()
    await save('保存分类')
    await expect(parent).toBeVisible()
  }
  await page.getByPlaceholder('搜索分类名称或说明').fill(child)
  await button(row, '编辑').click()
  await dialog.locator('.el-switch').click()
  await save('保存分类')
  await page.reload()
  await page.getByPlaceholder('搜索分类名称或说明').fill(child)
  await expect(row).toContainText('已暂停')
  await button(row, '删除').click()
  await save('确认删除')
  await expect(parent).toContainText('0 个子类')
  await button(parent, '删除上级').click()
  await save('确认删除')
  await expect(parent).toHaveCount(0)
  assert.deepEqual(bad, [])
  console.log('商品分类两级新增、编辑暂停、刷新、逐级删除和回读通过')
} finally {
  await browser.close()
}
