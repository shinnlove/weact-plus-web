import type { Order } from '@weact/api'
import { seedOrders } from './orders'
import type { Account, Movement, Product, Profile, Scope, Sku, Store } from '@weact/api'
import { productImage } from './images'
import { resolveAccess, type Subscription } from './access'

export const cloud = 'cloud'
export const branches: Store[] = [
  { id: 'jinhua', name: '浙江金华店', region: '浙江' },
  { id: 'hangzhou', name: '杭州银泰店', region: '浙江' },
  { id: 'shanghai', name: '上海静安店', region: '上海' },
]

export function storeName(id: string) {
  return id === cloud ? '素川服饰云总库' : branches.find((store) => store.id === id)!.name
}

type DemoUser = Pick<Profile, 'username' | 'name' | 'storeId'> &
  Subscription & {
    adjustmentLabel?: string
  }

export const users: Record<Scope, DemoUser[]> = {
  admin: [
    { username: 'suchuan.ops', name: '林月', role: '品牌运营', storeId: cloud, plan: 'Ultra' },
    { username: 'suchuan.read', name: '方晴', role: '只读', storeId: cloud, plan: 'Plus' },
    { username: 'suchuan.plus', name: '宋禾', role: '品牌运营', storeId: cloud, plan: 'Plus' },
    { username: 'suchuan.pro100', name: '赵宁', role: '品牌运营', storeId: cloud, plan: 'Pro100' },
    { username: 'suchuan.pro200', name: '叶澜', role: '品牌运营', storeId: cloud, plan: 'Pro200' },
    {
      username: 'suchuan.extra',
      name: '夏静',
      role: '品牌运营',
      storeId: cloud,
      plan: 'Plus',
      grants: ['order:read'],
      adjustmentLabel: '增补订单查看',
    },
    {
      username: 'suchuan.limited',
      name: '何昕',
      role: '品牌运营',
      storeId: cloud,
      plan: 'Pro200',
      revocations: ['order:read'],
      adjustmentLabel: '收回订单管理',
    },
    { username: 'suchuan.expired', name: '余晨', role: '品牌运营', storeId: cloud, plan: '已过期' },
  ],
  subbranch: [
    { username: 'jinhua.chen', name: '陈溪', role: '店长', storeId: 'jinhua', plan: 'Ultra' },
    { username: 'hangzhou.lin', name: '林潇', role: '店长', storeId: 'hangzhou', plan: 'Ultra' },
    { username: 'shanghai.wu', name: '吴桐', role: '店长', storeId: 'shanghai', plan: 'Ultra' },
    { username: 'jinhua.read', name: '李冬', role: '只读', storeId: 'jinhua', plan: 'Plus' },
    { username: 'jinhua.plus', name: '刘安', role: '店长', storeId: 'jinhua', plan: 'Plus' },
    { username: 'jinhua.pro100', name: '齐霖', role: '店长', storeId: 'jinhua', plan: 'Pro100' },
    { username: 'jinhua.pro200', name: '陆嘉', role: '店长', storeId: 'jinhua', plan: 'Pro200' },
    {
      username: 'jinhua.limited',
      name: '柳音',
      role: '店长',
      storeId: 'jinhua',
      plan: 'Pro200',
      revocations: ['order:price'],
      adjustmentLabel: '收回订单改价',
    },
    { username: 'jinhua.expired', name: '沈静', role: '店长', storeId: 'jinhua', plan: '已过期' },
  ],
}

export const demoPassword = 'weact123'

export function loginChoices(scope: Scope): Account[] {
  return users[scope].map(({ username, name, storeId, role, plan, adjustmentLabel }) => ({
    username,
    password: demoPassword,
    plan,
    label: [
      scope === 'admin' ? '云总店' : storeName(storeId),
      name,
      adjustmentLabel ? '手工' + adjustmentLabel : role,
    ].join(' · '),
  }))
}

export function profileFor(scope: Scope, user: DemoUser): Profile {
  const { username, name, role, storeId, plan } = user
  return {
    username,
    name,
    role,
    storeId,
    plan,
    scope,
    brand: '素川服饰',
    storeName: storeName(storeId),
    ...resolveAccess(scope, user),
  }
}

// 仓库或门店有该商品的库存行即表示已授权，库存为零也保留货架记录。
export type StockedProduct = Omit<Product, 'skus' | 'authorizedStoreIds'> & {
  byStore: Record<string, Sku[]>
  branchActive: Record<string, boolean>
}
export type DocumentRow = Omit<Movement, 'canReceive' | 'canCancel'> & { sourceId: string }
export type Ledger = {
  orders: Order[]
  catalog: StockedProduct[]
  documents: DocumentRow[]
  sequence: number
}

type Seed = [
  code: string,
  name: string,
  category: string,
  price: number,
  picture: number,
  color: string,
  warehouse: number[],
  jinhua?: number[],
  hangzhou?: number[],
  shanghai?: number[],
]

