import axios, { type AxiosAdapter } from 'axios'
import type { MerchantApi, Scope } from './types'
export * from './types'
export * from './mall'

export interface ClientOptions {
  token: () => string
  expired: () => void
  adapter?: AxiosAdapter
  baseURL?: string
}

/** Both mock transports and Spring use this same HTTP contract. */
export function createClient(scope: Scope, options: ClientOptions): MerchantApi {
  const http = axios.create({
    baseURL: (options.baseURL || '').replace(/\/$/, '') + '/api/' + scope,
    adapter: options.adapter,
    timeout: 15000,
  })
  http.interceptors.request.use((config) => {
    const token = options.token()
    if (token && config.url !== '/login') config.headers.Authorization = 'Bearer ' + token
    return config
  })
  http.interceptors.response.use(
    (response) => response,
    (error) => {
      if (error.response?.status === 401 && error.config?.url !== '/login') options.expired()
      const reason = error.response?.data?.message || '网络异常，请稍后再试'
      return Promise.reject(new Error(reason))
    },
  )
  const get = async (path: string) => (await http.get(path)).data
  const post = async (path: string, data?: unknown) => (await http.post(path, data)).data
  const item = (id: string) => '/products/' + encodeURIComponent(id)
  const order = (id: string) => '/orders/' + encodeURIComponent(id)
  const move = (id: string) => '/movements/' + encodeURIComponent(id)
  return {
    login: (username, password) => post('/login', { username, password }),
    me: () => get('/me'),
    logout: () => post('/logout'),
    dashboard: () => get('/dashboard'),
    products: () => get('/products'),
    recycledProducts: () => get('/products/recycled'),
    batchProducts: (data) => post('/products/batch', data),
    importProducts: (rows) => post('/products/import', { rows }),
    receiveStock: (id, data) => post(item(id) + '/receipts', data),
    erpProducts: (storeId) => get('/erp/' + encodeURIComponent(storeId) + '/products'),
    refunds: () => get('/refunds'),
    reviewRefund: (id, data) => post('/refunds/' + encodeURIComponent(id) + '/review', data),
    coupons: () => get('/coupons'),
    createCoupon: (data) => post('/coupons', data),
    stopCoupon: (id) => post('/coupons/' + encodeURIComponent(id) + '/stop'),
    couponRecords: () => get('/coupons/records'),
    checkCoupon: (data) => post('/coupons/check', data),
    redeemCoupon: (data) => post('/coupons/redeem', data),
    orders: () => get('/orders'),
    order: (id) => get(order(id)),
    acceptOrders: (items) => post('/orders/accept', { items }),
    actOnOrder: (id, data) => post(order(id) + '/actions', data),
    createProduct: (data) => post('/products', data),
    updateProduct: async (id, data) => (await http.put(item(id), data)).data,
    setActive: async (id, active) => (await http.patch(item(id) + '/active', { active })).data,
    authorize: async (id, storeIds) => (await http.put(item(id) + '/authorization', { storeIds })).data,
    stores: () => get('/stores'),
    movements: () => get('/movements'),
    move: (data) => post('/movements', data),
    receive: (id) => post(move(id) + '/receive'),
    cancel: (id) => post(move(id) + '/cancel'),
    reset: () => post('/reset'),
  }
}
