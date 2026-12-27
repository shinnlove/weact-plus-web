import test from 'node:test'
import assert from 'node:assert/strict'
import type { MerchantApi, Profile, CouponDraft } from '../packages/api/src'
import { fromConsole, officeOrders } from '../packages/ui/src/officeOrders'
import { emptyOrderFilters } from '../packages/ui/src/orderFilters'
import { aftercareRow, outcomeOf, officeAftercare } from '../packages/ui/src/officeAftercare'
import { couponFields, couponProducts, couponSource } from '../apps/admin/src/pages/couponSource'

Object.assign(globalThis, { __WEACT_BACKEND__: 'api' })
const profile: Profile = {
  scope: 'admin',
  username: 'u',
  name: '商户',
  brand: 'brand',
  role: '店长',
  plan: '',
  storeId: '',
  storeName: '',
  permissions: ['orders', 'refunds', 'receive', 'pickup', 'deliver', 'coupons'],
  menus: [],
}
const branch: Profile = { ...profile, scope: 'subbranch', storeId: 's' }
const api = {} as MerchantApi
const row = {
  id: 'o',
  number: 'n',
  store: '一店',
  placedAt: 1700000000,
  amount: 7.5,
  paid: 1,
  accepted: 0,
  pickup: 0,
  stage: 1,
  disputed: 0,
  refund: 0,
  reviewed: 0,
  tracking: '',
}
test('统一订单按权限、物流和售后状态生成操作，未知金额不计入小计', () => {
  const accepted = { ...row, accepted: 1 }
  assert.ok(Number.isNaN(fromConsole(row, profile).subtotal))
  const legacy = fromConsole({ ...row, stage: 0 }, profile)
  assert.equal(legacy.unverifiedStage, true)
  assert.deepEqual(legacy.actions, [])
  assert.equal(fromConsole(row, profile).createdAt, '2023-11-14T22:13:20.000Z')
  assert.deepEqual(fromConsole(row, profile).actions, ['accept'])
  assert.deepEqual(fromConsole(accepted, profile).actions, ['ship'])
  assert.deepEqual(fromConsole({ ...accepted, pickup: 1 }, branch).actions, ['pickup'])
  assert.deepEqual(fromConsole({ ...accepted, stage: 2 }, profile).actions, ['logistics'])
  assert.deepEqual(fromConsole({ ...accepted, stage: 2, tracking: 'X' }, profile).actions, [])
  assert.deepEqual(fromConsole({ ...accepted, disputed: 1, refund: 1 }, profile).actions, [])
  assert.deepEqual(fromConsole(accepted, { ...profile, permissions: ['orders'] }).actions, [])
})
test('订单服务端组合检索、翻页、回读明细与运单回执校验', async () => {
  const ready = { ...row, accepted: 1 }
  const calls: string[] = []
  const request = async <T>(url: string, fields?: URLSearchParams): Promise<T> => {
    calls.push(url + (fields ? '?' + fields : ''))
    if (url.endsWith('getOrderDetail'))
      return {
        data: { detaillist: [{ order_id: 'o', product_id: 'p', amount: 2, unit_price: 3.75 }] },
      } as T
    if (url.endsWith('deliverConfirm'))
      return { data: fields?.get('trackingNumber') === 'X' ? 'o' : 'other' } as T
    return Array.from({ length: 21 }, () => ready) as T
  }
  const source = officeOrders(profile, api, request)
  const page = await source.list(
    {
      ...emptyOrderFilters(),
      number: ' n ',
      customerPhone: '100',
      receiverPhone: '200',
      acceptance: 'accepted',
      review: 'pending',
    },
    2,
  )
  assert.equal(page.more, true)
  assert.equal(page.rows.length, 20)
  assert.equal(
    calls[0],
    '/Admin/Console/orders?number=n&buyer=100&receiver=200&accepted=1&reviewed=0&page=2',
  )
  const order = await source.detail(page.rows[0])
  assert.equal(order.items[0].quantity, 2)
  assert.equal(calls[2], '/Admin/OrderManageRequest/getOrderDetail?oid=o')
  const ship = { version: 0, type: 'ship' as const, carrier: '', trackingNo: 'X' }
  await source.fulfil(order, ship)
  assert.equal(calls[3], '/Admin/OrderManageRequest/deliverConfirm?oid=o&trackingNumber=X')
  await assert.rejects(source.fulfil(order, { ...ship, trackingNo: 'Y' }), /回执/)
  await assert.rejects(source.fulfil(order, { version: 0, type: 'accept' }), /变更/)
  assert.equal(calls.length, 5)
})
test('门店订单和售后拒绝跨门店结果；差额结案保留独立结果', async () => {
  const request = async <T>(url: string): Promise<T> =>
    (url.includes('Console')
      ? [row]
      : { data: { order: { order_id: row.id, subbranch_id: 'other' } } }) as T
  await assert.rejects(officeOrders(branch, api, request).detail(fromConsole(row, branch)), /门店/)
  const raw = {
    order_id: 'o',
    subbranch_id: 'other',
    visual_number: 'n',
    pay_indeed: 10,
    refund_fee: 3,
    normal_status: 2,
    status_flag: 1,
    refund_status: 4,
  }
  assert.throws(() => aftercareRow(raw, branch), /分店/)
  const sale = aftercareRow(raw, profile)
  assert.equal(sale.refund.amount, 3)
  assert.equal(outcomeOf(sale), 'difference')
  assert.deepEqual(sale.actions, [])
  await assert.rejects(officeAftercare(branch, api).submit(sale, 'approve', '3', true, ''), /审核状态/)
})
const draft: CouponDraft = {
  name: '新券',
  kind: 'discount',
  value: 8.5,
  threshold: 0,
  limit: 5,
  startsAt: '2027-02-06T16:00:00Z',
  endsAt: '2027-02-07T16:00:00Z',
  channel: 'both',
  storeIds: ['s'],
  productIds: ['p', 'q'],
  ownStoreOnly: true,
  originalOnly: false,
}
test('建券只传适用编号，平台使用北京时间和十分之一折，范围不合规时拒绝提交', () => {
  const fields = couponFields(draft)
  assert.deepEqual(JSON.parse(fields.get('stepfirst')!), {
    ctype: 2,
    o2otype: 3,
    o2oshoptype: 4,
    pricelimit: 0,
  })
  const second = JSON.parse(fields.get('stepsecond')!)
  assert.equal(second.discount, 85)
  assert.equal(second.start_time, '2027-02-07T00:00:00')
  assert.equal(fields.get('pids'), 'p,q')
  assert.equal(fields.get('sids'), 's')
  assert.throws(() => couponFields({ ...draft, channel: 'online' }), /门店/)
  assert.throws(() => couponFields({ ...draft, perClaim: 2 }), /每位会员/)
  const goods = { product_id: 'p', product_name: 'T', product_number: 'x', nav_id: 'a' }
  const child = { ...goods, nav_name: '子类', parent_id: 'b' }
  const parent = { ...goods, nav_id: 'b', nav_name: '父类', parent_id: '-1' }
  assert.deepEqual(couponProducts([goods], [child, parent])[0].path, ['父类', '子类'])
  assert.throws(() => couponProducts([goods], [child, { ...parent, parent_id: 'a' }]), /循环/)
})
test('优惠券列表和用券范围通过商户身份查询，缺失的统计不伪造为零', async () => {
  const source = couponSource(profile, api, {
    token: () => '',
    adapter: async (config) => {
      const url = config.url || ''
      if (config.method === 'post') assert.equal(config.headers.get('X-CSRF-Token'), 'token')
      let data: unknown
      if (url === '/auth/status')
        data = {
          authenticated: true,
          userId: 'u',
          tenantId: 'brand',
          csrfToken: 'token',
          role: 'MERCHANT',
        }
      else if (url.endsWith('/readMyCoupon'))
        data =
          config.method === 'get'
            ? { data: [{ coupon_id: 'c', claimed: 1 }] }
            : {
                total: 1,
                rows: [
                  {
                    coupon_id: 'c',
                    coupon_name: '新券',
                    coupon_type: 2,
                    o2o_type: 3,
                    discount: 85,
                    publish_amount: 5,
                    obsolete_type: 1,
                    obsolete_countdown: 5,
                  },
                ],
              }
      else if (url.endsWith('/readUserCoupon'))
        data = { total: 1, rows: [{ customercoupon_id: 'u1', is_used: 1 }] }
      else if (url.endsWith('/couponUsedProduct'))
        data = { total: 1, rows: [{ product_id: 'p', product_name: '商品' }] }
      else if (url.endsWith('/couponUsedSubbranch')) data = { total: 0, rows: [] }
      else if (url.endsWith('/addCouponConfirm')) data = { status: 1, coupon_id: 'c' }
      else throw Error(url)
      return { data, headers: {}, status: 200, statusText: 'OK', config }
    },
  })
  assert.equal(source.stop, undefined)
  await source.publish(draft)
  const { list } = await source.load()
  assert.equal(list[0].claimed, 1)
  assert.equal(list[0].value, 8.5)
  assert.ok(Number.isNaN(list[0].locked))
  const { updated } = await source.detail(list[0])
  assert.equal(updated.used, 1)
  assert.deepEqual(updated.productIds, ['p'])
})

