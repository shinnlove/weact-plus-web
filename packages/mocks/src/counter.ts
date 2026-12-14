import type { Order, OrderLine, Sku } from '@weact/api'
import { createMockApi } from './engine'
import { sharedLedger } from './ledger'
import { visibleProducts } from './inventory'
import { fail } from './productRules'
import { orderDetail } from './orders'

export type CounterLine = Pick<OrderLine, 'productId' | 'skuId' | 'quantity' | 'unitPrice'>
export interface CounterReceipt {
  requestId: string
  visitor: 'A' | 'B'
  items: CounterLine[]
}
const visitors = { A: ['小川（样例）', '13900000001'], B: ['阿岚（样例）', '13900000002'] } as const
type Receipt = { key: string; fingerprint: string; id: string }

// 仅处理演示扫码。接口不接受付款码、用户身份、总价、门店或外部交易编号。
export async function counterPayment(storage: Storage, token: string, input: CounterReceipt) {
  const work = async () => {
    const actor = await createMockApi('admin', () => token, storage).me()
    if (
      actor.scope !== 'admin' ||
      actor.storeId !== 'cloud' ||
      !['office:payments', 'order:write', 'order:read', 'product:read'].every((p) =>
        actor.permissions.includes(p),
      )
    )
      fail(403, '当前账号没有收银权限')
    if (
      !/^demo-[0-9a-f-]{36}$/i.test(input.requestId) ||
      !['A', 'B'].includes(input.visitor) ||
      !Array.isArray(input.items) ||
      !input.items.length
    )
      fail(400, '请先选购商品并模拟扫码')
    const { snapshot, persist } = sharedLedger(storage)
    const db = snapshot() as ReturnType<typeof snapshot> & { counter?: Receipt[] }
    const fingerprint = JSON.stringify([
      input.visitor,
      input.items.map((line) => [line.productId, line.skuId, line.quantity, line.unitPrice]),
    ])
    const replay = db.counter?.find((r) => r.key === input.requestId)
    if (replay) {
      if (replay.fingerprint !== fingerprint) fail(409, '该演示付款码已使用，请重新模拟扫码')
      return orderDetail(db, actor, replay.id)
    }
    const products = visibleProducts(db, actor)
    const items: OrderLine[] = []
    const deductions = new Map<Sku, number>()
    let total = 0
    for (const line of input.items) {
      const product = products.find((row) => row.id === line.productId && row.active)
      const sku = product?.skus.find((row) => row.id === line.skuId)
      if (!product || !sku) fail(409, '商品已下架或规格已更改，请刷新核对')
      if (!Number.isSafeInteger(line.quantity) || line.quantity < 1) fail(400, '购买件数须为正整数')
      if (
        product.price !== line.unitPrice ||
        product.price <= 0 ||
        Math.round(product.price * 100) / 100 !== product.price
      )
        fail(409, '商品价格已变更，请重新选购')
      const quantity = (deductions.get(sku) ?? 0) + line.quantity
      if (!Number.isSafeInteger(quantity) || quantity > sku.stock)
        fail(409, product.name + ' ' + sku.color + ' ' + sku.size + ' 可用库存不足')
      deductions.set(sku, quantity)
      total += Math.round(product.price * 100) * line.quantity
      if (!Number.isSafeInteger(total)) fail(400, '收款金额超出范围')
      const previous = items.find((item) => item.productId === product.id && item.skuId === sku.id)
      if (previous) previous.quantity = quantity
      else
        items.push({
          productId: product.id,
          code: product.code,
          name: product.name,
          image: product.image,
          skuId: sku.id,
          color: sku.color,
          size: sku.size,
          unitPrice: product.price,
          quantity,
        })
    }
    const at = new Date().toISOString()
    const id = 'MP-' + input.requestId.slice(5)
    const [customer, phone] = visitors[input.visitor]
    const order: Order = {
      id,
      number: 'MP' + Date.now() + input.requestId.slice(-5).toUpperCase(),
      version: 1,
      storeId: actor.storeId,
      storeName: '云总店',
      createdAt: at,
      customer,
      receiver: customer,
      phone,
      address: '顾客到店刷卡自提',
      status: 'paid',
      accepted: false,
      items,
      subtotal: total / 100,
      freight: 0,
      adjustment: 0,
      payable: total / 100,
      paidAmount: total / 100,
      paymentMethod: '微信刷卡',
      remark: '',
      deliveryMethod: 'pickup',
      logistics: null,
      cancelReason: '',
      actions: [],
      history: [
        { at, operator: actor.name, message: '提交刷卡自提订单' },
        { at, operator: '演示收银台', message: '微信刷卡模拟收款成功' },
      ],
    }
    for (const [sku, count] of deductions) sku.stock -= count
    db.orders.unshift(order)
    db.counter ??= []
    db.counter.push({ key: input.requestId, fingerprint, id })
    persist(db)
    return orderDetail(db, actor, id)
  }
  return typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request('weact:mock-transaction', work)
    : work()
}
