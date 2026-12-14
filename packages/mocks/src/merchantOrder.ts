import { carriers, type MerchantEvent, type Profile } from '@weact/api'
import type { Ledger } from './fixtures'
import { actOnOrder, findOrder } from './orders'
import { fail } from './productRules'
const chinaTime = (at: string) => new Date(at).toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' })
const normalLabels: Record<number, string> = {
  [-1]: '顾客付款不及时，交易取消',
  0: '待付款',
  1: '等待卖家发货',
  2: '等待买家收货',
  3: '交易成功，待评价',
  4: '交易成功，已评价',
}
const refundLabels: Record<number, string> = {
  1: '退款申请待处理',
  2: '退款成功，交易关闭',
  3: '拒绝退款协商中',
  5: '交易关闭',
}

// 旧版演示账本只保存了动作文字。只依据已知事件还原展示状态，绝不用它决定可执行动作。
export function merchantEvents(db: Ledger, actor: Profile, f: Record<string, string>) {
  if (actor.scope !== 'admin' || !actor.permissions.includes('order:read'))
    fail(403, '仅限本企业订单查看账号')
  if (!f.oid) fail(400, '缺少订单编号')
  const page = Number(f.page ?? 1),
    count = Number(f.rows ?? 10)
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isInteger(count) || count < 1 || count > 500)
    fail(400, '分页参数不正确')
  const order = db.orders.find((o) => o.id === f.oid)
  if (!order) return { total: 0, rows: [] }
  let normal = 0,
    refund = 0
  const events = order.history
    .map<MerchantEvent>(({ at, operator, message }, i) => {
      if (/^(微信支付收款成功|支付宝收款成功|微信刷卡模拟收款成功|模拟支付成功)/.test(message))
        normal = 1
      if (/^(交付|确认发货|商家确认顾客已到店自提)/.test(message)) {
        normal = 2
        refund = 0
      }
      if (message.startsWith('确认收货')) {
        normal = 3
        refund = 0
      }
      if (message === '已提交订单评价') normal = 4
      if (message.startsWith('超过付款时间')) normal = -1
      if (message.startsWith('关闭未付款订单')) refund = 5
      if (/^(顾客申请更换尺码|申请退款|已提交退款审核)/.test(message)) refund = 1
      if (message.startsWith('拒绝退款')) refund = 3
      if (/^(历史退款已完成|商家同意整单撤销|商家超时未响应)/.test(message)) refund = 2
      return {
        record_id: order.id + '-' + i,
        order_id: order.id,
        add_time: chinaTime(at),
        remark: operator + ' · ' + message,
        is_read: 0,
        status_flag: refund ? 1 : 0,
        normal_status: normal,
        refund_status: refund,
        status_text: (refund ? refundLabels[refund] : normalLabels[normal]) ?? '未知状态',
      }
    })
    .reverse()
  return { total: events.length, rows: events.slice((page - 1) * count, page * count) }
}

export function manifest(db: Ledger, actor: Profile, f: Record<string, string>) {
  if (actor.scope !== 'admin' || !actor.permissions.includes('order:write'))
    fail(403, '仅限授权商家发货')
  const reject = (errCode: number, errMsg: string) => ({ errCode, errMsg, data: [] })
  const order = db.orders.find((o) => o.id === f.eo)
  if (!order) return reject(10003, '订单不存在')
  if (!f.en?.trim() || f.en.length > 50) return reject(10002, '请填写正确的运单号')
  if (!f.cc?.trim() || f.cc.length > 100) return reject(10002, '请填写快递公司')
  const edit = f.eflag === '1'
  if (
    edit &&
    (!order.logistics || !f.ei || f.ei !== (order.logistics.expressId ?? 'DEMO-EXP-' + order.id))
  )
    return reject(10002, '原快递记录不存在')
  if (!edit) {
    if (order.status !== 'paid' || !order.accepted || order.deliveryMethod !== 'express')
      return reject(10003, '订单已发货或状态已变更')
    if (f.rn !== order.receiver || f.rt !== order.phone || f.ra !== order.address)
      return reject(10003, '收件信息已变更，请刷新核对')
    if (!/^\d+(\.\d{1,2})?$/.test(f.ef) || Number(f.ef) !== order.freight)
      return reject(10002, '请核对订单原运费')
  }
  let shippedAt: string | undefined
  if (f.st) {
    const at = new Date(f.st.replace(' ', 'T') + '+08:00')
    if (!Number.isFinite(at.valueOf()) || chinaTime(at.toISOString()) !== f.st)
      return reject(10002, '发货时间格式有误')
    shippedAt = at.toISOString()
  }
  const coded = Object.hasOwn(carriers, f.cc)
  try {
    const current = findOrder(db, actor, f.eo)
    actOnOrder(db, actor, f.eo, {
      version: current.version,
      type: edit ? 'logistics' : 'ship',
      carrier: coded ? carriers[f.cc] : f.cc,
      carrierCode: coded ? f.cc : undefined,
      trackingNo: f.en,
      senderAddress: f.ea,
      shippingNote: f.er,
      shippedAt,
    })
    return { errCode: 0, errMsg: 'ok', data: f.eo }
  } catch (e) {
    if (e instanceof Error) return reject(10002, e.message)
    throw e
  }
}
