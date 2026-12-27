import test from 'node:test'
import assert from 'node:assert/strict'
import { scoreAdmin, scoreHistory, type ScoreOrder } from '@weact/api'
import { memberCenter, pointHistory } from '../apps/wemall/src/live/member'

const reader =
  (respond: (url: string) => unknown) =>
  async <T>(url: string) =>
    respond(url) as T

test('仅授权积分商品时能读规则和库存，无普通商品请求及写入', async () => {
  const client = scoreAdmin({
    token: () => '',
    adapter: async (config) => {
      assert.equal(config.method, 'get')
      const url = new URL(config.url!, 'https://example.test')
      let data
      if (url.pathname === '/Admin/ScoreProductManageRequest/getScoreProductStorage') {
        assert.equal(url.searchParams.get('pid'), 'p1')
        data = {
          data: { skulist: [], scorearealist: [{ member_level: 1, score_amount: 90, is_use: 1 }] },
        }
      } else {
        assert.ok(
          [
            '/Admin/ScoreProductManageRequest/getAllProduct',
            '/Admin/ScoreExchangeRequest/getScoreExchangeProduct',
          ].includes(url.pathname),
        )
        data = { total: 1, rows: [{ product_id: 'p1', product_name: '茶杯', score_onshelf: 1 }] }
      }
      return { data, status: 200, statusText: 'OK', headers: {}, config }
    },
  })
  const result = await client.catalog(false)
  assert.equal(result.length, 1)
  assert.equal(result[0].exchangeRules?.[0].points, 90)
})
const changes = Array.from({ length: 21 }, (_, i) => ({
  score_id: 's' + i,
  change_time: i ? 1730000030 - i : -1,
  change_amount: i === 0 ? 160 : i === 1 ? -160 : 2,
  change_reason: ['取消积分兑换 test-id', '积分商城兑换 test-id'][i] || '签到',
}))

test('可用余额独立于流水净额，分十行翻页，兑换和取消均可回到同一订单', async () => {
  const offsets: number[] = []
  const request = reader((url) => {
    if (url === '/Home/MemberHandle/summary')
      return {
        customer: { customer_id: 'c1', total_score: 338, member_level: 1 },
        levels: [{ level: 1, level_name: '银卡' }],
        memberinfo: [{ show_right: 1, member_right: '积分兑换', show_coupon: 0, member_coupon: '隐藏' }],
      }
    const match = /^\/Home\/MemberHandle\/customerScoreRecord\?offset=(\d+)$/.exec(url)
    assert.ok(match)
    const offset = Number(match[1])
    offsets.push(offset)
    return { sumScore: 38, scorelist: changes.slice(offset, offset + 10) }
  })
  const center = await memberCenter({ request })
  assert.equal(center.member.points, 338)
  assert.equal(center.member.levelName, '银卡')
  assert.equal(center.program.benefits, '积分兑换')
  assert.equal(offsets.length, 0)
  let page = await pointHistory(request)
  while (page.more) page = await pointHistory(request, page)
  assert.deepEqual(offsets, [0, 10, 20])
  assert.equal(page.entries.length, 21)
  assert.equal(page.sumScore, 38)
  assert.equal(page.entries[0].at, '')
  assert.equal(page.entries[0].balance, undefined)
  assert.deepEqual(
    page.entries.slice(0, 2).map((e) => [e.type, e.delta, e.orderNumber]),
    [
      ['return', 160, 'test-id'],
      ['redeem', -160, 'test-id'],
    ],
  )
})
test('净额变化或重复流水拒绝混入旧页，整十条以空页收尾', async () => {
  const first = reader(() => ({ sumScore: 0, scorelist: changes.slice(0, 10) }))
  const page = await pointHistory(first)
  await assert.rejects(() => pointHistory(first, page), /明细已变化/)
  await assert.rejects(
    () =>
      pointHistory(
        reader(() => ({ sumScore: 1, scorelist: [] })),
        page,
      ),
    /积分已变动/,
  )
  const last = await pointHistory(
    reader(() => ({ sumScore: 0, scorelist: [] })),
    page,
  )
  assert.equal(last.more, false)
  assert.equal(last.entries.length, 10)
})
function order(i: number): ScoreOrder {
  const oid = 'id-' + i
  return {
    order_id: oid,
    visual_number: 'number-' + i,
    order_time: 1730000010 - i,
    score_pay: 160,
    logistics_method: 1,
    normal_status: i === 0 ? -1 : 1,
    cancel_reason: i === 0 ? '无需兑换' : undefined,
    tracking_number: null,
    receive_person: '',
    receive_tel: '',
    receive_address: '',
    items: Array.from({ length: i === 1 ? 2 : i === 2 ? 0 : 1 }, (_, j) => ({
      order_id: oid,
      product_id: 'p' + j,
      product_name: '商品' + j,
      pro_color: '黑',
      pro_size: 'M',
      amount: i === 1 ? 1 : 2,
      unit_score: 80,
    })),
  }
}
test('顾客兑换单完整读取 30+1 行，保留取消原因、历史多件单及缺失明细单', async () => {
  const offsets: number[] = []
  const rows = Array.from({ length: 31 }, (_, i) => order(i))
  const read = scoreHistory(
    {
      token: () => '',
      adapter: async (config) => {
        const m = /^\/Home\/ExchangeOrder\/myOrder\?nextstart=(\d+)$/.exec(config.url!)
        assert.ok(m)
        const offset = Number(m[1])
        offsets.push(offset)
        return {
          data: { errCode: 0, data: rows.slice(offset, offset + 30) },
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        }
      },
    },
    false,
    async () => [],
  )
  const results = await read()
  assert.deepEqual(offsets, [0, 30])
  assert.equal(results.length, 31)
  assert.equal(results[0].status, 'cancelled')
  assert.equal(results[0].reason, '无需兑换')
  assert.equal(results[0].canCancel, false)
  assert.equal(results[1].scoreLines?.length, 2)
  assert.equal(results[1].canCancel, false)
  assert.equal(results[2].canCancel, false)
  assert.equal(results[30].visualNumber, 'number-30')
  assert.equal(results[30].canCancel, true)
})
