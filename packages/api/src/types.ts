import type {
  Member,
  MemberDraft,
  MemberUpdate,
  MemberStatus,
  MemberProgram,
  BranchMember,
  PointsAdjustment,
  PointsEntry,
} from './members'
import type { Guide, GuideDraft, GuideEdit, GuideStatus } from './guides'
import type { SupportThread, SupportAction, SavedReply, ReplyDraft } from './support'
export * from './support'
import type { Redemption, RedemptionAction, MerchantReview, ReviewReply } from './aftercare'
export type * from './aftercare'
import type {
  GiftBoard,
  GiftCampaign,
  GiftDraft,
  GiftCheck,
  GiftIssue,
  GiftRecord,
  VerifiedGift,
} from './gifts'
export type * from './gifts'
export type * from './members'
export type * from './guides'
export type * from './addresses'
import type { CarrierSettings, Order, OrderAction } from './orders'
export type * from './orders'
import type {
  CouponCampaign,
  CouponDraft,
  CouponRecord,
  CouponCheck,
  CouponPreview,
  CouponRedeem,
} from './coupons'
import type { RefundReview } from './refunds'
export type * from './coupons'
export type * from './refunds'

export type Scope = 'admin' | 'subbranch'
export type Account = { username: string; password: string; label: string; plan: string }
export type Menu = { key: string; title: string; icon?: string; path?: string; children?: Menu[] }
export interface Profile {
  scope: Scope
  username: string
  name: string
  role: string
  brand: string
  storeId: string
  storeName: string
  plan: string
  menus: Menu[]
  permissions: string[]
}
export interface Session {
  token: string
  profile: Profile
}
export interface StockReceipt {
  storeId: 'cloud' | 'online'
  skuId: string
  quantity: number
  expectedStock: number
  reason: string
}
export type Sku = {
  lastReceipt?: { at: string; operator: string; reason: string; quantity: number }
  receipts?: NonNullable<Sku['lastReceipt']>[]
  id: string
  barcode?: string
  sortOrder?: number
  /** 当前库存点的已售量，只读，由订单明细计算。 */
  sold?: number
  color: string
  size: string
  stock: number
  transit: number
}
export type Store = { id: string; name: string; region: string }
export type ProductTag = 'feature' | 'preferential' | 'new'

/** 保留原服装模板的 12 个字段。货号与条码全程按字符串处理。 */
export interface ImportRow {
  code: string
  name: string
  sex: '男' | '女' | '通用'
  material: string
  weight: number
  originalPrice: number
  price: number
  color: string
  size: string
  stock: number
  barcode: string
  unit: string
}
export type ProductBatch = { ids: string[] } & (
  | { type: 'tag'; tag: ProductTag; enabled: boolean }
  | { type: 'active'; active: boolean }
  | { type: 'assign'; categoryId: string }
  | { type: 'warning'; threshold: number }
  | { type: 'recycle' | 'restore' }
)
import type { Category, CategoryDraft, CategoryUpdate } from './categories'
export * from './categories'
export type ProductKind = 'apparel' | 'general'
export type ProductBlock = { type: 'heading' | 'text' | 'image'; value: string }
export type ExchangeRule = { level: 1 | 2 | 3; enabled: boolean; points: number }
export type Commission = { type: 'none' | 'percent' | 'fixed'; value: number }
export type ProductCategory = {
  value: ProductKind
  label: string
  children: { value: string; label: string }[]
}

/** 初始分类。末级分类可在总店维护，实际数据由接口返回。 */
export const productCategories: ProductCategory[] = [
  {
    value: 'apparel',
    label: '服装',
    children: [
      { value: 'coat', label: '大衣' },
      { value: 'jeans', label: '牛仔裤' },
      { value: 'knit', label: '针织衫' },
      { value: 'jacket', label: '夹克' },
      { value: 'trousers', label: '西裤' },
      { value: 'tee', label: '短袖' },
      { value: 'dress', label: '连衣裙' },
      { value: 'outerwear', label: '外套' },
      { value: 'tops', label: '上衣' },
    ],
  },
  {
    value: 'general',
    label: '普通商品',
    children: [
      { value: 'home', label: '家居用品' },
      { value: 'care', label: '洗护用品' },
      { value: 'accessories', label: '配饰' },
      { value: 'bags', label: '箱包' },
      { value: 'lifestyle', label: '日用百货' },
    ],
  },
]

