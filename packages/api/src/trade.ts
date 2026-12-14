import axios, { type AxiosAdapter } from 'axios'

interface CustomerAddress {
  deliveryinfo_id: string
  customer_id: string
  receive_person: string
  contact_number: string
  province: string
  city: string
  region: string
  receive_address: string
  default_selected: number
}
export interface CartRecord {
  cart_id: string
  product_id: string
  sku_id: string
  subbranch_id: string
  amount: number
  product_name: string
  product_color: string
  product_size: string
  current_price: number
  macro_path: string
}
export interface QuoteBody {
  items: { cartid: string; amount: number }[]
  deliveryType: 0 | 1
  customerAddressId?: string
  receivePersonName?: string
  receiveMobile?: string
  useCouponId?: string
}
export type ConfirmBody = QuoteBody & {
  payment: number
  requestId: string
  specialMark?: string
  payType: 2
}
export type Fees = { total_price: number; express_fee: number; pay_indeed: number }
export type Receipt = { order_id: string; oid: string; pay_indeed: number }
export type FeeLine = {
  detail_id: string
  designated_area: string
  first_fee: number
  added_fee: number
}
export type Mode = {
  mode_id: string
  mode_name: string
  mode_sort: number
  exp_company: string
  first_weight: number
  added_weight: number
  status: number
  remark: string
}
export interface WireOptions {
  baseURL?: string
  adapter?: AxiosAdapter
  token: () => string
  mock?: boolean
}
// Java uses the signed session cookie. Only the mock transport needs the simulated actor.
export function spring(
  opts: WireOptions,
  checkSession?: (session: {
    userId: string | null
    tenantId: string | null
    role: string | null
  }) => void,
) {
  const client = axios.create({
    baseURL: (opts.baseURL || '').replace(/\/$/, ''),
    adapter: opts.adapter,
    withCredentials: true,
    timeout: 15000,
    headers: { Accept: 'application/json' },
  })
  client.interceptors.request.use((c) => {
    if (opts.mock || opts.adapter) c.headers.Authorization = 'Bearer ' + opts.token()
    return c
  })
  client.interceptors.response.use(
    (response) => response,
    (error) =>
      !axios.isAxiosError(error)
        ? Promise.reject(error)
        : Promise.reject(
            Object.assign(
              new Error(
                error.response?.data?.errMsg ||
                  error.response?.data?.message ||
                  error.response?.data?.error ||
                  '请求失败，请刷新后重试',
              ),
              { status: error.response?.status },
            ),
          ),
  )
  async function request<T>(url: string, payload?: object, idempotencyKey?: string): Promise<T> {
    const headers: Record<string, string> = {}
    if (payload) {
      const session = (await client.get('/auth/status')).data
      if (session?.authenticated !== true)
        throw Object.assign(new Error('请先登录微动'), { status: 401 })
      if (!session.csrfToken)
        throw Object.assign(new Error('未取得本次访问的 CSRF 令牌，请刷新后重试'), { status: 403 })
      checkSession?.(session)
      headers['X-CSRF-Token'] = session.csrfToken
      if (idempotencyKey !== undefined) headers['Idempotency-Key'] = idempotencyKey
    }
    const response = payload ? await client.post(url, payload, { headers }) : await client.get(url)
    const data = response.data
    if (!data || typeof data !== 'object') throw new Error('未取得微动接口数据，请确认登录状态')
    if (data.errCode)
      throw Object.assign(new Error(data.errMsg || '操作失败'), { code: data.errCode, status: 409 })
    return data
  }
  return request
}
export function tradeClient(opts: WireOptions) {
  const request = spring(opts)
  const root = (store: string) => (store === 'online' ? '/Home' : '/WeMall')
  const send = async <T>(store: string, path: string, payload?: object) =>
    (await request<{ data: T }>(root(store) + path, payload)).data
  return {
    async delivery() {
      let offset = 0
      const rows: CustomerAddress[] = []
      while (true) {
        const page = await request<{
          nextstart: number
          totalcount: number
          data: { deliverylist: CustomerAddress[] }
        }>('/WeMall/CustomerCenter/queryDelivery', new URLSearchParams({ nextstart: String(offset) }))
        rows.push(...page.data.deliverylist)
        if (
          page.nextstart >= page.totalcount ||
          page.nextstart <= offset ||
          !page.data.deliverylist.length
        )
          break
        offset = page.nextstart
      }
      return rows.map((row) => ({
        id: row.deliveryinfo_id,
        receiver: row.receive_person,
        phone: row.contact_number,
        province: row.province,
        city: row.city,
        district: row.region,
        detail: row.receive_address,
        isDefault: row.default_selected === 1,
      }))
    },
    cart: (store: string) =>
      send<CartRecord[]>(
        store,
        '/Cart/cartView?sid=' + encodeURIComponent(store === 'online' ? '' : store),
      ),
    add: (store: string, pid: string, skuid: string, count: number) =>
      send<Pick<CartRecord, 'cart_id' | 'amount' | 'current_price' | 'product_name'>>(
        store,
        '/CartRequest/addCart',
        new URLSearchParams({ sid: store === 'online' ? '' : store, pid, skuid, count: String(count) }),
      ),
    update: (store: string, cid: string, amount: number) =>
      send<string>(
        store,
        '/CartRequest/updateCart',
        new URLSearchParams({ cid, amount: String(amount) }),
      ),
    remove: (store: string, cid: string) =>
      send<string>(store, '/CartRequest/deleteCart', new URLSearchParams({ cid })),
    quote: (store: string, body: QuoteBody) => send<Fees>(store, '/OrderRequest/quote', body),
    confirm: (store: string, body: ConfirmBody) =>
      send<Receipt>(
        store,
        '/OrderRequest/orderConfirm',
        store === 'online'
          ? new URLSearchParams({
              requestId: body.requestId,
              shoppingListJson: JSON.stringify(
                body.items.map(({ cartid, amount }) => ({ cartId: cartid, amount })),
              ),
              sendType: String(body.deliveryType),
              deliveryId: body.customerAddressId ?? '',
              payment: String(body.payment),
              payType: String(body.payType),
              specialMark: body.specialMark ?? '',
              useCouponId: body.useCouponId ?? '0',
              ...(body.deliveryType === 1
                ? {
                    receiveName: body.receivePersonName ?? '',
                    receiveCellphone: body.receiveMobile ?? '',
                  }
                : {}),
            })
          : body,
      ),
  }
}
export * from './express'
import type { DeliveryForm, MerchantEvent } from './express'
import type { MerchantOrderQuery, MerchantOrderPage } from './merchantOrderQuery'
export * from './merchantOrderQuery'