test('跨活动检索传递查询字段与页码，删除前校验活动编号并核对回执', async () => {
  const calls: string[] = []
  const options = {
    token: () => '',
    adapter: async (config: import('axios').InternalAxiosRequestConfig) => {
      let data: unknown
      if (config.url === '/auth/status')
        data = {
          authenticated: true,
          userId: 'u',
          tenantId: 'brand',
          csrfToken: 'token',
          role: 'MERCHANT',
        }
      else {
        calls.push(config.url || '')
        assert.equal(config.headers.get('X-CSRF-Token'), 'token')
        const fields = new URLSearchParams(config.data)
        if (config.url?.endsWith('/readUserCoupon')) {
          assert.deepEqual(Object.fromEntries(fields), {
            coupon_id: '',
            searchcondition: 'account',
            searchcontent: 'A',
            page: '2',
            rows: '10',
          })
          data = { total: 11, rows: [{ customercoupon_id: 'id', coupon_id: 'c', is_used: 0 }] }
        } else {
          assert.equal(fields.get('coupon_id'), 'c')
          data = { data: 'c' }
        }
      }
      return { data, headers: {}, status: 200, statusText: 'OK', config }
    },
  }
  const source = couponSource(profile, api, options)
  const result = await source.claims('account', ' A ', 2)
  assert.equal(result.rows[0].coupon_id, 'c')
  await assert.rejects(source.remove!('c', 'x'), /编号/)
  await assert.rejects(couponSource(branch, api, options).remove!('c', 'c'), /权限/)
  await source.remove!('c', 'c')
  assert.deepEqual(calls, ['/Admin/CouponRequest/readUserCoupon', '/Admin/CouponRequest/delMyCoupon'])
})
