// 仅在初始化完成的独立演示库使用。只登记本地现金收款，绝不向外部渠道发起支付。
import { expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { launch, login } from './live-browser.mjs'

const browser = await launch()
const menu = 'https://cateindustry.weact.test:8443/dining/?e_id=demo-shop&sid=demo-branch'
const desk = '/Subbranch/CateOrder/'
const guest = '/CateIndustry/CateOrder/'
const bills = '/Subbranch/CateBill/'
const button = (view, name) => view.getByRole('button', { name, exact: true })
const errors = []
let customer, staff

async function call(page, path, form, key, status = 200) {
  const result = await page.evaluate(
    async ({ path, form, key }) => {
      const headers = { Accept: 'application/json' }
      if (form) {
        headers['X-CSRF-Token'] = (await (await fetch('/auth/status')).json()).csrfToken
        if (key) headers['Idempotency-Key'] = key
      }
      const reply = await fetch(path, {
        headers,
        method: form ? 'POST' : 'GET',
        body: form ? new URLSearchParams(form) : undefined,
      })
      return { status: reply.status, data: await reply.json().catch(() => null) }
    },
    { path, form, key },
  )
  expect(result.status, path).toBe(status)
  if (status === 200) {
    expect(result.data, path).toBeTruthy()
    expect(result.data.errCode || 0, path).toBe(0)
  }
  return result.data
}

async function order() {
  await button(customer, '增加拿铁').click()
  await button(customer, '我的餐车').click()
  await button(customer, '提交订单').click()
  const request = customer.waitForResponse((r) => r.url().endsWith(guest + 'orderConfirm'))
  await button(customer, '确认点单').click()
  const placed = await (await request).json()
  await expect(button(customer, '继续加餐')).toBeVisible({ timeout: 15000 })
  return placed.data.newOrderId
}

try {
  customer = await login(browser, 'cateindustry', 'buyer')
  staff = await login(browser, 'subbranch', 'branch')
  for (const page of [customer, staff]) {
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (req) => {
      if (new URL(req.url()).pathname.startsWith('/api/')) errors.push('误调演示数据')
      if (req.method() === 'POST' && !req.headers()['x-csrf-token']) errors.push('请求缺少防伪令牌')
    })
  }
  await customer.goto(menu + '&tid=A3')
  await button(customer, '确认使用 A3 桌').click()
  const first = await order()
  // 仅核验收银入口的门店与餐单号，不访问微信渠道。
  await button(customer, '微信支付').click()
  const payment = customer.locator('dialog.meal-wechat')
  const cashier = new URL(
    await payment.getByRole('link', { name: '打开点餐记录' }).getAttribute('href'),
    menu,
  )
  expect(cashier.pathname).toBe('/CateIndustry/CateOrder/index')
  expect(cashier.searchParams.get('new')).toBe(first)
  expect(cashier.searchParams.get('sid')).toBe('demo-branch')
  await expect(button(payment, '确认模拟付款')).toHaveCount(0)
  await button(payment, '返回订单').click()
  await button(customer, '继续加餐').click()
  const second = await order()
  const list = async () => (await call(customer, guest + 'historyOrder?page=1&rows=100')).rows
  const anchor = (await list()).find((row) => row.order_id === first)
  const next = (await list()).find((row) => row.order_id === second)
  expect(anchor.round_no).toBe(1)
  expect(next.session_id).toBe(anchor.session_id)
  expect(next.round_no).toBe(2)
  expect(next.receive_status).toBe(0)
  console.log('顾客扫码、点单、未接单追加通过')
  await staff.locator('.entries').getByText('门店接单', { exact: true }).click()
  const ticket = staff.locator('.meal-ticket').filter({ hasText: anchor.visual_number })
  await button(ticket, '加菜').click()
  const dialog = staff.getByRole('dialog')
  await button(dialog, '增加拿铁').click({ clickCount: 2 })
  const request = staff.waitForResponse((r) => r.url().endsWith(desk + 'staffOrder'))
  await button(dialog, '确认加菜').click()
  const answer = await request
  const third = await answer.json()
  expect(third.roundNo).toBe(3)
  const body = Object.fromEntries(new URLSearchParams(answer.request().postData()))
  const key = answer.request().headers()['idempotency-key']
  expect(await call(staff, desk + 'staffOrder', body, key)).toEqual(third)
  const read = async (id) => call(staff, desk + 'getOrderDetail?order_id=' + id)
  const detail = await read(third.orderId)
  expect(detail.rows[0].amount).toBe(2)
  const portion = {
    orderId: third.orderId,
    lineId: detail.rows[0].returnLineId,
    expectedAmount: 2,
    quantity: 1,
    expectedTotalFen: third.amountFen,
  }
  const returnKey = randomUUID()
  const adjustment = await call(staff, desk + 'returnLine', portion, returnKey)
  expect(await call(staff, desk + 'returnLine', portion, returnKey)).toEqual(adjustment)
  await call(staff, desk + 'returnLine', portion, randomUUID(), 409)
  const updated = await call(customer, guest + 'orderInfo?oid=' + third.orderId)
  expect(updated.order.staffOrdered).toBeTruthy()
  expect(updated.rows[0].returnedAmount).toBe(1)
  expect(updated.rows[0].amount).toBe(1)
  expect(Math.round(updated.order.total_price * 100)).toBe(third.amountFen - adjustment.amountFen)
  console.log('门店代点、同键重试、部分退菜、过期份数冲突及顾客回读通过')

  const ids = [first, second, third.orderId]
  await call(staff, desk + 'orderReceiveConfirm', { orderlist: ids.join(',') })
  for (const id of ids) await call(customer, guest + 'payMethodConfirm', { order_id: id, method: 1 })
  const preview = await call(staff, bills + 'preview?order_id=' + first)
  expect(preview.orderIds.sort()).toEqual(ids.sort())
  expect(preview.amountFen).toBe(
    Math.round((anchor.total_price + next.total_price + updated.order.total_price) * 100),
  )
  const confirm = { order_id: first, pay_method: 1, fingerprint: preview.fingerprint }
  const k = randomUUID()
  const receipts = await Promise.all([
    call(staff, bills + 'confirm', confirm, k),
    call(staff, bills + 'confirm', confirm, k),
  ])
  expect(receipts[0]).toEqual(receipts[1])
  expect(receipts[0].amountFen).toBe(preview.amountFen)
  await call(staff, bills + 'confirm', confirm, randomUUID(), 409)
  expect((await list()).filter((r) => ids.includes(r.order_id) && r.is_payed === 1)).toHaveLength(3)
  console.log('同餐合结并发、已付款原单保护通过')
  const fresh = await call(staff, desk + 'staffOrder', { ...body, mode: 'new' }, randomUUID())
  expect(fresh.roundNo).toBe(1)
  expect((await list()).find((row) => row.order_id === fresh.orderId).session_id).not.toBe(
    anchor.session_id,
  )
  const line = (await read(fresh.orderId)).rows[0]
  await call(
    staff,
    desk + 'returnLine',
    { ...portion, orderId: fresh.orderId, lineId: line.returnLineId, quantity: 2 },
    randomUUID(),
  )
  expect((await read(fresh.orderId)).order.fullyReturned).toBeTruthy()
  await call(staff, desk + 'orderReceiveConfirm', { orderlist: fresh.orderId }, undefined, 409)
  expect(errors).toEqual([])
  console.log('结清后另开新单、整轮退菜及关闭接单通过')
} catch (e) {
  for (const page of [staff, customer])
    if (page)
      console.error(
        new URL(page.url()).pathname,
        (
          await page
            .locator('body')
            .innerText()
            .catch(() => '')
        ).slice(0, 500),
      )
  throw e
} finally {
  await browser.close()
}
