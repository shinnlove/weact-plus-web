// 仅供本机 --demo 隔离库，需 05-score.sql 和默认收货地址。每轮只操作新导入的随机货号。
// 完整履约会消耗演示会员 3–6 分并留下历史兑换单，不修改任何既有商品的规则。
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect as base } from '@playwright/test'
import { launch, login } from './live-browser.mjs'

const expect = base.configure({ timeout: 30000 })
const browser = await launch()
const code = 'R' + randomUUID().slice(0, 8).toUpperCase()
const title = '换购验收' + code
const tracking = 'SF' + code
const failures = []
const posts = []
let merchant, customer
const button = (page, name) => page.getByRole('button', { name, exact: true })
const row = (page, text) => page.getByRole('row').filter({ hasText: text })
const navigate = (page, path) => page.goto(new URL(path, page.url()).href)
function observe(page) {
  page.on('pageerror', (error) => failures.push(error.message))
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname
    if (response.status() >= 400 || path.startsWith('/api/') || response.fromServiceWorker())
      failures.push(response.status() + ' ' + path)
    const request = response.request()
    if (request.method() === 'POST') {
      posts.push(path)
      if (!request.headers()['x-csrf-token']) failures.push('缺少 CSRF ' + path)
      if (path.endsWith('/ExchangeOrder/orderConfirm') && !request.headers()['idempotency-key'])
        failures.push('兑换缺少幂等键')
    }
  })
}
async function read(page, path) {
  // 沿用 Chromium 的 .test 地址映射和此账号的会话，不经过 Node 的独立 DNS。
  const { status, value } = await page.evaluate(async (url) => {
    const response = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      headers: { Accept: 'application/json' },
    })
    return { status: response.status, value: await response.json() }
  }, path)
  assert.equal(status, 200, path)
  assert.ok(!Number(value.errCode), path + ' ' + value.errMsg)
  return value.data ?? value
}
async function submit(page, endpoint, click) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) => new URL(r.url()).pathname.endsWith('/' + endpoint) && r.request().method() === 'POST',
    ),
    click(),
  ])
  assert.equal(response.status(), 200, endpoint)
  const result = await response.json()
  assert.ok(!Number(result.errCode), endpoint + ' ' + result.errMsg)
  return result.data ?? result
}

