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
export type Sku = { id: string; color: string; size: string; stock: number; transit: number }
export type Store = { id: string; name: string; region: string }
export interface Product {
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
> & {
  skus: Pick<Sku, 'color' | 'size' | 'stock'>[]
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
  products(): Promise<Product[]>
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
