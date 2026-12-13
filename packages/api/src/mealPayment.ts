import axios from 'axios'
import { spring, type WireOptions } from './trade'
import type { MealSession } from './catering'

export interface MealPayTicket {
  pay_id: string
  appId: string
  timeStamp: string
  nonceStr: string
  package: string
  signType: 'RSA'
  paySign: string
}

export interface MealTrade {
  order_id: string
  pay_id: string
  trade_state:
    | 'NOTPAY'
    | 'USERPAYING'
    | 'ACCEPT'
    | 'PENDING'
    | 'SUCCESS'
    | 'CLOSED'
    | 'REVOKED'
    | 'PAYERROR'
    | 'REFUND'
}

const idPattern = /^[A-Za-z0-9_-]{1,32}$/
function path(orderId: string) {
  if (!idPattern.test(orderId)) throw new Error('请核对原餐单编号。')
  return '/wechat/cate/pay/' + encodeURIComponent(orderId)
}
function verify(orderId: string, expected: string | undefined, trade: MealTrade) {
  if (
    trade.order_id !== orderId ||
    !trade.pay_id ||
    !idPattern.test(trade.pay_id) ||
    (expected !== undefined && expected !== trade.pay_id)
  )
    throw new Error('餐单或商户单号已变化，请刷新后核对。')
  return trade
}

export function mealPaymentClient(
  options: WireOptions,
  checkGuest: NonNullable<Parameters<typeof spring>[1]>,
) {
  const request = spring(options, checkGuest)
  return {
    // weact-wechat-pay.js 发空体 POST，身份从会话取得。绝不传入页面金额或付款人。
    async jsapi(orderId: string): Promise<MealPayTicket> {
      const url = path(orderId) + '/JSAPI'
      const session = await request<MealSession>('/auth/status')
      if (!session.authenticated || session.role !== 'CUSTOMER' || !session.csrfToken)
        throw new Error('请先登录顾客账号。')
      checkGuest(session)
      const { data } = await axios.post<MealPayTicket>(url, undefined, {
        baseURL: options.baseURL,
        adapter: options.adapter,
        withCredentials: true,
        timeout: 15000,
        headers: {
          Accept: 'application/json',
          'Content-Type': false,
          'X-CSRF-Token': session.csrfToken,
          ...(options.mock || options.adapter ? { Authorization: 'Bearer ' + options.token() } : {}),
        },
      })
      if (
        !data?.pay_id ||
        !idPattern.test(data.pay_id) ||
        !data.appId ||
        !data.nonceStr ||
        !data.paySign ||
        typeof data.timeStamp !== 'string' ||
        !/^\d+$/.test(data.timeStamp) ||
        data.signType !== 'RSA' ||
        !/^prepay_id=\S+$/.test(data.package)
      )
        throw new Error('未取得完整的微信付款凭据，请先查询原单。')
      return data
    },
    async query(orderId: string, payId?: string) {
      const query = payId === undefined ? '' : '?' + new URLSearchParams({ pay_id: payId })
      return verify(orderId, payId, await request<MealTrade>(path(orderId) + query))
    },
    async close(orderId: string, payId: string) {
      if (!idPattern.test(payId)) throw new Error('请先查询原微信商户单号。')
      return verify(
        orderId,
        payId,
        await request<MealTrade>(path(orderId) + '/close', new URLSearchParams({ pay_id: payId })),
      )
    },
  }
}
