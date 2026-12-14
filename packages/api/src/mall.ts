import { scoreHistory, scoreMember } from './score'
import { directoryMall } from './directory'
import { tradeClient } from './trade'
import { feedbackMember } from './questions'
import type { GiftClaim, GiftReceipt, GiftWallet } from './gifts'
import axios, { type AxiosAdapter } from 'axios'
import type { CouponDiscount, CouponTicket, CouponWallet, RefundApplication } from './types'
import type { Address, Order, OrderLine, Product, Sku, Store } from './types'

import type {
  Redemption,
  RedemptionDraft,
  MallRedemptionAction,
  SupportThread,
  SupportDraft,
  SupportFollowup,
  Review,
  ReviewDraft,
  MallGuide,
  GuideSelection,
  MemberCenter,
  ProfileUpdate,
  DeliveryDraft,
  DeliveryUpdate,
  DeliveryAddress,
} from './types'
export type MallSku = Pick<Sku, 'id' | 'size' | 'color' | 'stock' | 'sortOrder'>
export type MallProduct = Pick<
  Product,
  | 'id'
  | 'code'
  | 'name'
  | 'category'
  | 'categoryOrder'
  | 'price'
  | 'image'
  | 'tags'
  | 'description'
  | 'categoryId'
  | 'originalPrice'
  | 'material'
  | 'sex'
  | 'unit'
> & {
  kind: 'apparel' | 'general'
  images: string[]
  content: NonNullable<Product['content']>
  postage: 'free' | 'template'
  delivery: 'both' | 'pickup'
  rewardPoints: number
  storeId: string
  skus: MallSku[]
}

export interface MallSelection {
  customerAddressId?: string
  receivePersonName?: string
  receiveMobile?: string
  /** 持券编号，不接受客户端指定抵扣金额。 */
  couponId?: string
  storeId: string
  guideId: string
  deliveryMethod: 'express' | 'pickup'
  items: { cartid?: string; productId: string; skuId: string; quantity: number }[]
}
export type MallCheckout = MallSelection &
  Address & {
    requestId: string
    payment: number
    province?: string
    buyerNote?: string
  }
export type MallOrderLine = Omit<OrderLine, 'commission'> & { rewardPoints: number }
export interface MallQuote {
  coupon?: CouponDiscount
  couponOptions?: { id: string; amount?: number; unavailable?: string }[]
  subtotal: number
  freight: number
  payable: number
  rewardPoints: number
  items: MallOrderLine[]
}
export type MallOrder = Pick<
  Order,
  | 'id'
  | 'number'
  | 'createdAt'
  | 'version'
  | 'storeId'
  | 'storeName'
  | 'deliveryMethod'
  | 'status'
  | 'accepted'
  | 'receiver'
  | 'phone'
  | 'address'
  | 'subtotal'
  | 'freight'
  | 'adjustment'
  | 'payable'
  | 'paidAmount'
  | 'paymentMethod'
  | 'logistics'
  | 'signedAt'
  | 'reviewed'
  | 'refund'
  | 'coupon'
> & {
  guideId: string
  guideName: string
  buyerNote: string
  rewardPoints: number
  items: MallOrderLine[]
}
export interface MallApi {
  stores(): Promise<Store[]>
  score: ReturnType<typeof scoreMember>
  redemptions(): Promise<Redemption[]>
  redeemPoints(data: RedemptionDraft): Promise<Redemption>
  actOnRedemption(id: string, data: MallRedemptionAction): Promise<Redemption>
  support(): Promise<SupportThread[]>
  askSupport(data: SupportDraft): Promise<SupportThread>
  followSupport(id: string, data: SupportFollowup): Promise<SupportThread>
  submitReview(id: string, data: ReviewDraft): Promise<Review[]>
  orderReviews(id: string): Promise<Review[]>
  productReviews(storeId: string, id: string): Promise<Review[]>
  guideReviews(storeId: string, id: string): Promise<Review[]>
  addresses(): Promise<DeliveryAddress[]>
  createAddress(data: DeliveryDraft): Promise<DeliveryAddress[]>
  updateAddress(id: string, data: DeliveryUpdate): Promise<DeliveryAddress[]>
  deleteAddress(id: string, version: number): Promise<DeliveryAddress[]>
  gifts(): Promise<GiftWallet>
  claimGift(id: string, data: GiftClaim): Promise<GiftReceipt>
  memberCenter(): Promise<MemberCenter>
  updateProfile(data: ProfileUpdate): Promise<MemberCenter>
  selectGuide(storeId: string, data: GuideSelection): Promise<MallGuide[]>
  guides(storeId: string): Promise<MallGuide[]>
  products(storeId: string): Promise<MallProduct[]>
  product(storeId: string, id: string): Promise<MallProduct>
  directory: ReturnType<typeof directoryMall>
  feedback: ReturnType<typeof feedbackMember>
  trade: ReturnType<typeof tradeClient>
  wallet(storeId: string): Promise<CouponWallet>
  claimCoupon(id: string, storeId: string): Promise<CouponTicket>
  applyRefund(id: string, data: RefundApplication): Promise<MallOrder>
  claimRefund(id: string, version: number): Promise<MallOrder>
  orders(): Promise<MallOrder[]>
  order(id: string): Promise<MallOrder>
  cancelOrder(id: string, version: number): Promise<MallOrder>
  mockPay(id: string, version: number): Promise<MallOrder>
  receive(id: string, version: number): Promise<MallOrder>
}