export interface ExchangeSettings {
  exchangeEnabled: boolean
  exchangeRules: ExchangeRule[]
}
export type ExchangeUpdate = ExchangeSettings & { previous: ExchangeSettings }

type Attributes = Partial<Pick<ImportRow, 'sex' | 'material' | 'weight' | 'originalPrice' | 'unit'>> & {
  kind?: ProductKind
  categoryId?: string
  images?: string[]
  content?: ProductBlock[]
  postage?: 'free' | 'template'
  delivery?: 'both' | 'pickup'
  commission?: Commission
  rewardPoints?: number
  exchangeEnabled?: boolean
  exchangeRules?: ExchangeRule[]
}
export interface Product extends Attributes {
  /** 当前库存接口是否支持保存入库原因。 */
  receiptNotes?: boolean
  /** 缺失表示沿用老演示的默认换购可见性。 */
  score_onshelf?: 0 | 1
  score_onshelf_time?: number
  tags: ProductTag[]
  /** 云库中任何一个规格的可用量小于等于此值即报警。0 表示关闭。 */
  warningThreshold: number
  recycledAt?: string
  id: string
  code: string
  name: string
  category: string
  categoryOrder?: number
  price: number
  active: boolean
  image: string
  skus: Sku[]
  description: string
  authorizedStoreIds?: string[]
}
export type ProductInput = Pick<
  Product,
  'name' | 'code' | 'category' | 'price' | 'active' | 'description' | 'image'
> &
  Attributes & {
    skus: (Pick<Sku, 'color' | 'size' | 'stock' | 'barcode' | 'sortOrder'> & { id?: string })[]
    /** 仅列出本次明确删除的旧规格。缺少行不代表请求删除。 */
    removedSkuIds?: string[]
    previousExchange?: ExchangeSettings
  }
