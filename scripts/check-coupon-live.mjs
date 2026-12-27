// 仅针对独立 --demo 库，先导入 Java scripts/fixtures/check-coupon-live.sql。
// 指定 WEACT_COUPON_SITE=home 或 subbranch 可各自独立运行。不指定时两站共用同一张新领的券。
import assert from 'node:assert/strict'
import { expect as baseExpect } from '@playwright/test'
import { launch, login } from './live-browser.mjs'

const expect = baseExpect.configure({ timeout: 30000 })
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const link = (scope, name) => scope.getByRole('link', { name, exact: true })
const site = process.env.WEACT_COUPON_SITE
if (site && !['home', 'subbranch'].includes(site)) throw Error('未知测试站点')
const browser = await launch()
const problems = []
const offer = 'p0-live-offer'
const title = '云店通用减五元'
const origin = (host) => 'https://' + host + '.weact.test:8443'

async function start(host, account) {
  const page = await login(browser, host, account)
  page.setDefaultTimeout(45000)
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (path.startsWith('/api/') || path.includes('mock-pay')) problems.push('误调模拟接口 ' + path)
  })
  assert.equal(new URL(page.url()).origin, origin(host))
  const identity = await page.evaluate(() => fetch('/auth/status').then((r) => r.json()))
  assert.equal(identity.authenticated, true)
  assert.equal(identity.tenantId, 'demo-shop')
  assert.equal(identity.role, host === 'home' ? 'CUSTOMER' : 'BRANCH')
  assert.equal(identity.userId, host === 'home' ? 'demo-customer' : 'demo-branch-manager')
  if (host === 'subbranch') assert.equal(identity.branchId, 'demo-branch')
  return page
}

async function observe(page, path, action, status = 200) {
  const url = new URL(page.url()).origin + path
  const [res] = await Promise.all([
    page.waitForResponse((response) => response.url() === url && response.request().method() === 'POST'),
    action(),
  ])
  assert.equal(res.status(), status, path + ' HTTP ' + res.status())
  assert.ok(res.request().headers()['x-csrf-token'], path + ' 未携带 CSRF')
  assert.equal(res.fromServiceWorker(), false, path + ' 不应由本地 Worker 响应')
  if (status !== 200) return
  const payload = await res.json()
  if (!path.startsWith('/Home/')) return payload
  assert.equal(payload.errCode, 0, path + ' ' + payload.errMsg)
  assert.ok(payload.data != null, path + ' 无响应数据')
  return payload.data
}

async function home() {
  const page = await start('home', 'buyer')
  const shop = origin('home') + '/shop/?eid=demo-shop#'
  const wallet = (action) => observe(page, '/Home/CouponRequest/wallet', action)
  const card = page.locator('article.coupon').filter({ hasText: title })
  await expect(link(page, '棉质圆领上衣')).toBeVisible()
  const campaigns = await wallet(() => page.goto(shop + '/coupons'))
  assert.ok(campaigns.some((r) => r.campaignId === offer && !r.ticketId && r.faceValue === 5))
  const id = await observe(page, '/Home/CouponRequest/getCouponConfirm', () =>
    button(card, '立即领取').click(),
  )
  assert.ok(typeof id === 'string' && id && id !== offer)
  await expect(button(card, '立即领取')).toHaveCount(0)
  await button(page, '我的优惠券').click()
  await expect(button(card, '出示券码')).toBeVisible()
  const issued = (await wallet(() => button(page, '刷新优惠券').click())).find((r) => r.ticketId === id)
  assert.equal(issued.campaignId, offer)
  assert.equal(issued.ticketState, 'available')
  assert.ok(issued.code && issued.pin)

  await page.goto(shop + '/product/demo-product')
  await button(page, '加入购物车').click()
  await button(page, '确定').click()
  await link(page, '购物车').click()
  await page.getByRole('button', { name: /去结算.*1/ }).click()
  await expect(button(page, '提交订单')).toBeEnabled()
  await expect(page.locator('footer')).toContainText('¥49')
  await button(page, '选择优惠券').click()
  // 券列表并发试算每张可用券，等选项加载完毕再捕获顾客选券后的报价。
  await expect(button(card, '使用')).toBeEnabled()
  const quote = await observe(page, '/Home/OrderRequest/quote', () => button(card, '使用').click())
  assert.equal(quote.total_price, 49)
  assert.equal(quote.discount_amount, 5)
  assert.equal(quote.pay_indeed, 44)
  await expect(button(page, '选择优惠券')).toContainText(title)
  await expect(page.locator('footer')).toContainText('¥44')
  const order = await observe(page, '/Home/OrderRequest/orderConfirm', () =>
    button(page, '提交订单').click(),
  )
  assert.equal(order.pay_indeed, 44)
  assert.ok(order.order_id && order.order_id === order.oid)
  await expect(page.getByRole('heading', { name: '待付款' })).toBeVisible()
  assert.equal(new URL(page.url()).hash, '#/orders/' + order.order_id)

  const mine = () => wallet(() => page.goto(shop + '/coupons?tab=mine'))
  const held = (await mine()).find((r) => r.ticketId === id)
  assert.equal(held.ticketState, 'locked')
  assert.equal(held.orderId, order.order_id)
  assert.ok(!held.code && !held.pin)
  await button(page, '已锁定').click()
  await expect(button(card, '出示券码')).toHaveCount(0)
  await link(card, '待付款订单').click()
  await button(page, '取消订单').click()
  const cancelled = await observe(page, '/Home/OrderRequest/cancelOrder', () =>
    button(page, '确认取消订单').click(),
  )
  assert.equal(cancelled, order.order_id)
  await expect(page.getByRole('heading', { name: '已关闭' })).toBeVisible()
  const released = (await mine()).find((r) => r.ticketId === id)
  assert.equal(released.ticketState, 'available')
  assert.ok(!released.orderId && released.code === issued.code && released.pin === issued.pin)
  await button(card, '出示券码').click()
  await expect(page.locator('[aria-label="核销券码"]')).toHaveText(released.code)
  await expect(page.locator('[aria-label="核销密码"]')).toHaveText(released.pin)
  await button(page, '完成并刷新').click()
  console.log('顾客领券、49 元减至 44 元、待付锁券隐藏券码、取消释放与重新出示通过。')
  return { page, id, title, code: released.code, pin: released.pin }
}

