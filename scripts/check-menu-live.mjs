// 只在本机隔离演示库运行。门店接口没有删除操作，只写本轮独立分类和菜品，结束后停用、下架。
import { randomUUID } from 'node:crypto'
import { expect as baseExpect } from '@playwright/test'
import { launch, login } from './live-browser.mjs'

const expect = baseExpect.configure({ timeout: 15000 })
const browser = await launch()
const run = randomUUID().slice(0, 10)
const group = '联调分类' + run
const dish = '联调菜品' + run
const branch = '/Subbranch/CateMenu/'
const customer = '/CateIndustry/MenuView/menu'
const errors = []
const button = (view, name) => view.getByRole('button', { name, exact: true })
const waitFor = (page, path) => page.waitForResponse((r) => new URL(r.url()).pathname === path)
async function json(response) {
  expect(response.status(), new URL(response.url()).pathname).toBe(200)
  return response.json()
}

let page, guest, categoryId, dishId, original
function monitor(view) {
  view.on('pageerror', (e) => errors.push(e.message))
  view.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + new URL(r.url()).pathname)
  })
  view.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/api/')) errors.push('误调演示接口')
    if (r.method() === 'POST' && !r.headers()['x-csrf-token']) errors.push('缺少防伪令牌')
  })
}

async function write(operation, control) {
  const [saved, loaded] = await Promise.all([
    waitFor(page, branch + operation),
    waitFor(page, branch + 'read'),
    control.click(),
  ])
  expect(saved.request().method()).toBe('POST')
  expect(saved.request().headers()['content-type']).toContain('application/x-www-form-urlencoded')
  const form = new URLSearchParams(saved.request().postData())
  expect(form.has('e_id') || form.has('subbranch_id')).toBe(false)
  expect(await json(saved)).toMatchObject({ errCode: 0 })
  const data = await json(loaded)
  expect(data.rootNavId).toBe(original.rootNavId)
  await expect(page.locator('.catering')).toHaveAttribute('aria-busy', 'false')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  return data
}

async function visibleToCustomer(available) {
  const [response] = await Promise.all([
    waitFor(guest, customer),
    guest.url() === 'about:blank'
      ? guest.goto('https://cateindustry.weact.test:8443/dining/?e_id=demo-shop&sid=demo-branch')
      : button(guest, '刷新菜单').click(),
  ])
  const menu = await json(response)
  const rows = menu.dishes.filter((item) => item.dishid === dishId)
  expect(rows).toHaveLength(available ? 1 : 0)
  if (available) {
    expect(rows[0]).toMatchObject({
      categoryId,
      dName: dish,
      dUnitName: '份',
      dPrice: 32.5,
      dSpecialPrice: 28,
    })
    await button(guest, group).click()
    await expect(button(guest, dish)).toContainText('32.5')
  } else {
    await expect(button(guest, dish)).toHaveCount(0)
  }
}

async function retire() {
  // 中途断言失败时也只处理当前随机名称且不属于初始快照的记录。
  if (!original?.rootNavId) return
  await page.evaluate(
    async ({ branch, group, dish, original }) => {
      const current = await (await fetch(branch + 'read')).json()
      if (current.rootNavId !== original.rootNavId) throw Error('菜单归属已变化，终止清理')
      const category = current.categories.find(
        (c) => c.name === group && !original.categories.some((x) => x.categoryId === c.categoryId),
      )
      if (!category) return
      const row = current.dishes.find(
        (d) =>
          d.categoryId === category.categoryId &&
          d.name === dish &&
          !original.dishes.some((x) => x.dishId === d.dishId),
      )
      const post = async (action, form) => {
        const { csrfToken } = await (await fetch('/auth/status')).json()
        const response = await fetch(branch + action, {
          method: 'POST',
          headers: { 'X-CSRF-Token': csrfToken },
          body: new URLSearchParams(form),
        })
        if (!response.ok || (await response.json()).errCode !== 0) throw Error('未能关闭本轮测试数据')
      }
      if (row?.onShelf) await post('shelf', { dishId: row.dishId, onShelf: 'false' })
      if (category.enabled) await post('category', { ...category, enabled: 'false' })
    },
    { branch, group, dish, original },
  )
}

