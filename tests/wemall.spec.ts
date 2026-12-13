import { expect, test, type Page } from '@playwright/test'
import type { MallOrder, MallProduct, Movement, Product } from '@weact/api'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const row = (page: Page, code: string) => page.getByRole('row').filter({ hasText: code })
const nav = (page: Page, name: string) =>
  page.getByRole('navigation', { name: '商城导航' }).getByRole('link', { name: new RegExp(name) })
const card = (page: Page, id: string) => page.locator('[data-product-id="' + id + '"]')

function response<T>(page: Page, method: string, path: string) {
  return page
    .waitForResponse(
      (r) => new URL(r.url()).pathname === '/api/' + path && r.request().method() === method,
    )
    .then(async (r): Promise<T> => {
      expect(r.ok(), method + ' ' + path).toBeTruthy()
      return r.json()
    })
}

async function merchant(page: Page, scope: 'admin' | 'subbranch') {
  await page.goto('/' + scope + '/')
  await button(page, scope === 'admin' ? '进入云总店后台' : '进入分店后台').click()
  await expect(page).toHaveURL(/#\/dashboard$/)
}

async function home(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/wemall/')
  await expect(button(page, '切换门店')).toContainText('浙江金华店')
}

async function chooseStore(page: Page, name: string) {
  await button(page, '切换门店').click()
  await button(page, name).click()
  await expect(button(page, '切换门店')).toContainText(name)
}

async function selectItem(page: Page, id: string, action: '加入购物车' | '立即购买') {
  await card(page, id).getByRole('link').click()
  await button(page, action).click()
  await button(page, 'M').click()
  await button(page, '确定').click()
  if (action === '立即购买') await expect(page).toHaveURL(/#\/checkout$/)
}

async function submit(page: Page, delivery: 'pickup' | 'express') {
  await page.getByPlaceholder('收货人姓名').fill('张小雨')
  await page.getByPlaceholder('手机号码').fill('13800009999')
  if (delivery === 'express') await page.getByPlaceholder('详细收货地址').fill('浙江省金华市示例路 8 号')
  const submitted = response<MallOrder>(page, 'POST', 'wemall/orders')
  await button(page, '提交订单').click()
  const order = await submitted
  expect(order).toMatchObject({ status: 'unpaid', storeId: 'jinhua', deliveryMethod: delivery })
  await expect(page).toHaveURL(new RegExp('#/orders/' + order.id + '$'))
  await expect(page.getByText(order.number, { exact: false }).first()).toBeVisible()
  return order
}

async function pay(page: Page, order: MallOrder) {
  await button(page, '模拟支付').click()
  const result = response<MallOrder>(page, 'POST', 'wemall/orders/' + order.id + '/mock-pay')
  await button(page, '确认支付').click()
  expect(await result).toMatchObject({ status: 'paid', paidAmount: order.payable })
  await expect(
    page.getByRole('heading', {
      name: order.deliveryMethod === 'pickup' ? '待自提' : '待发货',
      exact: true,
    }),
  ).toBeVisible()
}

async function accept(store: Page, number: string) {
  await store.goto('/subbranch/#/orders')
  const current = row(store, number)
  await current.getByRole('button', { name: '接单', exact: true }).click()
  await dialog(store, '接单').getByRole('button', { name: '确认接单' }).click()
  await expect(current).toContainText('已接单')
  return current
}

async function sign(page: Page, order: MallOrder) {
  await button(page, '确认收货').click()
  const signed = response<MallOrder>(page, 'POST', 'wemall/orders/' + order.id + '/receive')
  await button(page, '确认签收').click()
  expect(await signed).toMatchObject({ status: 'completed', number: order.number })
  await expect(page.getByText('已完成', { exact: true }).first()).toBeVisible()
  await expect(button(page, '确认收货')).toHaveCount(0)
}

test('切店后门店商品、购物车、收藏和导购独立，切回可恢复原选项', async ({ page }) => {
  await home(page)
  await button(page, '选择导购').click()
  await button(page, '方晴').click()
  await expect(button(page, '选择导购')).toContainText('方晴')
  await button(page, '收藏双面羊毛大衣').click()
  await expect(card(page, 'SC-26115')).toBeVisible()
  await selectItem(page, 'SC-26103', '加入购物车')
  await expect(button(page, '确定')).toBeHidden()
  await page.goBack()
  await expect(nav(page, '购物车')).toContainText('1')
  const loaded = response<MallProduct[]>(page, 'GET', 'wemall/stores/hangzhou/products')
  await chooseStore(page, '杭州银泰店')
  const products = await loaded
  expect(products.every((p) => p.storeId === 'hangzhou')).toBeTruthy()
  expect(products.find((p) => p.id === 'SC-26103')?.skus.find((s) => s.size === 'M')?.stock).toBe(3)
  await expect(card(page, 'SC-26115')).toHaveCount(0)
  await expect(button(page, '选择导购')).not.toContainText('方晴')
  await expect(button(page, '收藏双面羊毛大衣')).toHaveAttribute('aria-pressed', 'false')
  await nav(page, '购物车').click()
  await expect(page).toHaveURL(/#\/cart$/)
  await expect(page.getByText('本店购物车还是空的')).toBeVisible()
  await expect(page.getByText('双面羊毛大衣')).toHaveCount(0)
  await nav(page, '精选').click()
  await chooseStore(page, '浙江金华店')
  await page.reload()
  await expect(button(page, '选择导购')).toContainText('方晴')
  await expect(button(page, '收藏双面羊毛大衣')).toHaveAttribute('aria-pressed', 'true')
  await nav(page, '购物车').click()
  await expect(page.getByText('双面羊毛大衣')).toBeVisible()
  await page.getByRole('button', { name: /去结算/ }).click()
  await expect(page).toHaveURL(/#\/checkout$/)
  await expect(page.getByText(/方晴/).first()).toBeVisible()
})

test('仅自提与可快递商品分开结算，运费仅计入已选商品，未选商品留在购物车', async ({ page }) => {
  await home(page)
  await selectItem(page, 'SC-26115', '加入购物车')
  await expect(button(page, '确定')).toBeHidden()
  await page.getByRole('link', { name: '店铺', exact: true }).click()
  await selectItem(page, 'SC-26086', '加入购物车')
  await expect(button(page, '确定')).toBeHidden()
  await page.getByRole('link', { name: '购物车', exact: true }).click()
  const pickup = page.getByRole('checkbox', { name: /选择半高领羊绒衫/ })
  const jeans = page.getByRole('checkbox', { name: /选择高腰直筒牛仔裤/ })
  await expect(jeans).toBeChecked()
  await pickup.click()
  await expect(pickup).not.toBeChecked()
  await expect(jeans).toBeChecked()
  await page.getByRole('button', { name: /去结算/ }).click()
  const order = await submit(page, 'express')
  expect(order).toMatchObject({ subtotal: 499, freight: 8, payable: 507, items: [{ code: 'SC-26086' }] })
  await page.goto('/wemall/#/cart')
  await expect(pickup).toBeChecked()
  await expect(jeans).toHaveCount(0)
})

test('顾客购买金华店商品，分店接单发货，顾客确认签收后总店同步完成', async ({ page, context }) => {
  await home(page)
  await selectItem(page, 'SC-26103', '立即购买')
  const order = await submit(page, 'express')
  expect(order).toMatchObject({ guideName: '陈溪', freight: 0, payable: 1299, rewardPoints: 20 })
  expect(order.items[0]).toMatchObject({ skuId: 'SC-26103-OT-M', quantity: 1 })
  expect(order).not.toHaveProperty('commission')
  await pay(page, order)
  const store = await context.newPage()
  await merchant(store, 'subbranch')
  const current = await accept(store, order.number)
  await current.getByRole('button', { name: '发货', exact: true }).click()
  const ship = dialog(store, '发货')
  await ship.getByPlaceholder('请输入快递公司').fill('顺丰速运')
  await ship.getByPlaceholder('请输入快递单号').fill('SF330088889999')
  await ship.getByRole('button', { name: '确认发货' }).click()
  await expect(current).toContainText('已发货')
  await page.reload()
  await expect(page.getByText(/SF330088889999/)).toBeVisible()
  await sign(page, order)
  const admin = await context.newPage()
  await merchant(admin, 'admin')
  await admin.goto('/admin/#/orders')
  await expect(row(admin, order.number)).toContainText('已完成')
  await row(admin, order.number).getByRole('button', { name: '详情', exact: true }).click()
  const detail = dialog(admin, '订单详情')
  await expect(detail).toContainText('陈溪')
  await expect(detail).toContainText('64.95')
  await expect(detail).toContainText('返 20 分')
  await store.goto('/subbranch/#/products?productId=SC-26103')
  const sku = dialog(store, '本店库存').getByRole('row').filter({ hasText: 'SC-26103-OT-M' })
  await expect(sku.getByRole('cell').nth(3)).toHaveText('7')
})

test('仅自提商品不提供快递，门店接单后由总店确认取货，顾客独立签收', async ({ page, context }) => {
  await home(page)
  await selectItem(page, 'SC-26115', '立即购买')
  await expect(page.getByPlaceholder('详细收货地址')).toHaveCount(0)
  await expect(button(page, '快递配送')).toBeDisabled()
  await expect(button(page, '到店自提')).toHaveAttribute('aria-pressed', 'true')
  const order = await submit(page, 'pickup')
  expect(order.freight).toBe(0)
  await pay(page, order)
  const store = await context.newPage()
  await merchant(store, 'subbranch')
  const current = await accept(store, order.number)
  await expect(current.getByRole('button', { name: '发货', exact: true })).toHaveCount(0)
  await expect(current.getByRole('button', { name: '确认自提' })).toHaveCount(0)
  const admin = await context.newPage()
  await merchant(admin, 'admin')
  await admin.goto('/admin/#/orders')
  await row(admin, order.number).getByRole('button', { name: '确认自提' }).click()
  await dialog(admin, '确认自提').getByRole('button', { name: '确认已取货' }).click()
  await expect(row(admin, order.number)).toContainText('已交付自提')
  await page.reload()
  await sign(page, order)
})

async function publishAndAllocate(admin: Page) {
  const code = 'WM-FLOW-01'
  await merchant(admin, 'admin')
  await admin.goto('/admin/#/products')
  await button(admin, '新增商品').click()
  const editor = dialog(admin, '新增商品')
  await editor.getByPlaceholder('请输入商品名称').fill('金华首发亚麻短袖')
  await editor.getByPlaceholder('请输入唯一货号').fill(code)
  await editor.getByRole('combobox', { name: '选择商品分类' }).press('Enter')
  await admin.getByText('短袖', { exact: true }).click()
  await editor.getByPlaceholder('请输入零售价').fill('269')
  await editor.getByPlaceholder('请输入吊牌价').fill('299')
  await editor.getByPlaceholder('请输入重量').fill('0.35')
  await editor
    .locator('.product-gallery input[type=file]')
    .setInputFiles('apps/wemall/src/assets/hero.webp')
  await expect(editor.getByAltText('商品封面预览')).toBeVisible()
  await editor.getByLabel('规格 1 颜色').fill('烟蓝')
  await editor.getByLabel('规格 1 尺码').fill('M')
  await editor.getByLabel('规格 1 库存').fill('8')
  await editor.locator('.el-switch').filter({ hasText: '上架' }).click()
  const created = response<Product>(admin, 'POST', 'admin/products')
  await editor.getByRole('button', { name: '保存商品' }).click()
  const product = await created
  const entry = row(admin, code)
  await expect(entry.getByText('在售')).toBeVisible()
  await entry.getByText('更多', { exact: true }).click()
  await admin.getByRole('menuitem', { name: '授权分店' }).click()
  const auth = dialog(admin, '授权分店')
  await auth.getByText(/浙江金华店/).click()
  await auth.getByRole('button', { name: '保存授权' }).click()
  await expect(auth).toBeHidden()
  await entry.getByRole('button', { name: '分拨', exact: true }).click()
  await admin.locator('#allocate-store').click()
  await admin.getByRole('option', { name: /浙江金华店/ }).click()
  await admin.getByLabel(product.skus[0].id + ' 分拨数量').fill('3')
  const pending = response<Movement>(admin, 'POST', 'admin/movements')
  await button(admin, '提交分拨').click()
  const movement = await pending
  expect(movement.status).toBe('pending')
  return { product, movement }
}

test('云总店发布新品、授权并分拨，金华收货前无可售库存，收货后可在商城下单', async ({
  page,
  context,
}) => {
  const admin = await context.newPage()
  const { product, movement } = await publishAndAllocate(admin)
  await home(page)
  await expect(card(page, product.id)).toContainText('已售罄')
  const store = await context.newPage()
  await merchant(store, 'subbranch')
  await store.goto('/subbranch/#/movements')
  const receipt = row(store, movement.id)
  await receipt.getByRole('button', { name: '确认收货' }).click()
  await dialog(store, '确认收货').getByRole('button', { name: '确认收货' }).click()
  await expect(receipt).toContainText('已收货')
  await page.reload()
  await selectItem(page, product.id, '立即购买')
  const order = await submit(page, 'express')
  expect(order.items).toHaveLength(1)
  expect(order.items[0]).toMatchObject({
    skuId: product.skus[0].id,
    productId: product.id,
    quantity: 1,
    unitPrice: 269,
  })
  await store.goto('/subbranch/#/products?productId=' + product.id)
  const sku = dialog(store, '本店库存').getByRole('row').filter({ hasText: product.skus[0].id })
  await expect(sku.getByRole('cell').nth(3)).toHaveText('2')
  await expect(sku.getByRole('cell').nth(4)).toHaveText('0')

  await admin.goto('/admin/#/orders')
  const sale = row(admin, order.number)
  await expect(sale).toContainText('待付款')
  await expect(sale).toContainText('浙江金华店')
})