async function counter(ticket) {
  const page = await start('subbranch', 'branch')
  const endpoint = '/Subbranch/CouponEnroll/'
  const list = (action) => observe(page, endpoint + 'read', action)
  const initial = await list(() => page.goto(origin('subbranch') + '/subbranch/#/coupons'))
  assert.ok(Array.isArray(initial.rows) && !initial.rows.some((r) => r.customercoupon_id === ticket.id))
  const description = '门店现场购买棉质上衣'
  async function redeem(status) {
    await page.locator('#ticket-code').fill(ticket.code)
    await page.locator('#ticket-pin').fill(ticket.pin)
    await page
      .locator('.el-radio-button')
      .filter({ hasText: /^正价$/ })
      .click()
    await page.locator('#ticket-remark').fill(description)
    await button(page, '核销优惠券').click()
    return observe(page, endpoint + 'useCoupon', () => button(page, '确认核销').click(), status)
  }
  const result = await redeem(200)
  assert.equal(result.status, 1)
  await expect(page.locator('.counter .success')).toContainText('优惠券使用成功')
  const entry = page.locator('.counter .el-table__body tr').filter({ hasText: ticket.title })
  await expect(entry).toContainText(description)
  await button(page, '继续核销').click()
  await redeem(409)
  await expect(page.locator('.summary .el-alert')).toBeVisible()
  const history = await list(() => page.reload())
  assert.equal(history.total, initial.total + 1)
  const rows = history.rows.filter((r) => r.customercoupon_id === ticket.id)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].coupon_name, ticket.title)
  assert.equal(rows[0].customer_id, 'demo-customer')
  assert.equal(rows[0].used_remark, 'demo-branch-manager')
  assert.equal(rows[0].used_for, description)
  assert.ok(rows[0].used_time >= rows[0].get_time && rows[0].get_time > 0)
  await expect(entry).toHaveCount(1)
  console.log('分店核销、重复尝试被拒、刷新核对顾客与经办人通过。重复核销预期返回 HTTP 409。')
}

try {
  const ticket =
    site === 'subbranch'
      ? {
          id: 'p0-counter-ticket',
          title: '门店核销验收券',
          code: 'P0COUNTER0000001',
          pin: 'P0COUNTERPIN',
        }
      : await home()
  if (site !== 'home') await counter(ticket)
  if (!site) {
    const rows = await observe(ticket.page, '/Home/CouponRequest/wallet', () => ticket.page.reload())
    const used = rows.find((r) => r.ticketId === ticket.id)
    assert.equal(used.ticketState, 'used')
    assert.equal(used.usedStoreId, 'demo-branch')
    assert.ok(!used.pin && !used.code)
    console.log('同一张券从顾客新领、线上锁定、取消释放到分店核销后的顾客回读通过。')
  }
  assert.deepEqual(problems, [])
} finally {
  await browser.close()
}
