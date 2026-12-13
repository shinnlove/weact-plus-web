import type { Order, OrderAction } from './orders'
export type * from './orders'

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
  id: string
  barcode?: string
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
  | { type: 'warning'; threshold: number }
  | { type: 'recycle' | 'restore' }
)
type Attributes = Partial<Pick<ImportRow, 'sex' | 'material' | 'weight' | 'originalPrice' | 'unit'>>
export interface Product extends Attributes {
  tags: ProductTag[]
  /** 云库中任何一个规格的可用量小于等于此值即报警。0 表示关闭。 */
  warningThreshold: number
  recycledAt?: string
  id: string
  code: string
  name: string
  category: string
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
    skus: Pick<Sku, 'color' | 'size' | 'stock' | 'barcode'>[]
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
  status: 'pending' | 'received' | 'cancelled'
  canReceive: boolean
  canCancel: boolean
  lines: { skuId: string; quantity: number; color: string; size: string }[]
}
export type Dashboard = {
  metrics: { label: string; value: string; comparison: string; trend: number[] }[]
  sales: { date: string; value: number }[]
  todos: { label: string; count: number; path: string }[]
  bestsellers: { id: string; name: string; code: string; image: string; count: number }[]
}
export interface MerchantApi {
  login(username: string, password: string): Promise<Session>
  me(): Promise<Profile>
  logout(): Promise<void>
  dashboard(): Promise<Dashboard>
  orders(): Promise<Order[]>
  order(id: string): Promise<Order>
  acceptOrders(items: { id: string; version: number }[]): Promise<Order[]>
  actOnOrder(id: string, data: OrderAction): Promise<Order>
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
  cancel(id: string): Promise<Movement>
  reset(): Promise<void>
}