const seeds: Seed[] = [
  ['26103', '双面羊毛大衣', '大衣', 1299, 0, '燕麦棕', [144, 96, 240], [6, 8, 10], [2, 3, 4]],
  ['26086', '高腰直筒牛仔裤', '牛仔裤', 499, 1, '靛蓝', [90, 120, 102], [4, 5, 3], [6, 8, 7]],
  ['26115', '半高领羊绒衫', '针织衫', 899, 2, '奶杏', [60, 85, 60], [1, 3, 2]],
  ['26094', '短款工装夹克', '夹克', 699, 3, '松绿', [50, 76, 52], [2, 3, 2], [3, 2, 1]],
  ['26123', '罗纹圆领针织衫', '针织衫', 399, 4, '砖红', [6, 12, 8], [0, 0, 0], [0, 0, 0]],
  ['26071', '垂感阔腿西裤', '西裤', 529, 5, '炭灰', [101, 140, 100], [9, 14, 10]],
  ['26124', '羊毛混纺长外套', '大衣', 1099, 0, '焦糖', [2, 5, 1], [1, 0, 2], [1, 1, 1], [3, 6, 4]],
  ['26125', '水洗复古牛仔裤', '牛仔裤', 459, 1, '水洗蓝', [21, 24, 10], [7, 6, 8], [1, 0, 0], [0, 0, 0]],
  ['26126', '圆领羊毛打底衫', '针织衫', 329, 2, '米白', [14, 32, 16], [2, 5, 3], [4, 5, 3], [8, 2, 3]],
  ['26127', '轻薄防风夹克', '夹克', 659, 3, '苔绿', [0, 0, 0], [1, 0, 0], [4, 0, 1], [1, 1, 1]],
  ['26128', '短款羊绒开衫', '针织衫', 799, 4, '栗红', [8, 20, 9], [6, 9, 5], [0, 4, 6], [1, 1, 5]],
  ['26129', '精纺直筒西裤', '西裤', 569, 5, '雾灰', [1, 3, 5], [0, 0, 0], [0, 0, 0], [4, 2, 6]],
  ['26130', '翻领束腰风衣', '大衣', 999, 0, '浅咖', [3, 9, 4], [3, 4, 1], [5, 7, 5], [1, 7, 2]],
  ['26131', '宽松锥形牛仔裤', '牛仔裤', 489, 1, '午夜蓝', [16, 11, 20], [1, 6, 9], [1, 3, 4]],
  ['26132', '高领针织毛衣', '针织衫', 619, 2, '燕麦', [17, 25, 15], [2, 4, 8], [2, 1, 6]],
  ['26133', '灯芯绒翻领夹克', '夹克', 579, 3, '橄榄绿', [8, 14, 12], [2, 5, 4], [0, 0, 0]],
  ['26134', '细针美丽诺羊毛衫', '针织衫', 429, 4, '枫红', [0, 0, 0], [0, 0, 0], [9, 7, 8]],
  ['26135', '通勤九分西裤', '西裤', 469, 5, '深灰', [5, 6, 3]],
]

function seedProduct([number, name, category, price, picture, color, ...counts]: Seed): StockedProduct {
  const code = 'SC-' + number
  const active = !['26071', '26127', '26133', '26135'].includes(number)
  const byStore: Record<string, Sku[]> = {}
  const ids = [cloud, ...branches.map((store) => store.id)]
  counts.forEach((stocks, i) => {
    if (!stocks) return
    byStore[ids[i]] = stocks.map((stock, j) => {
      const size = ['S', 'M', 'L'][j]
      return { id: code + '-OT-' + size, size, color, stock, transit: 0 }
    })
  })
  // 两份独立的期初数。此后分拨只扣云库，线上入库也不增加云库。
  byStore.online = byStore[cloud].map((s) => ({ ...s, stock: Math.floor(s.stock / 4) }))
  return {
    id: code,
    code,
    name,
    category,
    price,
    tags: number === '26103' ? ['feature', 'new'] : number === '26086' ? ['preferential'] : [],
    warningThreshold: 3,
    sex: '通用',
    unit: '件',
    image: productImage(picture),
    byStore,
    description: '素川秋冬系列 · ' + color + '。建议参照水洗标护理，按平时穿着尺码选择。',
    branchActive: Object.fromEntries(
      Object.keys(byStore)
        .filter((id) => id !== cloud && id !== 'online')
        .map((id) => [id, active]),
    ),
    active,
  }
}

export function documentId(sourceId: string, createdAt: string, sequence: number) {
  const date = new Date(Date.parse(createdAt) + 8 * 3600000)
    .toISOString()
    .slice(2, 10)
    .replaceAll('-', '')
  return [sourceId === cloud ? 'FB' : 'DB', date, String(sequence).padStart(3, '0')].join('-')
}

// 示例单的来源库存已经扣除，只需补上尚未收货的在途数量。
export function seedLedger(): Ledger {
  const catalog = seeds.map(seedProduct)
  const documents: DocumentRow[] = []
  function add(
    index: number,
    sourceId: string,
    targetId: string,
    quantity: number,
    status: Movement['status'],
  ) {
    const product = catalog[index]
    const item = product.byStore[targetId][1]
    if (status === 'pending') item.transit += quantity
    const createdAt = new Date(Date.now() - (documents.length + 1) * 3600000).toISOString()
    const id = documentId(sourceId, createdAt, 7 - documents.length)
    documents.push({
      id,
      sourceId,
      targetId,
      sourceName: storeName(sourceId),
      targetName: storeName(targetId),
      createdAt,
      status,
      productId: product.id,
      productName: product.name,
      productCode: product.code,
      lines: [{ skuId: item.id, color: item.color, size: item.size, quantity }],
      note: sourceId === cloud ? '秋冬货品补货' : '周末门店补货',
    })
  }
  add(1, cloud, 'jinhua', 6, 'pending')
  add(2, cloud, 'jinhua', 3, 'pending')
  add(4, 'hangzhou', 'jinhua', 4, 'pending')
  add(3, cloud, 'hangzhou', 2, 'pending')
  add(0, 'jinhua', 'hangzhou', 1, 'received')
  add(1, cloud, 'jinhua', 2, 'received')
  add(4, cloud, 'hangzhou', 3, 'cancelled')
  return { catalog, documents, sequence: 7, orders: seedOrders() }
}
