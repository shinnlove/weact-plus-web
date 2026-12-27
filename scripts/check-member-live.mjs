// 仅访问本机演示站点。默认串行验收两个买家入口，可单独传 home 或 wemall。
import { expect as base } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { launch, login } from './live-browser.mjs'

const expect = base.configure({ timeout: 25000 })
const sites = process.argv.slice(2)
if (!sites.every((site) => ['home', 'wemall'].includes(site))) throw Error('只支持 home 和 wemall')
const browser = await launch()
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const link = (scope, name) => scope.getByRole('link', { name, exact: true })
const failures = []
async function check(site) {
  const page = await login(browser, site, 'buyer')
  const home = site === 'home'
  const root = home ? '/Home' : '/WeMall'
  const url = new URL(page.url())
  url.hash = '/me'
  const key = randomUUID().slice(0, 8)
  const receiver = '联调' + key
  const post = new Set()
  page.on('pageerror', (e) => failures.push(e.message))
  page.on('response', (r) => {
    const uri = new URL(r.url()).pathname
    if (uri.startsWith('/api/') || r.status() >= 400) failures.push(r.status() + ' ' + uri)
    const request = r.request()
    if (request.method() !== 'POST') return
    if (!request.headers()['x-csrf-token']) failures.push('缺少 CSRF ' + uri)
    post.add(uri)
  })
  try {
    await page.goto(url.href)
    await link(page, '收货地址').click()
    const book = page.locator('.book')
    const row = book.locator('article').filter({ hasText: receiver })
    await expect(button(book, '新增地址')).toBeEnabled()
    const previous = book.locator('article').filter({ has: page.locator('.current') })
    const original = (await previous.count()) ? await previous.locator('h3').textContent() : ''
    await button(book, '新增地址').click()
    for (const [label, value] of [
      ['收货人', receiver],
      ['联系电话', '13900000012'],
      ['省份', '浙江省'],
      ['城市', '金华市'],
      ['区县', '婺城区'],
      ['详细地址', '独立演示一号'],
    ])
      await book.getByLabel(label, { exact: true }).fill(value)
    await button(book, '保存地址').click()
    await expect(row).toContainText('独立演示一号')
    await button(row, '编辑').click()
    await book.getByLabel('详细地址').fill('独立演示二号')
    await button(book, '保存地址').click()
    await expect(row).toContainText('独立演示二号')
    if (original) {
      await button(row, '设为默认').click()
      await expect(row.locator('.current')).toBeVisible()
    }
    await page.reload()
    await expect(row).toContainText('独立演示二号')
    if (original) {
      await expect(row.locator('.current')).toBeVisible()
      const restore = book
        .locator('article')
        .filter({ hasText: original.trim().split(/\s/)[0] })
        .filter({ hasNotText: receiver })
      await button(restore.first(), '设为默认').click()
      await expect(restore.first().locator('.current')).toBeVisible()
    }
    await button(row, '删除').click()
    await button(page, '确认删除').click()
    await expect(row).toHaveCount(0)
    await page.reload()
    await expect(button(book, '新增地址')).toBeEnabled()
    await expect(row).toHaveCount(0)
    for (const op of ['add', 'edit', 'delete'])
      expect(post.has(root + '/CustomerRequest/' + op + 'DeliveryInfo'), op).toBe(true)
    console.log(site, '地址新增、修改、设为默认、恢复、删除及刷新通过')
    await page.goto(url.href)
    await link(page, '会员中心').click()
    await expect(page.locator('main h1')).toHaveText(home ? '会员中心' : '个人中心')
    if (!home) {
      await expect(link(page.locator('main'), '收货地址')).toHaveAttribute('href', /deliveryManage/)
      console.log('WeMall 分店个人中心通过')
      return
    }
    await expect(link(page.locator('main'), '编辑资料')).toBeVisible()
    await page.goto(url.href)
    await link(page, '编辑个人资料').click()
    const profile = page.locator('form[data-member-profile]')
    const nick = profile.locator('input[name=nick_name]')
    const oldName = await nick.inputValue()
    const card = page.locator('form[data-member-binding] input[name=memberCard]')
    const oldCard = await card.inputValue()
    await card.fill('invalid card')
    await button(page, '绑定会员卡').click()
    await expect(page.locator('form[data-member-binding] [role=alert]')).toContainText('卡号限')
    expect(post.has('/Home/MemberHandle/bindMemberCard')).toBe(false)
    await card.fill(oldCard)
    for (const name of [receiver, oldName]) {
      await nick.fill(name)
      const saved = page.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === '/Home/MemberHandle/customerInfoModify' &&
          r.request().method() === 'POST',
      )
      await button(profile, '保存资料').click()
      expect([1, 2]).toContain((await (await saved).json()).status)
      await expect(button(profile, '保存资料')).toBeEnabled()
      await expect(nick).toHaveValue(name)
      await page.reload()
      await expect(nick).toHaveValue(name)
      await expect(card).toHaveValue(oldCard)
    }
    expect(post.has('/Home/MemberHandle/customerInfoModify')).toBe(true)
    console.log('Home 个人资料提交、回读和恢复通过')
    await page.goto(url.href)
    await link(page, '会员卡与积分明细').click()
    await expect(page.locator('.content')).toContainText('流水累计变动')
    const more = button(page, '查看更多积分明细')
    while (await more.isVisible()) {
      await more.click()
      await expect(page.locator('.content')).not.toContainText('正在读取积分明细')
    }
    await expect(page.locator('.content [role="alert"]')).toHaveCount(0)
    const summary = await page.evaluate(
      async () => (await (await fetch('/Home/MemberHandle/summary')).json()).customer.total_score,
    )
    await expect(page.locator('.member-card .balance strong')).toHaveText(String(summary ?? 0))
    console.log('Home 会员中心可用积分与流水明细通过')
  } finally {
    await page.context().close()
  }
}
try {
  for (const site of sites.length ? sites : ['home', 'wemall']) await check(site)
  expect(failures).toEqual([])
} finally {
  await browser.close()
}