async function importProduct() {
  await navigate(merchant, '/Admin/ProductManage/batchImportProduct')
  await merchant.waitForLoadState('networkidle')
  const [template] = await Promise.all([
    merchant.waitForEvent('download'),
    merchant.getByRole('link', { name: '十二列 CSV 模板' }).click(),
  ])
  const header = (await readFile(await template.path(), 'utf8')).trimEnd()
  const csv = [
    header,
    [code, title, '通用', '棉', '0.3', 69, 59, '靛蓝', 'L', 4, '00' + code, '件'].join(','),
    '',
  ].join('\r\n')
  await merchant
    .locator('#import [name=file]')
    .setInputFiles({ name: 'rewards.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await submit(merchant, 'csvBatchHandle', () => button(merchant, '上传文件').click())
  const saved = await submit(merchant, 'batchProductHandle', () => button(merchant, '确认导入').click())
  assert.deepEqual([saved.product_count, saved.sku_count], [1, 1])
  const items = await read(merchant, '/Admin/ProductManageRequest/getAllProduct?nextstart=0')
  const matches = items.filter((p) => p.product_number === code && p.product_name === title)
  assert.equal(matches.length, 1)
  return matches[0].product_id
}
const stock = (pid) =>
  read(
    merchant,
    '/Admin/ScoreProductManageRequest/getScoreProductStorage?' + new URLSearchParams({ pid }),
  )
const summary = async () => (await read(customer, '/Home/MemberHandle/summary')).customer
const history = async (page, id) => {
  const list = await read(
    page,
    page === merchant
      ? '/Admin/ScoreProductManage/orderList?nextstart=0'
      : '/Home/ExchangeOrder/myOrder?nextstart=0',
  )
  const match = list.filter((o) => o.order_id === id)
  assert.equal(match.length, 1)
  return match[0]
}
async function catalog() {
  await navigate(merchant, '/admin/#/points-products')
  await merchant.getByPlaceholder('名称、货号或分类').fill(code)
  const item = row(merchant, title)
  await expect(item).toHaveCount(1)
  return item
}
async function checkRules(pid, values) {
  const rules = (await stock(pid)).scorearealist
  assert.deepEqual(
    rules.map((r) => [r.member_level, r.score_amount, r.is_use]).sort((a, b) => a[0] - b[0]),
    values.map((v, i) => [i + 1, v, 1]),
  )
}
async function publish(pid) {
  const item = await catalog()
  await checkRules(pid, [])
  await button(item, '设置换购').click()
  const dialog = merchant.getByRole('dialog')
  await expect(dialog).toContainText(title)
  for (const [i, points] of [7, 5, 3].entries()) {
    const tier = dialog.locator('.tier').nth(i)
    await expect(tier).toContainText(i + 1 + ' 级会员')
    await tier.locator('.el-switch').click()
    await tier.getByPlaceholder('所需积分').fill(String(points))
  }
  await button(dialog, '保存规则').click()
  await expect(item).toContainText('7 分')
  await checkRules(pid, [7, 5, 3])
  await button(item, '编辑规则').click()
  const first = dialog.locator('.tier').first().getByPlaceholder('所需积分')
  await expect(first).toHaveValue('7')
  await first.fill('6')
  await submit(merchant, 'changeProductExchangeRule', () => button(dialog, '保存规则').click())
  await expect(item).toContainText('6 分')
  await checkRules(pid, [6, 5, 3])
  await button(item, '上架').click()
  assert.equal(
    await submit(merchant, 'onShelf', () => button(merchant, '确认上架积分商城').click()),
    true,
  )
  await expect(item).toContainText('已上架')
  await merchant.reload()
  await merchant.getByPlaceholder('名称、货号或分类').fill(code)
  await expect(item).toContainText('已上架')
  console.log('独立商品三级规则、修改、上架和刷新回读通过')
}
async function exchange(pid, points) {
  await navigate(customer, '/shop/?eid=demo-shop#/points?tab=offers')
  const offer = customer.locator('article.offer').filter({ hasText: title })
  await expect(offer).toContainText(points + ' 积分')
  await offer.getByRole('link', { name: '去兑换', exact: true }).click()
  await button(customer, '靛蓝').click()
  await button(customer, 'L').click()
  await button(customer, '快递配送').click()
  await expect(customer.getByPlaceholder('联系人姓名')).not.toHaveValue('')
  await button(customer, '提交兑换').click()
  const order = await submit(customer, 'orderConfirm', () => button(customer, '确认兑换').click())
  assert.equal(order.score_pay, points)
  assert.ok(order.oid)
  await expect(button(customer, '取消兑换')).toBeVisible()
  const pending = await history(customer, order.oid)
  assert.deepEqual(
    [pending.normal_status, pending.items[0].product_id, pending.items[0].amount],
    [1, pid, 1],
  )
  assert.equal((await stock(pid)).skulist[0].available, 3)
  return order.oid
}
async function shipAndReceive(id) {
  await navigate(merchant, '/admin/#/redemptions')
  await merchant.getByPlaceholder('单号、商品、收货人、手机、运单').fill(id)
  const order = row(merchant, id)
  await expect(order).toContainText(title)
  await expect(order).toContainText('待发货')
  await button(order, '发货').click()
  await merchant.getByPlaceholder('请输入快递单号').fill(tracking)
  assert.equal(
    await submit(merchant, 'deliverConfirm', () => button(merchant, '确认发货').click()),
    true,
  )
  await expect(order).toContainText('已发货')
  await customer.reload()
  await expect(customer.locator('body')).toContainText(tracking)
  await button(customer, '确认收货').click()
  assert.equal(
    await submit(customer, 'signExchangeReceiveOrder', () => button(customer, '确认签收').click()),
    true,
  )
  await expect(customer.locator('h2').filter({ hasText: '已完成' })).toBeVisible()
  await button(merchant, '刷新').click()
  await expect(order).toContainText('已完成')
  console.log('会员快递兑换、商家发货、顾客运单回读及确认收货通过')
}
async function remove(pid) {
  const item = await catalog()
  await button(item, '下架').click()
  assert.equal(
    await submit(merchant, 'removeProduct', () => button(merchant, '确认移出积分商城').click()),
    true,
  )
  await expect(item).toContainText('未上架')
  await checkRules(pid, [6, 5, 3])
  await item.locator('.el-checkbox').click()
  await expect(merchant.locator('.panel.exchange')).toContainText('本页已选 1 件')
  await button(merchant, '删除换购规则').click()
  await expect(merchant.locator('.el-message-box')).toContainText(title)
  assert.equal(
    await submit(merchant, 'delProductExchangeRule', () => button(merchant, '确认删除换购规则').click()),
    true,
  )
  await expect(button(item, '设置换购')).toBeVisible()
  await checkRules(pid, [])
}
try {
  merchant = await login(browser, 'admin', 'merchant')
  customer = await login(browser, 'home', 'buyer')
  observe(merchant)
  observe(customer)
  const member = await summary()
  const points = [6, 5, 3][(member.member_level || 1) - 1]
  assert.ok(points && member.total_score >= points)
  const pid = await importProduct()
  await publish(pid)
  const id = await exchange(pid, points)
  assert.equal((await summary()).total_score, member.total_score - points)
  await shipAndReceive(id)
  await remove(pid)
  for (const page of [customer, merchant]) {
    const order = await history(page, id)
    assert.deepEqual(
      [order.normal_status, order.tracking_number, order.score_pay],
      [3, tracking, points],
    )
  }
  assert.equal((await summary()).total_score, member.total_score - points)
  assert.equal((await stock(pid)).skulist[0].available, 3)
  assert.equal(posts.filter((path) => path.endsWith('/saveRule')).length, 3)
  assert.deepEqual(failures, [])
  console.log('独立商品下架、删除规则、双端历史单及积分库存回读通过，共 ' + posts.length + ' 个 POST')
} catch (error) {
  console.error(code, posts, failures)
  for (const page of [customer, merchant].filter(Boolean))
    console.error(
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(-400),
    )
  throw error
} finally {
  await browser.close()
}