export type MoveInput = {
  productId: string
  targetId: string
  lines: { skuId: string; quantity: number }[]
  note: string
}
export interface Movement extends MoveInput {
  id: string
  sourceName: string
  targetName: string
  productName: string
  productCode: string
  createdAt: string
  resolvedAt?: string
  status: 'pending' | 'received' | 'cancelled' | 'rejected'
  canReceive: boolean
  canCancel: boolean
  lines: { skuId: string; quantity: number; color: string; size: string }[]
}
export type Dashboard = {
  /** 数据源只提供订单头时，展示实际可用库存和统计范围，不能推算商品销量。 */
  summary?: { scope: string; stock: Dashboard['bestsellers'] }
  metrics: { label: string; value: string; comparison: string; trend: number[] }[]
  sales: { date: string; value: number }[]
  todos: { label: string; count: number; path: string }[]
  bestsellers: { id: string; name: string; code: string; image: string; count: number }[]
}
export interface MerchantApi {
  score: ReturnType<typeof import('./score').scoreAdmin>
  scoreShelf: ReturnType<typeof import('./scoreShelf').scoreShelfClient>
  distribution: ReturnType<typeof import('./distribution').distributionClient>
  feedback: ReturnType<typeof import('./questions').feedbackDesk>
  branchCoupons: ReturnType<typeof import('./branchCoupons').branchCouponClient>
  branchMeals: ReturnType<typeof import('./branchMeals').branchMealClient>
  catering: ReturnType<typeof import('./catering').cateringClient>
  authority: ReturnType<typeof import('./authority').authorityClient>
  directory: ReturnType<typeof import('./directory').directoryAdmin>
  postage: ReturnType<typeof import('./trade').postageClient>
  login(username: string, password: string): Promise<Session>
  me(): Promise<Profile>
  logout(): Promise<void>
  dashboard(): Promise<Dashboard>
  redemptions(): Promise<Redemption[]>
  actOnRedemption(id: string, data: RedemptionAction): Promise<Redemption>
  support(): Promise<SupportThread[]>
  actOnSupport(id: string, data: SupportAction): Promise<SupportThread>
  savedReplies(): Promise<SavedReply[]>
  createReply(data: ReplyDraft): Promise<SavedReply>
  updateReply(id: string, data: ReplyDraft & { version: number }): Promise<SavedReply>
  removeReply(id: string, version: number): Promise<void>
  reviews(): Promise<MerchantReview[]>
  replyReview(id: string, data: ReviewReply): Promise<MerchantReview>
  gifts(): Promise<GiftBoard>
  createGift(data: GiftDraft): Promise<GiftCampaign>
  stopGift(id: string, version: number): Promise<GiftCampaign>
  checkGift(id: string, data: GiftCheck): Promise<VerifiedGift>
  issueGift(id: string, data: GiftIssue): Promise<GiftRecord>
  members(): Promise<(Member | BranchMember)[]>
  member(id: string): Promise<Member>
  createMember(data: MemberDraft): Promise<Member>
  updateMember(id: string, data: MemberUpdate): Promise<Member>
  setMemberStatus(id: string, data: MemberStatus): Promise<Member>
  memberPoints(id: string): Promise<PointsEntry[]>
  adjustPoints(id: string, data: PointsAdjustment): Promise<Member>
  memberProgram(): Promise<MemberProgram>
  updateMemberProgram(data: MemberProgram): Promise<MemberProgram>
  setExchangeRules(id: string, data: ExchangeUpdate): Promise<Product>
  guides(): Promise<Guide[]>
  createGuide(data: GuideDraft): Promise<Guide>
  updateGuide(id: string, data: GuideEdit): Promise<Guide>
  setGuideActive(id: string, data: GuideStatus): Promise<Guide>
  refunds(): Promise<Order[]>
  reviewRefund(id: string, data: RefundReview): Promise<Order>
  coupons(): Promise<CouponCampaign[]>
  createCoupon(data: CouponDraft): Promise<CouponCampaign>
  stopCoupon(id: string): Promise<CouponCampaign>
  couponRecords(): Promise<CouponRecord[]>
  checkCoupon(data: CouponCheck): Promise<CouponPreview>
  redeemCoupon(data: CouponRedeem): Promise<CouponRecord>
  carriers(): Promise<CarrierSettings>
  updateCarriers(data: CarrierSettings): Promise<CarrierSettings>
  orders(): Promise<Order[]>
  order(id: string): Promise<Order>
  acceptOrders(items: { id: string; version: number }[]): Promise<Order[]>
  actOnOrder(id: string, data: OrderAction): Promise<Order>
  categories(): Promise<Category[]>
  createCategory(data: CategoryDraft): Promise<Category>
  updateCategory(id: string, data: CategoryUpdate): Promise<Category>
  deleteCategory(id: string, data: { version: number; moveProducts?: number }): Promise<void>
  products(): Promise<Product[]>
  recycledProducts(): Promise<Product[]>
  batchProducts(data: ProductBatch): Promise<Product[]>
  importProducts(rows: ImportRow[]): Promise<{ created: number; skuCount: number }>
  receiveStock(id: string, data: StockReceipt): Promise<Product>
  erpProducts(storeId: string): Promise<Product[]>
  createProduct(data: ProductInput): Promise<Product>
  updateProduct(id: string, data: ProductInput): Promise<Product>
  setActive(id: string, active: boolean): Promise<Product>
  authorize(id: string, storeIds: string[]): Promise<Product>
  stores(): Promise<Store[]>
  movements(): Promise<Movement[]>
  move(data: MoveInput): Promise<Movement>
  receive(id: string): Promise<Movement>
  reject(id: string): Promise<Movement>
  cancel(id: string): Promise<Movement>
  reset(): Promise<void>
}