export function createMallClient(options: {
  token: () => string
  adapter?: AxiosAdapter
  baseURL?: string
  mock?: boolean
}): MallApi {
  const http = axios.create({
    baseURL: (options.baseURL || '').replace(/\/$/, '') + '/api/wemall',
    adapter: options.adapter,
    timeout: 15000,
  })
  http.interceptors.request.use((config) => {
    const token = options.token()
    if (token) config.headers.Authorization = 'Bearer ' + token
    return config
  })
  http.interceptors.response.use(
    (response) => response,
    (error) =>
      Promise.reject(
        Object.assign(new Error(error.response?.data?.message || '网络异常，请稍后再试'), {
          status: error.response?.status,
        }),
      ),
  )
  const get = async (path: string) => (await http.get(path)).data
  const post = async (path: string, data: unknown) => (await http.post(path, data)).data
  const store = (id: string) => '/stores/' + encodeURIComponent(id)
  const order = (id: string) => '/orders/' + encodeURIComponent(id)
  return {
    stores: () => get('/stores'),
    gifts: () => get('/gifts'),
    claimGift: (id, data) => post('/gifts/' + encodeURIComponent(id) + '/claim', data),
    memberCenter: () => get('/member-center'),
    updateProfile: async (data) => (await http.put('/profile', data)).data,
    score: scoreMember(options),
    redemptions: scoreHistory(options, false, () => get('/redemptions')),
    redeemPoints: (data) =>
      options.mock || options.adapter
        ? post('/redemptions', data)
        : Promise.reject(new Error('旧演示接口不可用，请通过积分商城提交')),
    actOnRedemption: (id, data) =>
      options.mock || options.adapter
        ? post('/redemptions/' + encodeURIComponent(id) + '/actions', data)
        : Promise.reject(new Error('旧兑换单操作仅限演示')),
    support: () => get('/support'),
    askSupport: (data) => post('/support', data),
    followSupport: (id, data) => post('/support/' + encodeURIComponent(id) + '/messages', data),
    submitReview: (id, data) => post(order(id) + '/reviews', data),
    orderReviews: (id) => get(order(id) + '/reviews'),
    productReviews: (storeId, id) =>
      get(store(storeId) + '/products/' + encodeURIComponent(id) + '/reviews'),
    guideReviews: (storeId, id) =>
      get(store(storeId) + '/guides/' + encodeURIComponent(id) + '/reviews'),
    addresses: () => get('/addresses'),
    createAddress: (data) => post('/addresses', data),
    updateAddress: async (id, data) =>
      (await http.put('/addresses/' + encodeURIComponent(id), data)).data,
    deleteAddress: (id, version) =>
      post('/addresses/' + encodeURIComponent(id) + '/delete', { version }),
    selectGuide: (id, data) => post(store(id) + '/guides/select', data),
    guides: (id) => get(store(id) + '/guides'),
    products: (id) => get(store(id) + '/products'),
    product: (storeId, id) => get(store(storeId) + '/products/' + encodeURIComponent(id)),
    directory: directoryMall(options),
    feedback: feedbackMember(options),
    trade: tradeClient(options),
    wallet: (storeId) => get(store(storeId) + '/coupons'),
    claimCoupon: (id, storeId) => post('/coupons/' + encodeURIComponent(id) + '/claim', { storeId }),
    applyRefund: (id, data) => post(order(id) + '/refund', data),
    claimRefund: (id, version) => post(order(id) + '/claim-refund', { version }),
    orders: () => get('/orders'),
    order: (id) => get(order(id)),
    cancelOrder: (id, version) => post(order(id) + '/cancel', { version }),
    mockPay: async (id, version) => {
      if (options.mock !== true) throw new Error('仅演示环境允许模拟支付')
      return post(order(id) + '/mock-pay', { version })
    },
    receive: (id, version) => post(order(id) + '/receive', { version }),
  }
}
