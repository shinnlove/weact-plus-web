// 仅用于本机独立演示库。所有表单从实际站点读取 SSO 和 CSRF，不向外部渠道提交资料。
import { expect as baseExpect } from '@playwright/test'
import { launch, login, demoPassword } from './live-browser.mjs'
import { randomUUID } from 'node:crypto'

const expect = baseExpect.configure({ timeout: 15000 })
const browser = await launch()
const key = randomUUID().replaceAll('-', '').slice(0, 10)
const name = '联调会员' + key
const username = 'member-' + key
const guide = '导购' + key
const shop = '门店' + key
const failures = []
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const open = (page, path) =>
  page.evaluate((p) => {
    location.hash = p
  }, path)
async function confirm(page, name) {
  const box = page.locator('.el-message-box')
  await button(box, name).click()
  await expect(box).toBeHidden()
}
async function post(page, path, data) {
  const response = await page.evaluate(
    async ([path, data]) => {
      const session = await (await fetch('/auth/status')).json()
      const r = await fetch(path, {
        method: 'POST',
        headers: { 'X-CSRF-Token': session.csrfToken, 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      return { ok: r.ok, data: await r.json() }
    },
    [path, data],
  )
  expect(response.ok, path).toBe(true)
  return response.data
}
async function readCard(page, row, label) {
  await button(row, label).click()
  const preview = page.locator('.qr-card')
  await expect(preview.locator('img')).toHaveAttribute('src', /^data:image\/png/)
  const href = await preview.getByText('打开商城入口').getAttribute('href')
  expect(new URL(href).origin).toBe('https://wemall.weact.test:8443')
  await page.keyboard.press('Escape')
  await expect(preview).toBeHidden()
  return href
}
try {
  const page = await login(browser, 'admin', 'merchant')
  page.on('pageerror', (e) => failures.push(e.message))
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/api/')) failures.push('调用演示接口')
    if (r.method() === 'POST' && !r.headers()['x-csrf-token']) failures.push('缺少防伪令牌')
  })
  page.on('response', (r) => {
    if (r.status() >= 400) failures.push(r.status() + ' ' + new URL(r.url()).pathname)
  })
  const modal = page.locator('.el-dialog:visible')
  const row = (label) => page.getByRole('row').filter({ hasText: label })
  await open(page, '/members')
  await expect(row('演示顾客')).toBeVisible()
  const activeRequest = page.waitForResponse(
    (r) => new URL(r.url()).pathname === '/Admin/CustomerRequest/activeRead',
  )
  await button(page, '今日活跃会员').click()
  const activity = await activeRequest
  expect(activity.ok()).toBe(true)
  expect(Array.isArray(await activity.json())).toBe(true)
  const active = page.getByRole('dialog', { name: '今日活跃会员' })
  await expect(active).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(active).toBeHidden()
  await button(row('演示顾客'), '消费记录').click()
  await expect(modal).toContainText('消费记录')
  await page.keyboard.press('Escape')
  await button(page, '新增会员').click()
  const memberDrawer = page.getByRole('dialog', { name: '新增会员' })
  await memberDrawer.getByLabel('会员姓名').fill(name)
  await memberDrawer.getByLabel('登录账号').fill(username)
  await memberDrawer.getByLabel('初始口令').fill(demoPassword())
  await memberDrawer.getByLabel('会员卡号').fill(key)
  await button(memberDrawer, '保存会员').click()
  await expect(row(name)).toContainText(username)
  const member = await login(browser, 'wemall', username)
  await member.context().close()
  for (const [action, expected] of [
    ['暂停登录', '已暂停'],
    ['恢复登录', '正常'],
  ]) {
    await button(row(name), action).click()
    await confirm(page, action)
    await expect(row(name)).toContainText(expected)
    await page.reload()
    await expect(row(name)).toContainText(expected)
  }
  await button(row(name), '删除').click()
  await confirm(page, '删除')
  await expect(row(name)).toHaveCount(0)
  console.log('登记会员、登录、停用、恢复、删除和历史查询通过')

  // 新建资料不影响演示账号原有门店。用真实后台表单保存地图选点，再刷新验证持久化。
  const created = await post(page, '/Admin/SubbranchRequest/addSubbranchConfirm', {
    sn: shop,
    sc: key,
    prov: '浙江省',
    city: '金华市',
    area: '婺城区',
    addr: '演示街二号',
    sd: '独立验收门店',
    lngx: '119.640000',
    laty: '29.080000',
  })
  expect(created.status).toBe(1)
  await open(page, '/branches')
  await button(row(shop), '编辑').click()
  const map = modal.getByLabel('选择门店位置')
  await map.click({ position: { x: 175, y: 45 } })
  const lng = await modal.getByLabel('经度').inputValue()
  expect(lng).not.toBe('119.640000')
  await button(modal, '保存分店').click()
  await expect(modal).toBeHidden()
  await page.reload()
  await button(row(shop), '编辑').click()
  await expect(modal.getByLabel('经度')).toHaveValue(lng)
  await button(modal, '取消').click()
  const link = await readCard(page, row(shop), '门店二维码')
  expect(new URL(link).searchParams.get('sid')).toEqual(created.sid)
  const shopper = await login(browser, 'wemall', 'buyer')
  await shopper.goto(link)
  await expect(shopper.getByRole('heading', { name: shop, exact: true })).toBeVisible()
  console.log('门店新增、地图选点、保存回读与扫码归属通过')

  await open(page, '/guides')
  await button(page, '新增导购').click()
  await modal.getByLabel('导购姓名').fill(guide)
  await modal.locator('.el-select').first().click()
  await page.getByRole('option', { name: shop, exact: true }).click()
  await modal.getByLabel('登录账号').fill('staff-' + key)
  await modal.getByLabel('初始口令').fill(demoPassword())
  await button(modal, '保存导购').click()
  const card = await readCard(page, row(guide), '导购名片')
  expect(await readCard(page, row(guide), '导购名片')).toEqual(card)
  expect(new URL(card).searchParams.get('sid')).toBe(created.sid)
  expect(new URL(card).searchParams.get('gid')).toBeTruthy()
  await shopper.goto(card)
  await expect(shopper.getByRole('heading', { name: '导购名片 · ' + guide })).toBeVisible()
  await button(shopper, '查看并确认导购').click()
  await button(shopper, guide).click()
  await expect(shopper.getByText('已是你的本店导购')).toBeVisible()
  await shopper.reload()
  await expect(shopper.getByText('已是你的本店导购')).toBeVisible()
  const original = new URL(card)
  original.searchParams.set('sid', 'demo-branch')
  await shopper.goto(original.href)
  await expect(shopper.getByText('该名片已失效或不属于本店', { exact: false })).toBeVisible()
  await expect(shopper.locator('article').getByText('样例导购', { exact: true })).toBeVisible()
  await shopper.context().close()
  expect(failures).toEqual([])
  console.log('导购建档、名片重复生成、顾客确认、跨店拒绝及既有门店导购保留通过')
} finally {
  await browser.close()
}