try {
  page = await login(browser, 'subbranch', 'branch')
  guest = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } })
  monitor(page)
  monitor(guest)
  const [initial] = await Promise.all([
    waitFor(page, branch + 'read'),
    page.locator('.entries').getByText('门店菜单', { exact: true }).click(),
  ])
  original = await json(initial)
  expect(original.rootNavId).toBeTruthy()
  expect(original.categories.some((c) => c.name === group)).toBe(false)
  expect(original.dishes.some((d) => d.name === dish)).toBe(false)
  const dialog = page.getByRole('dialog')
  const fill = (label, value) => dialog.getByLabel(label, { exact: true }).fill(value)
  await button(page, '新增分类').click()
  await fill('分类名称', group)
  await fill('排序', '88')
  let data = await write('category', button(dialog, '保存分类'))
  const category = data.categories.find((c) => c.name === group)
  expect(category).toMatchObject({ sort: 88, enabled: true })
  categoryId = category.categoryId
  expect(categoryId).toBeTruthy()
  await page.locator('.categories .category .choice').filter({ hasText: group }).click()
  await button(page, '新增菜品').click()
  await fill('菜品名称', dish)
  await fill('单位', '份')
  await fill('售价（元）', '30')
  await fill('会员价（元）', '28')
  data = await write('dish', button(dialog, '保存菜品'))
  const added = data.dishes.find((d) => d.name === dish)
  expect(added).toMatchObject({ categoryId, price: 30, memberPrice: 28, onShelf: false, soldOut: false })
  dishId = added.dishId
  expect(dishId).toBeTruthy()
  const row = page.getByRole('row').filter({ hasText: dish })
  await button(row, '编辑').click()
  await fill('售价（元）', '32.50')
  data = await write('dish', button(dialog, '保存菜品'))
  expect(data.dishes.find((d) => d.dishId === dishId)).toMatchObject({
    price: 32.5,
    onShelf: false,
    soldOut: false,
  })
  await visibleToCustomer(false)
  console.log('本店分类新增、菜品录入与改价、默认下架通过')
  for (const [label, operation, onShelf, soldOut] of [
    ['上架', 'shelf', true, false],
    ['沽清', 'supply', true, true],
    ['下架', 'shelf', false, true],
    ['恢复供应', 'supply', false, false],
    ['上架', 'shelf', true, false],
    ['下架', 'shelf', false, false],
  ]) {
    data = await write(operation, button(row, label))
    expect(data.dishes.find((d) => d.dishId === dishId)).toMatchObject({ onShelf, soldOut, price: 32.5 })
    await expect(row).toContainText(onShelf ? '已上架' : '已下架')
    await expect(row).toContainText(soldOut ? '已沽清' : '供应中')
    await visibleToCustomer(onShelf && !soldOut)
  }
  await button(page, '编辑分类 ' + group).click()
  await fill('排序', '89')
  const enabled = dialog.getByRole('switch', { name: '启用分类' })
  await dialog.locator('.el-switch').filter({ has: page.getByRole('switch', { name: '启用分类' }) }).locator('.el-switch__core').click()
  await expect(enabled).not.toBeChecked()
  data = await write('category', button(dialog, '保存分类'))
  expect(data.categories.find((c) => c.categoryId === categoryId)).toMatchObject({
    name: group,
    enabled: false,
    sort: 89,
  })
  for (const c of original.categories)
    expect(data.categories.find((x) => x.categoryId === c.categoryId)).toEqual(c)
  for (const d of original.dishes) expect(data.dishes.find((x) => x.dishId === d.dishId)).toEqual(d)
  expect(errors).toEqual([])
  console.log('上下架、沽清、恢复供应、顾客读回及原菜单状态保持通过')
} catch (e) {
  if (page)
    console.error(
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(-480),
    )
  await retire()
  throw e
} finally {
  await browser.close()
}
