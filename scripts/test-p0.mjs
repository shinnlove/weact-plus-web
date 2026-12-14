// 按随包演练的次序从 file:// 进入真实页面。每项使用全新上下文，不注入账号或业务状态。
import { chromium, expect } from '@playwright/test'
import { walkthroughs } from './features.mjs'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const url = new URL('../dist-demo/WeAct.html', import.meta.url)
const button = (root, name) => root.getByRole('button', { name, exact: true })
const click = async (root, ...names) => {
  for (const name of names) await button(root, name).click()
}
const row = (root, hasText) => root.getByRole('row').filter({ hasText })
const loginAdmin = (root) => click(root, '进入云总店后台')
const loginStore = (root) => click(root, '进入分店后台')
const check = {
  async coupon({ mall, branch, next }) {
    const card = mall.getByRole('article').filter({ hasText: '到店立减' })
    await click(card, '立即领取')
    await expect(card).toHaveCount(0)
    await click(mall, '我的优惠券')
    await click(card, '出示券码')
    const code = await mall.getByLabel('核销券码').innerText()
    const pin = await mall.getByLabel('核销密码').innerText()
    await next()
    await loginStore(branch)
    const use = async (note) => {
      await branch.getByLabel('券号', { exact: true }).fill(code)
      await branch.getByLabel('核销密码').fill(pin)
      await branch.getByText('正价', { exact: true }).click()
      await branch.getByLabel('购买简述').fill(note)
      await click(branch, '核销优惠券', '确认核销')
    }
    await use('试穿后购买')
    const line = row(branch, '试穿后购买')
    await expect(line).toContainText('jinhua.chen')
    await expect(line).not.toContainText(code)
    await expect(line).not.toContainText(pin)
    await expect(
      line.getByRole('cell').filter({ hasText: /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/ }),
    ).toHaveCount(2)
    const search = branch.getByLabel('搜索核销记录')
    await search.fill('到店')
    await search.press('Enter')
    await expect(line).toHaveCount(1)
    await click(branch, '继续核销')
    await use('重复登记')
    await expect(branch.getByText('优惠券当前不可线下使用')).toBeVisible()
    await expect(row(branch, '重复登记')).toHaveCount(0)
    await next()
    await click(mall, '已使用')
    await expect(card).toContainText('已到店核销')
  },
  async meal({ guest, branch, next }) {
    await click(guest, '确认使用 A+2 桌')
    for (let i = 1; i <= 3; i++) {
      if (i > 1) await click(guest, '继续加餐')
      await click(guest, '增加拿铁咖啡', '我的餐车', '提交订单', '确认点单')
      await expect(guest.locator('.ticket-label')).toContainText('第 ' + i + ' 轮')
    }
    await next()
    await expect(branch.locator('#username')).toHaveValue('cafe.chen')
    await loginStore(branch)
    const status = branch.getByLabel('接单状态')
    const tickets = branch.locator('.meal-ticket')
    const pager = branch.locator('.meal-desk .paging')
    await branch.getByLabel('每页餐单数').selectOption('2')
    await expect(pager).toContainText('1 / 2')
    await expect(tickets.filter({ hasText: '第 1 轮' })).toHaveCount(0)
    for (const ticket of await tickets.all()) await ticket.getByRole('checkbox').check()
    await click(branch, '批量接单', '确认接单')
    await expect(tickets.filter({ hasText: '已接单' })).toHaveCount(2)
    await status.selectOption('0')
    await expect(pager).toContainText('共 1 张')
    await expect(pager).toContainText('1 / 1')
    await expect(tickets).toHaveCount(1)
    await expect(tickets).toContainText('第 1 轮')
    await expect(tickets.locator('.meal-facts')).toContainText('顾客昵称 小岚')
    await expect(tickets.locator('.meal-facts')).toContainText('实收 ¥0.00')
    await status.selectOption('1')
    await expect(tickets).toHaveCount(2)
  },
  async order({ branch, admin, next }) {
    const pick = async (root, n, name) => {
      await root.locator('.order-facets .el-select').nth(n).click()
      await root.getByRole('option', { name, exact: true }).click()
    }
    await loginStore(branch)
    const buyer = branch.getByLabel('下单人电话', { exact: true })
    const receiver = branch.getByLabel('收货人电话', { exact: true })
    await buyer.fill('13800000001')
    await receiver.fill('13900000001')
    await pick(branch, 0, '未接单')
    await expect(branch.locator('.el-table__body .el-table__row')).toHaveCount(1)
    await expect(row(branch, 'SC202612130001')).toContainText('未接单')
    await buyer.fill('13900000001')
    await receiver.fill('13800000001')
    await expect(branch.getByText('没有符合条件的订单')).toBeVisible()
    await click(branch, '重置')
    await expect(buyer).toHaveValue('')
    await expect(receiver).toHaveValue('')
    await next()
    await loginAdmin(admin)
    const rows = admin.locator('.el-table__body .el-table__row')
    await pick(admin, 1, '待评价')
    await expect(rows.first()).toContainText('待评价')
    await expect(rows.filter({ hasText: '已评价' })).toHaveCount(0)
    await pick(admin, 1, '已评价')
    await expect(rows.filter({ hasText: '已评价' })).toHaveCount(2)
    await expect(rows.filter({ hasText: '待评价' })).toHaveCount(0)
  },
  async auth({ admin }) {
    await loginAdmin(admin)
    await click(admin, '开放平台授权', '开始模拟授权', '模拟管理员扫码')
    const dialog = admin.getByRole('dialog', { name: '模拟微信授权页' })
    const permission = (name) => dialog.getByRole('checkbox', { name, exact: true })
    await permission('消息管理').check()
    await permission('自定义菜单').check()
    await click(dialog, '确认模拟授权')
    await expect(admin.getByText('已授权 2 / 4 项')).toBeVisible()
    const tag = admin.locator('.open-auth li').filter({ hasText: '消息管理' }).locator('.el-tag')
    for (const action of ['取消', '确认模拟授权']) {
      await click(admin, '重新模拟授权', '模拟管理员扫码')
      await permission('消息管理').uncheck()
      await permission('素材管理').check()
      await expect(dialog).toContainText('新增 1 项，移除 1 项')
      await click(dialog, action)
      await expect(dialog).toBeHidden()
      await click(admin, '重新读取')
      await expect(tag).toHaveText(action === '取消' ? '已授权' : '未授权')
    }
    await expect(admin.getByText('未绑定', { exact: true })).toBeVisible()
  },
  async score({ admin, mall, next }) {
    await loginAdmin(admin)
    const item = row(admin, 'SC-26126')
    const stock = async (value) => {
      await item.locator('.el-table__expand-icon').click()
      await expect(
        admin.locator('.el-table__expanded-cell span').filter({ hasText: '米白 / M' }).locator('b'),
      ).toHaveText(String(value))
    }
    await stock(32)
    await item.getByText('编辑规则').click()
    const modal = admin.getByRole('dialog', { name: '积分换购规则' })
    await modal.getByLabel('初见换购积分').fill('120')
    await modal.getByText('保存规则').click()
    await expect(item).toContainText('120 分')
    await next()
    const offer = mall.getByRole('article').filter({ hasText: '圆领羊毛打底衫' })
    await offer.getByRole('link', { name: '去兑换' }).click()
    await click(mall, 'M', '增加兑换数量', '到店自提')
    await expect(mall.getByRole('main')).toContainText('兑换后预计剩余 60 分')
    await click(mall, '提交兑换', '确认兑换')
    await expect(mall.getByRole('main')).toContainText('240')
    await next()
    await stock(30)
    await next()
    await mall.locator('a.card').filter({ hasText: '圆领羊毛打底衫' }).click()
    await click(mall, '取消兑换')
    await mall.getByLabel('取消原因', { exact: true }).fill('重新选码')
    await click(mall, '确认取消')
    await expect(mall.getByRole('main')).toContainText('已退回 240 积分')
    await mall.getByRole('link', { name: '积分明细' }).click()
    await expect(mall.getByRole('article').filter({ hasText: '取消返分' })).toContainText('余额 300')
    await next()
    await stock(32)
  },
}
try {
  expect(walkthroughs.map(([key]) => key).sort()).toEqual(Object.keys(check).sort())
  for (const [id, title] of walkthroughs) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(id)) continue
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, offline: true })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.method() + ' ' + new URL(r.url()).origin)
    })
    page.setDefaultTimeout(10000)
    try {
      await page.goto(url.href)
      await expect(page.locator('[data-scenario]')).toHaveCount(5)
      expect(await page.locator('#directory').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
      await page.locator('[data-scenario="' + id + '"]').click()
      await expect(page.locator('#flow b')).toContainText(title)
      await page.setViewportSize({ width: 1450, height: 960 })
      await check[id]({
        branch: page.frameLocator('#subbranch'),
        admin: page.frameLocator('#admin'),
        mall: page.frameLocator('#wemall'),
        guest: page.frameLocator('#cateindustry'),
        next: () => click(page, '下一步'),
      })
      await click(page, '完成演练')
      await expect(page.locator('#directory')).toBeVisible()
      expect(errors).toEqual([])
      console.log('已通过离线演练 · ' + title)
    } catch (e) {
      console.error('未通过 · ' + title, errors)
      throw e
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
