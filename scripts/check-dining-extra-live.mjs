// 仅用于本机隔离演示库。独占空餐车，所有写操作都针对本轮新增明细和餐单。
// 仅登记演示环境柜台现金收款，不调用支付渠道。
import { expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { launch, login } from './live-browser.mjs'

const browser = await launch()
const mark = '本轮少冰' + randomUUID().slice(0, 8)
const store = { subbranch_id: 'demo-branch' }
const item = { ...store, dishid: 'demo-cate-americano', special_mark: mark }
const mobile = '/CateIndustry/'
const menu = mobile + 'MenuView/'
const orders = mobile + 'CateOrder/'
const counter = '/Subbranch/CateOrder/'

async function call(page, path, fields, key) {
  const result = await page.evaluate(
    async ({ path, fields, key }) => {
      const headers = { Accept: 'application/json' }
      if (fields) {
        const session = await (await fetch('/auth/status')).json()
        if (!session.authenticated || !session.csrfToken || session.tenantId !== 'demo-shop')
          throw Error('请核对演示会话')
        if (path.startsWith('/Subbranch/') && session.branchId !== 'demo-branch') throw Error('门店不符')
        headers['X-CSRF-Token'] = session.csrfToken
        if (key) headers['Idempotency-Key'] = key
      }
      const response = await fetch(path, {
        method: fields ? 'POST' : 'GET',
        headers,
        body: fields ? new URLSearchParams(fields) : undefined,
      })
      return { status: response.status, data: await response.json().catch(() => null) }
    },
    { path, fields, key },
  )
  expect(result.status, path).toBe(200)
  expect(result.data, path).toBeTruthy()
  if (fields) expect(result.data.errCode ?? result.data.code, path).toBe(0)
  return result.data
}

try {
  const buyer = await login(browser, 'cateindustry', 'buyer')
  const staff = await login(browser, 'subbranch', 'branch')
  const guest = (path, fields, key) => call(buyer, path, fields, key)
  const desk = (action, fields) => call(staff, counter + action, fields)
  const cart = () => guest(mobile + 'CateCart/myCateCart?' + new URLSearchParams(store))
  const setAmount = (amount) => guest(menu + 'updateCateNumber', { ...item, o2uNum: amount })
  const history = async () => (await guest(orders + 'historyOrder?page=1&rows=100')).rows
  const checkLine = (quote, amount) => {
    expect(quote.rows).toHaveLength(1)
    expect(quote.rows[0]).toMatchObject({
      cate_id: item.dishid,
      special_mark: mark,
      amount,
      available: true,
    })
    expect(quote.cartToken).toBeTruthy()
  }
  const submit = async (amount) => {
    const quote = await cart()
    checkLine(quote, amount)
    const result = await guest(
      orders + 'orderConfirm',
      { ...store, table_id: quote.selectedTableId || '', cart_token: quote.cartToken },
      randomUUID(),
    )
    const id = result.data.newOrderId
    expect(id).toBeTruthy()
    const row = (await history()).find((d) => d.order_id === id)
    expect(row).toMatchObject({
      is_payed: 0,
      receive_status: 0,
      consume_subbranch_id: store.subbranch_id,
    })
    expect(Math.round(row.total_price * 100)).toBe(Math.round(quote.rows[0].unit_price * 100) * amount)
    expect(row.visual_number).toBeTruthy()
    return row
  }
  const detail = await guest(
    mobile +
      'CateView/cateShow2?' +
      new URLSearchParams({ ...store, e_id: 'demo-shop', cate_id: item.dishid }),
  )
  expect(detail).toMatchObject({ dishid: item.dishid, dName: '美式' })
  expect((await cart()).rows, '已有餐车明细，请隔离点餐测试').toHaveLength(0)
  await setAmount(1)
  checkLine(await cart(), 1)
  await guest(menu + 'removeCateOrder', item)
  expect((await cart()).rows).toHaveLength(0)
  await setAmount(2)
  checkLine(await cart(), 2)
  await guest(mobile + 'CateCart/clearCateCart', store)
  expect((await cart()).rows).toHaveLength(0)
  console.log('顾客菜品详情、改单份、移除、清空餐车通过')

  await setAmount(1)
  const initial = await submit(1)
  await guest(orders + 'editOrderCheck', { oid: initial.order_id })
  await guest(orders + 'orderCancel', { order_id: initial.order_id })
  expect((await history()).some((d) => d.order_id === initial.order_id)).toBe(false)
  checkLine(await cart(), 1)
  await setAmount(2)
  const updated = await submit(2)
  const id = updated.order_id
  expect(id).not.toBe(initial.order_id)
  expect((await cart()).rows).toHaveLength(0)
  console.log('餐单编辑预检、取消、原做法恢复、修改份数后重新下单通过')

  const search = async () => {
    const query = new URLSearchParams({ page: '1', rows: '20', searchcontent: updated.visual_number })
    const result = await desk('conditionSearchOrder?' + query)
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0].order_id).toBe(id)
    return result.rows[0]
  }
  expect((await search()).is_payed).toBe(0)
  await desk('remarkOrder', { oid: id, remark: mark })
  expect((await search()).remark).toBe(mark)
  await desk('orderReceiveConfirm', { orderlist: id })
  await desk('sendAllConfirm', { orderlist: id })
  await guest(orders + 'payMethodConfirm', { order_id: id, method: 1 })
  expect(await search()).toMatchObject({ receive_status: 1, is_send: 1, pay_method: 1, is_payed: 0 })
  await desk('orderPayedConfirm', { order_id: id, pay_method: 1 })
  const collected = await search()
  expect(collected).toMatchObject({ is_payed: 1, pay_indeed: updated.total_price, remark: mark })
  const info = await guest(orders + 'orderInfo?' + new URLSearchParams({ oid: id }))
  expect(info.order).toMatchObject({ order_id: id, is_payed: 1, is_send: 1, receive_status: 1 })
  expect(info.rows[0].amount).toBe(2)
  console.log('门店按单号搜索、备注、接单、上菜、单笔现金收款与顾客回读通过')

  await guest(orders + 'delOrder', { oid: id })
  expect((await history()).some((d) => d.order_id === id)).toBe(false)
  expect(await search()).toMatchObject({ is_payed: 1, pay_indeed: updated.total_price })
  console.log('顾客删除已完成餐单后，门店仍保留收款记录')
} finally {
  await browser.close()
}