/** 与运费模板共同使用 Java 的 OrderManageRequest 控制器和会话。 */
export function merchantOrderClient(opts: WireOptions) {
  const request = spring(opts)
  const path = '/Admin/OrderManageRequest/'
  return {
    search: (query: MerchantOrderQuery, page = 1, rows = 10) =>
      request<MerchantOrderPage>(
        path + 'conditionSearchOrder',
        new URLSearchParams({ ...query, page: String(page), rows: String(rows) }),
      ),
    events: (oid: string, page = 1, rows = 10) =>
      request<{ rows: MerchantEvent[]; total: number }>(
        path + 'getOrderStatus',
        new URLSearchParams({ oid, page: String(page), rows: String(rows) }),
      ),
    negotiate: (nego: string) =>
      request<{ errCode: number; errMsg: string; data: string }>(
        path + 'negotiateCancelOrder',
        new URLSearchParams({ nego }),
      ),
    deliver: (data: DeliveryForm) =>
      request<{ errCode: number; errMsg: string; data: string }>(
        path + 'deliverConfirm',
        new URLSearchParams({ ...data }),
      ),
  }
}
export function postageClient(opts: WireOptions) {
  const request = spring(opts)
  const form = <T>(name: string, params: Record<string, string>) =>
    request<T>('/Admin/OrderManageRequest/' + name, new URLSearchParams(params))
  return {
    orders: merchantOrderClient(opts),
    search: (searchcondition: 'mode_name' | 'exp_company', searchcontent: string, page = 1) =>
      form<{ rows: Mode[]; total: number }>('searchMode', {
        searchcondition,
        searchcontent,
        page: String(page),
        rows: '20',
      }),
    deleteDetail: (delid: string) => form('deleteDetail', { delid }),
    list: (page = 1) =>
      form<{ rows: Mode[]; total: number }>('read', { page: String(page), rows: '20' }),
    details: async (mid: string) =>
      (await form<{ data: { detaillist: FeeLine[] } }>('getModeDetail', { mid })).data.detaillist,
    save: (m: Mode, lines: FeeLine[]) =>
      form<{ mode_id: string }>(m.mode_id ? 'editPostageModeCfm' : 'addPostageModeCfm', {
        ...(m.mode_id ? { mid: m.mode_id } : {}),
        mna: m.mode_name,
        cuc: m.exp_company,
        fwe: String(m.first_weight),
        awe: String(m.added_weight),
        status: String(m.status),
        mso: String(m.mode_sort),
        mre: m.remark,
        vallist: lines.map((l) => l.designated_area).join('|'),
        deflist: lines.map((l) => l.first_fee).join('|'),
        inclist: lines.map((l) => l.added_fee).join('|'),
        detailidlist: lines.map((l) => l.detail_id).join('|'),
      }),
    toggle: (rowdata: string, on: boolean) => form('changeStatus', { rowdata, type: on ? 'on' : 'off' }),
    remove: (rowdata: string) => form('delPostageMode', { rowdata }),
  }
}
