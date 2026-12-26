import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createCustomerBenefits,
  merchantAfterSales,
  branchAfterSales,
} from '../packages/api/src/liveRefunds'
import type { WireOptions } from '../packages/api/src/trade'
import type { MallOrder } from '../packages/api/src/mall'

function wire(role: string, reply: (url: string, params: URLSearchParams) => unknown): WireOptions {
  return {
    token: () => '',
    adapter: async (config) => {
      const session = config.url === '/auth/status'
      if (config.method === 'post') assert.equal(config.headers.get('X-CSRF-Token'), 'token')
      const data = session
        ? { authenticated: true, userId: 'u', tenantId: 'e', csrfToken: 'token', role }
        : reply(config.url || '', new URLSearchParams(config.data))
      return { data, headers: {}, status: 200, statusText: 'OK', config }
    },
  }
}

test('审核传递本轮单号，已交付退清须确认实物，预占不当作退款成功', async () => {
  const balance = {
    reviewNo: 'fresh',
    requiresReceipt: true,
    refunded: 0,
    pending: 0,
    remaining: 9.99,
    retryAmount: 0,
    reminded: false,
    differenceAllowed: false,
  }
  const calls: string[] = []
  const client = merchantAfterSales(
    wire('MERCHANT', (url, fields) => {
      calls.push(url)
      if (url.endsWith('/reviewRefund')) return { errCode: 0, data: balance }
      assert.equal(fields.get('reviewNo'), 'fresh')
      if (url.endsWith('/agreeRefund')) {
        assert.equal(fields.get('received'), 'true')
        return { errCode: 0, data: { status: 'PROCESSING', out_refund_no: 'fresh' } }
      }
      assert.equal(fields.get('rejectid'), 'o')
      assert.equal(fields.get('refundreason'), '拒绝原因')
      return { errCode: 0, data: 'o' }
    }),
  )
  const review = await client.review('o')
  await assert.rejects(client.approve('o', review, '9.99', false), /验收/)
  await assert.rejects(client.approve('o', review, '10', true), /余额/)
  await assert.rejects(client.approve('o', review, '3.201', true), /余额/)
  assert.equal((await client.approve('o', review, '9.99', true)).status, 'PROCESSING')
  await client.reject('o', review.reviewNo, ' 拒绝原因 ')
  assert.equal(calls.length, 3)
})

test('顾客锁券不可展示券码，申请及催办后都重读本人的订单', async () => {
  const reads: string[] = []
  const calls: string[] = []
  const opts = wire('CUSTOMER', (url, fields) => {
    calls.push(url)
    if (url.endsWith('/wallet')) {
      assert.equal(fields.get('sid'), 's')
      return {
        errCode: 0,
        data: [
          {
            campaignId: 'c',
            ticketId: 't',
            storeId: 's',
            ticketState: 'locked',
            code: 'ignore',
            pin: 'ignore',
            name: '券',
            kind: 1,
            channel: 3,
            faceValue: 10,
            minimum: 99,
            startsAt: 1,
            endsAt: 1000,
          },
        ],
      }
    }
    if (url.endsWith('/getCouponConfirm')) return { errCode: 0, data: 't' }
    assert.equal(fields.get('oid'), 'o')
    return { errCode: 0, data: 'o' }
  })
  const shop = createCustomerBenefits(opts, 'WeMall', 'e', async (id) => {
    reads.push(id)
    return { id } as MallOrder
  })
  assert.equal((await shop.claimCoupon('c', 's')).pin, undefined)
  await shop.applyRefund('o', { version: 1, reason: '退货' })
  await shop.claimRefund('o', 1)
  assert.deepEqual(reads, ['o', 'o'])
  assert.equal(calls.at(-1), '/WeMall/OrderRequest/remindRefund')
  const switched = createCustomerBenefits(opts, 'WeMall', 'other', async () => assert.fail())
  await assert.rejects(switched.wallet('s'), /企业/)
})

test('分店只能读取本店售后，商家审批接口拒绝分店会话', async () => {
  const branch = wire('BRANCH', (url) => {
    assert.ok(url.startsWith('/Subbranch/ProOrder/'))
    return {
      data: [
        { order_id: 'one', refund_status: 1 },
        { order_id: 'two', refund_status: 0 },
      ],
    }
  })
  assert.deepEqual(
    (await branchAfterSales(branch).list(1)).rows.map((x) => x.order_id),
    ['one'],
  )
  await assert.rejects(merchantAfterSales(branch).review('one'), /身份/)
})

test('订单页进入售后时，按当前企业定位并检查分店归属', async () => {
  const merchant = wire('MERCHANT', (url, form) => {
    assert.ok(url.endsWith('/getSuccessRefundOrder'))
    assert.equal(form.get('onum'), 'exact-order')
    assert.equal(form.get('outcome'), '4')
    return { total: 1, rows: [{ order_id: 'exact-order', refund_status: 4 }] }
  })
  const result = await merchantAfterSales(merchant, 'e').list(4, 1, 'exact-order')
  assert.equal(result.rows[0]?.order_id, 'exact-order')
  await assert.rejects(merchantAfterSales(merchant, 'other').list(4, 1), /企业/)
  const branch = wire('BRANCH', () => ({
    data: { order: { order_id: 'exact-order', subbranch_id: 'old-branch' } },
  }))
  await assert.rejects(branchAfterSales(branch, 'other-branch').detail('exact-order'), /分店/)
})
