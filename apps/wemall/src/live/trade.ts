import type { ConfirmBody, DeliveryAddress, DeliveryDraft, MallApi, Receipt } from '@weact/api'
import type { ShopContext } from './context'

interface Delivery {
  deliveryinfo_id: string
  receive_person: string
  contact_number: string
  province: string
  city: string
  region: string
  receive_address: string
  default_selected: number
}

export function homeConfirm(body: ConfirmBody) {
  return new URLSearchParams({
    requestId: body.requestId,
    shoppingListJson: JSON.stringify(
      body.items.map(({ cartid, amount, ...direct }) => ({
        cartId: cartid,
        amount,
        ...(cartid === '-1' ? direct : {}),
      })),
    ),
    sendType: String(body.deliveryType),
    deliveryId: body.customerAddressId ?? '',
    payment: String(body.payment),
    payType: String(body.payType),
    specialMark: body.specialMark || '',
    useCouponId: body.useCouponId || '0',
    ...(body.deliveryType === 1
      ? { receiveName: body.receivePersonName || '', receiveCellphone: body.receiveMobile || '' }
      : {}),
  })
}
export function liveTrade(
  ctx: ShopContext,
): Pick<MallApi, 'trade' | 'addresses' | 'createAddress' | 'updateAddress' | 'deleteAddress'> {
  const { request, mall, sid } = ctx
  const read = async <T>(path: string, payload?: object) =>
    (await request<{ data: T }>('/' + mall + '/' + path, payload)).data
  const addresses = async (): Promise<DeliveryAddress[]> => {
    const records = await read<Delivery[]>('CustomerCenter/deliveryInfo')
    return records.map((row) => ({
      id: row.deliveryinfo_id,
      receiver: row.receive_person ?? '',
      phone: row.contact_number ?? '',
      province: row.province ?? '',
      city: row.city ?? '',
      district: row.region ?? '',
      detail: row.receive_address ?? '',
      isDefault: row.default_selected === 1,
      version: 0,
    }))
  }
  const uncertain = () => Object.assign(Error('地址已提交，请重新加载后核对结果'), { status: 409 })
  const save = async (input: DeliveryDraft, id?: string) => {
    const d = { ...input }
    const savedId = await read<string>('CustomerRequest/' + (id ? 'edit' : 'add') + 'DeliveryInfo', {
      deliveryinfo_id: id,
      receive_person: d.receiver,
      contact_number: d.phone,
      province: d.province,
      city: d.city,
      region: d.district,
      receive_address: d.detail,
      default_selected: d.isDefault,
    })
    const rows = await addresses().catch(() => {
      throw uncertain()
    })
    const saved = rows.find((row) => row.id === savedId)
    if (
      !savedId ||
      (id && savedId !== id) ||
      !saved ||
      saved.isDefault !== d.isDefault ||
      saved.receiver !== d.receiver ||
      saved.phone !== d.phone ||
      saved.province !== d.province ||
      saved.city !== d.city ||
      saved.district !== d.district ||
      saved.detail !== d.detail
    )
      throw uncertain()
    return rows
  }
  return {
    addresses,
    createAddress: (d) => save(d),
    updateAddress: (id, d) => save(d, id),
    async deleteAddress(id) {
      const removed = await read<string>(
        'CustomerRequest/deleteDeliveryInfo',
        new URLSearchParams({ deliveryinfo_id: id }),
      )
      const rows = await addresses().catch(() => {
        throw uncertain()
      })
      if (removed !== id || rows.some((row) => row.id === id)) throw uncertain()
      return rows
    },
    trade: {
      delivery: addresses,
      cart: () => read('Cart/cartView?' + new URLSearchParams({ sid })),
      add: (_, pid, skuid, count) =>
        read('CartRequest/addCart', new URLSearchParams({ sid, pid, skuid, count: String(count) })),
      update: (_, cid, amount) =>
        read('CartRequest/updateCart', new URLSearchParams({ sid, cid, amount: String(amount) })),
      remove: (_, cid) => read('CartRequest/deleteCart', new URLSearchParams({ sid, cid })),
      quote: (_, body) => read('OrderRequest/quote', body),
      async confirm(_, body) {
        const receipt = await read<Receipt>(
          'OrderRequest/orderConfirm',
          mall === 'Home' ? homeConfirm(body) : body,
        )
        if (!receipt?.order_id && !receipt?.oid) throw Error('未取得订单编号，请先到我的订单核对结果')
        return { ...receipt, order_id: receipt.order_id || receipt.oid }
      },
    },
  }
}
