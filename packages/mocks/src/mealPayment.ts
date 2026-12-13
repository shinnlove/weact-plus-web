import type { MealPayTicket, MealTrade } from '../../api/src/mealPayment'
import type { Ledger } from './fixtures'
import type { Guest, Round } from './meal'
import { sharedLedger } from './ledger'
import { fail } from './productRules'

export type MockWechatPayment = {
  attempt: number
  amountFen: number
  ticket: MealPayTicket
  state: MealTrade['trade_state']
}

export function paymentLocked(order: Pick<Round, 'wxPay'>) {
  return !!order.wxPay && !['CLOSED', 'REVOKED', 'PAYERROR'].includes(order.wxPay.state)
}

const unique = () => crypto.randomUUID().replaceAll('-', '')
const valid = /^[A-Za-z0-9_-]{1,32}$/
function issue(order: Round) {
  const amountFen = Math.round(order.total * 100)
  if (
    order.payMethod !== 2 ||
    order.isPayed ||
    (order.payIndeed ?? 0) !== 0 ||
    !Number.isSafeInteger(amountFen) ||
    amountFen <= 0
  )
    fail(409, '该餐单当前不可微信支付，请重新核对。')
  const previous = order.wxPay
  if (previous && paymentLocked(order)) {
    if (previous.amountFen !== amountFen || previous.state !== 'NOTPAY')
      fail(409, '请先确认原微信单的收款结果。')
    return previous.ticket
  }
  // WXPayRecordServiceImpl.reserveAttempt 首次网页支付沿用订单号，关单后再次付款须另取支付号。
  const ticket: MealPayTicket = {
    pay_id: previous ? unique() : order.orderId,
    appId: 'weact-cafe-demo',
    timeStamp: String(Math.floor(Date.now() / 1000)),
    nonceStr: unique(),
    package: 'prepay_id=demo-' + unique(),
    signType: 'RSA',
    paySign: 'mock-only-' + unique(),
  }
  order.wxPay = { ticket, amountFen, attempt: (previous?.attempt ?? 0) + 1, state: 'NOTPAY' }
  return ticket
}

// 仅供演示的微信支付桥。模拟渠道确认与餐单入账分开，关闭弹窗不代表原交易已关闭。
// 这一动作不属于微动 HTTP 接口，不能通过 H5 提交 trade_state 来改变订单。
export async function simulateMealBridge(ticket: MealPayTicket, storage: Storage = localStorage) {
  const receive = () => {
    const ledger = sharedLedger(storage)
    const db = ledger.snapshot()
    const order = db.meals?.orders.find(
      (o) => o.wxPay?.ticket.pay_id === ticket.pay_id && o.wxPay.ticket.paySign === ticket.paySign,
    )
    const attempt = order?.wxPay
    if (
      !order ||
      !attempt ||
      order.deleted ||
      order.isPayed ||
      order.payMethod !== 2 ||
      attempt.state !== 'NOTPAY' ||
      attempt.amountFen !== Math.round(order.total * 100) ||
      (Object.keys(attempt.ticket) as (keyof MealPayTicket)[]).some(
        (k) => attempt.ticket[k] !== ticket[k],
      )
    )
      fail(409, '本次模拟付款凭据无效或已处理，请核对原交易。')
    attempt.state = 'SUCCESS'
    ledger.persist(db)
  }
  if (typeof navigator !== 'undefined' && navigator.locks)
    await navigator.locks.request('weact:mock-transaction', async () => receive())
  else receive()
}

export function mealPaymentRequest(
  db: Ledger,
  actor: Guest,
  path: string,
  fields: URLSearchParams,
): MealTrade | MealPayTicket {
  const match = /^\/wechat\/cate\/pay\/([^/]+)(?:\/(JSAPI|close))?$/.exec(path)
  if (!match) fail(404, '未找到餐饮付款接口。')
  const [, orderId, action] = match
  if (!valid.test(orderId)) fail(400, '请核对餐单编号。')
  if (!actor.userId || !actor.tenantId) fail(403, '请使用本人的顾客账号核对餐单。')
  const order = db.meals?.orders.find(
    (o) =>
      o.orderId === orderId && o.userId === actor.userId && o.tenantId === actor.tenantId && !o.deleted,
  )
  if (!order) fail(404, '未找到餐单。')
  if (action === 'JSAPI') return issue(order)
  const current = order.wxPay
  const expected = fields.get('pay_id')
  if (
    !current ||
    (expected !== null && expected !== current.ticket.pay_id) ||
    (action === 'close' && expected === null && current.attempt !== 1)
  )
    fail(409, '请重新核对原支付号。')
  if (current.amountFen !== Math.round(order.total * 100)) fail(409, '支付金额待核对。')
  // 关单与渠道到账可能交错。只关未付单，成功则先按本人的原餐单核对入账。
  if (current.state === 'SUCCESS' && !order.isPayed) {
    if (order.payMethod !== 2 || (order.payIndeed ?? 0) !== 0) fail(409, '当前餐单收款状态待核对。')
    order.isPayed = true
    order.payIndeed = current.amountFen / 100
  } else if (action === 'close' && current.state === 'NOTPAY') current.state = 'CLOSED'
  return { order_id: orderId, pay_id: current.ticket.pay_id, trade_state: current.state }
}
