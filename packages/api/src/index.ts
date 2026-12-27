import axios, { type AxiosAdapter } from 'axios'
import type { MerchantApi, Scope } from './types'
export * from './types'
export * from './mall'
export * from './trade'
export * from './questions'
import { feedbackDesk } from './questions'
export * from './managedDishes'
export * from './catering'
export * from './branchCoupons'
import { branchCouponClient } from './branchCoupons'
export * from './branchMeals'
import { branchMealClient } from './branchMeals'
import { cateringClient } from './catering'
export * from './authority'
import { authorityClient } from './authority'
export * from './directory'
import { scoreAdmin, scoreHistory } from './score'
export * from './score'
import { scoreShelfClient } from './scoreShelf'
export * from './scoreShelf'
import { distributionClient } from './distribution'
export * from './distribution'
import { directoryAdmin } from './directory'
import { postageClient } from './trade'

export interface ClientOptions {
  token: () => string
  mock?: boolean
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
  const member = (id: string) => '/members/' + encodeURIComponent(id)
  const guide = (id: string) => '/guides/' + encodeURIComponent(id)
  const move = (id: string) => '/movements/' + encodeURIComponent(id)
  return {
    login: (username, password) => post('/login', { username, password }),
    me: () => get('/me'),
    logout: () => post('/logout'),
    catering: cateringClient(options),
    feedback: feedbackDesk(options),
    branchMeals: branchMealClient(options),
    branchCoupons: branchCouponClient(options),
    authority: authorityClient(options),
    scoreShelf: scoreShelfClient(options),
    score: scoreAdmin(options),
    distribution: distributionClient(options),
    directory: directoryAdmin(options),
    postage: postageClient(options),
    dashboard: () => get('/dashboard'),
    categories: () => get('/categories'),
    createCategory: (data) => post('/categories', data),
    updateCategory: async (id, data) =>
      (await http.put('/categories/' + encodeURIComponent(id), data)).data,
    deleteCategory: (id, data) => post('/categories/' + encodeURIComponent(id) + '/delete', data),
    products: () => get('/products'),
    recycledProducts: () => get('/products/recycled'),
    batchProducts: (data) => post('/products/batch', data),
    importProducts: (rows) => post('/products/import', { rows }),
    receiveStock: (id, data) => post(item(id) + '/receipts', data),
    erpProducts: (storeId) => get('/erp/' + encodeURIComponent(storeId) + '/products'),
    redemptions:
      scope === 'admin'
        ? scoreHistory(options, true, () => get('/redemptions'))
        : () => (options.mock || options.adapter ? get('/redemptions') : Promise.resolve([])),
    actOnRedemption: (id, data) =>
      options.mock || options.adapter
        ? post('/redemptions/' + encodeURIComponent(id) + '/actions', data)
        : Promise.reject(new Error('旧兑换单操作仅限演示')),
    support: () => get('/support'),
    actOnSupport: (id, data) => post('/support/' + encodeURIComponent(id) + '/actions', data),
    savedReplies: () => get('/support-replies'),
    createReply: (data) => post('/support-replies', data),
    updateReply: async (id, data) =>
      (await http.put('/support-replies/' + encodeURIComponent(id), data)).data,
    removeReply: async (id, version) => {
      await post('/support-replies/' + encodeURIComponent(id) + '/remove', { version })
    },
    reviews: () => get('/reviews'),
    replyReview: (id, data) => post('/reviews/' + encodeURIComponent(id) + '/reply', data),
    gifts: () => get('/gifts'),
    createGift: (data) => post('/gifts', data),
    stopGift: (id, version) => post('/gifts/' + encodeURIComponent(id) + '/stop', { version }),
    checkGift: (id, data) => post('/gift-claims/' + encodeURIComponent(id) + '/check', data),
    issueGift: (id, data) => post('/gift-claims/' + encodeURIComponent(id) + '/issue', data),
    members: () => get('/members'),
    member: (id) => get(member(id)),
    createMember: (data) => post('/members', data),
    updateMember: async (id, data) => (await http.put(member(id), data)).data,
    setMemberStatus: async (id, data) => (await http.patch(member(id) + '/status', data)).data,
    memberPoints: (id) => get(member(id) + '/points'),
    adjustPoints: (id, data) => post(member(id) + '/points', data),
    memberProgram: () => get('/member-program'),
    updateMemberProgram: async (data) => (await http.put('/member-program', data)).data,
    setExchangeRules: async (id, data) => (await http.put(item(id) + '/exchange-rules', data)).data,
    guides: () => get('/guides'),
    createGuide: (data) => post('/guides', data),
    updateGuide: async (id, data) => (await http.put(guide(id), data)).data,
    setGuideActive: async (id, data) => (await http.patch(guide(id) + '/status', data)).data,
    refunds: () => get('/refunds'),
    reviewRefund: (id, data) => post('/refunds/' + encodeURIComponent(id) + '/review', data),
    coupons: () => get('/coupons'),
    createCoupon: (data) => post('/coupons', data),
    stopCoupon: (id) => post('/coupons/' + encodeURIComponent(id) + '/stop'),
    // 旧版商品试算仅保留给历史演示回归，真实分店使用 branchCoupons。
    couponRecords: () =>
      options.mock || options.adapter
        ? get('/coupons/records')
        : Promise.reject(new Error('请使用分店核销记录接口')),
    checkCoupon: (data) =>
      options.mock || options.adapter
        ? post('/coupons/check', data)
        : Promise.reject(new Error('旧版试算仅供演示')),
    redeemCoupon: (data) =>
      options.mock || options.adapter
        ? post('/coupons/redeem', data)
        : Promise.reject(new Error('请使用分店核销接口')),
    carriers: () => get('/carriers'),
    updateCarriers: async (data) => (await http.put('/carriers', data)).data,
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
    reject: (id) => post(move(id) + '/reject'),
    cancel: (id) => post(move(id) + '/cancel'),
    reset: () => post('/reset'),
  }
}
export * from './merchantSettings'
