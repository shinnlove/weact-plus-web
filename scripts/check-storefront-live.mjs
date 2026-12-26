// 仅在新建演示库上运行。先从后端工程导入 scripts/fixtures/check-storefront-live.sql，按需启用历史已发货样本。
import { expect as baseExpect } from '@playwright/test'
import { launch, demoPassword } from './live-browser.mjs'
const expect = baseExpect.configure({ timeout: 30000 })

const browser = await launch()
const button = (page, name) => page.getByRole('button', { name, exact: true })
const link = (page, name) => page.getByRole('link', { name, exact: true })
const password = demoPassword()

async function shop(mall) {
  const branch = mall === 'WeMall'
  const site = 'https://' + mall.toLowerCase() + '.weact.test:8443'
  const entry = site + '/shop/?eid=demo-shop' + (branch ? '&sid=demo-branch' : '')
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 390, height: 844 },
  })
  const page = await context.newPage()
  const errors = []
  const calls = []
  page.setDefaultTimeout(45000)
  page.on('requestfailed', (request) => {
    if (process.env.WEACT_DEBUG)
      console.log(request.method(), new URL(request.url()).pathname, request.failure()?.errorText)
  })
  page.on('pageerror', (error) => errors.push(String(error)))
  page.on('response', async (response) => {
    const req = response.request(),
      path = new URL(req.url()).pathname
    if (process.env.WEACT_DEBUG) console.log(req.method(), path, response.status())
    if (path.startsWith('/api/wemall') || path.includes('mock-pay'))
      errors.push('误调旧演示接口 ' + path)
    if (!['fetch', 'xhr'].includes(req.resourceType())) return
    calls.push(path)
    if (path.startsWith('/' + mall + '/')) {
      if (!response.ok()) errors.push(path + ' HTTP ' + response.status())
      if (req.method() === 'POST' && !req.headers()['x-csrf-token']) errors.push('写入缺少 CSRF ' + path)
      const data = await response.json().catch(() => null)
      if (!data || data.errCode) errors.push(path + ' ' + (data?.errMsg || '响应不是预期 JSON'))
    }
  })
  try {
    const entryResponse = await page.goto(entry)
    expect(entryResponse?.status()).toBe(200)
    await page.locator('#password input[name=account]').waitFor()
    expect(new URL(page.url()).origin).toBe('https://auth.weact.test:8443')
    await page.locator('#password input[name=account]').fill('buyer')
    await page.locator('#login-password').fill(password)
    await page.locator('#password button[type=submit]').click()
    const product = link(page, '棉质圆领上衣')
    await expect(product).toBeVisible()
    await expect(button(page, '切换门店')).toContainText(branch ? '样例一店' : '云总店')
    const resume = process.env.WEACT_RESUME_REFUND === '1'
    if (!resume) {
      await product.click()
      await expect(page.getByText('样例商品，单色单码。')).toBeVisible()
      await button(page, '加入购物车').click()
      await expect(page.locator('.summary')).toContainText(branch ? '库存 12' : '库存 30')
      await button(page, '确定').click()
      await link(page, '购物车').click()
      await expect(page.getByRole('button', { name: /去结算.*1/ })).toBeEnabled()
      await page.locator('.van-stepper__plus').click()
      await expect(page.getByRole('button', { name: /去结算.*2/ })).toBeEnabled()
      await page.reload()
      await page.getByRole('button', { name: /去结算.*2/ }).click()
      await expect(button(page, '提交订单')).toBeEnabled()
      await expect(page.locator('footer')).toContainText('¥98')
      await button(page, '提交订单').click()
      await expect(link(page, '进入收银台')).toBeVisible()
      await expect(page.getByRole('heading', { name: '待付款' })).toBeVisible()
      const order = page.url()
      const loaded = page.waitForResponse((r) =>
        /\/cashier\/[^/]+\/OPTIONS$/.test(new URL(r.url()).pathname),
      )
      await link(page, '进入收银台').click()
      await expect(page.locator('[data-cashier]')).toBeVisible()
      await expect(button(page, '查询支付结果')).toBeVisible()
      const config = await loaded
      expect(config.status()).toBe(200)
      console.log(mall + ' 收银台 OPTIONS 响应码', config.status())
      await page.goto(order)
      await button(page, '取消订单').click()
      await button(page, '确认取消订单').click()
      await expect(page.getByRole('heading', { name: '已关闭' })).toBeVisible()
      await link(page, '我的订单').click()
      await expect(page.locator('.card').filter({ hasText: '已关闭' }).first()).toBeVisible()
      if (!branch) {
        await page.goto(entry + '#/product/demo-product')
        await button(page, '立即购买').click()
        await button(page, '确定').click()
        await expect(button(page, '提交订单')).toBeEnabled()
        await expect(page.locator('footer')).toContainText('¥49')
        await button(page, '提交订单').click()
        await button(page, '取消订单').click()
        await button(page, '确认取消订单').click()
        await expect(page.getByRole('heading', { name: '已关闭' })).toBeVisible()
      }
      await page.goto(entry + '#/coupons')
      await expect.poll(() => calls.includes('/' + mall + '/CouponRequest/wallet')).toBe(true)
    }
    if (process.env.WEACT_SHIPPED_FIXTURES === '1' || resume) {
      const shipped = entry + '#/orders/p0-' + (branch ? 'branch' : 'home') + '-shipped'
      await page.goto(shipped)
      if (!resume) {
        await button(page, '确认收货').click()
        await button(page, '确认签收').click()
        await link(page, '去评价').click()
        await expect(page.locator('form textarea')).toHaveCount(branch ? 2 : 1)
        for (const section of await page.locator('form section.panel').all()) {
          await section.getByRole('button', { name: /5 星$/ }).click()
          await section.locator('textarea').fill('本地验收评价')
        }
        await button(page, '提交评价').click()
        await button(page, '确认发表').click()
        await expect(page.getByRole('heading', { name: '评价已发表' })).toBeVisible()
        await page.reload()
        await expect(page.getByText('本地验收评价', { exact: true })).toHaveCount(branch ? 2 : 1)
        await link(page, '查看订单').click()
      }
      await button(page, '申请退款').click()
      await page.getByLabel('退款原因', { exact: true }).fill('本地验收协商退款')
      await button(page, '提交退款申请').click()
      await expect(page.getByRole('heading', { name: '退款审核中' })).toBeVisible()
      await page.reload()
      await expect(page.getByText('本地验收协商退款')).toBeVisible()
      await expect(button(page, '催办退款')).toHaveCount(0)
    }
    await expect(page.locator('body')).not.toContainText('模拟支付')
    expect(errors).toEqual([])
    console.log(mall + (resume ? ' 退款申请验收通过' : ' 商城验收通过'), [...new Set(calls)].join(' '))
  } catch (error) {
    console.error(
      mall,
      new URL(page.url()).pathname,
      await page
        .locator('body')
        .innerText()
        .catch(() => ''),
      errors,
    )
    throw error
  } finally {
    await context.close()
  }
}
try {
  if (process.env.WEACT_SHOP_SITE && !['Home', 'WeMall'].includes(process.env.WEACT_SHOP_SITE))
    throw Error('未知测试站点')
  for (const site of ['Home', 'WeMall'])
    if (!process.env.WEACT_SHOP_SITE || process.env.WEACT_SHOP_SITE === site) await shop(site)
} finally {
  await browser.close()
}
