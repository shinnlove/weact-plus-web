import type { BranchMenu, BranchDish, CateMenu, CateDish } from '@weact/api'
import type { Ledger } from './fixtures'
import { fail, field } from './productRules'

const enterprise = 'demo-cafe'
const branch = 'cafe-jinhua'
const conflict = () => fail(409, '菜单权限或菜品状态已变化，请刷新后重试')
const unavailable = () => fail(404, '本店菜单或分类不可用')
const uuid = () => crypto.randomUUID().replaceAll('-', '')

export type CateringState = {
  open: boolean
  grant: boolean
  menu: BranchMenu
}

// 与服装分店、商品、库存、导购隔离。菜单根只归属这家演示咖啡店。
function initial(): CateringState {
  function sampleDish(
    id: string,
    group: string,
    name: string,
    image: string,
    price: number,
    memberPrice = 0,
  ): BranchDish {
    const bakery = group === 'bake'
    return {
      dishId: 'cafe-' + id,
      categoryId: 'cafe-' + group,
      name,
      dishType: bakery ? 0 : 1,
      unitName: bakery ? (image === 'cake' ? '块' : '个') : '杯',
      price,
      memberPrice,
      imagePath: '/cafe/' + image + '.webp',
      onShelf: true,
      soldOut: false,
    }
  }
  return {
    open: true,
    grant: true,
    menu: {
      branchName: '山岚咖啡 · 金华店',
      rootNavId: 'cafe-root',
      rootName: '山岚咖啡',
      categories: [
        { categoryId: 'cafe-espresso', name: '意式咖啡', sort: 10, enabled: true },
        { categoryId: 'cafe-special', name: '特调', sort: 20, enabled: true },
        { categoryId: 'cafe-bake', name: '烘焙', sort: 30, enabled: true },
      ],
      dishes: [
        sampleDish('latte', 'espresso', '拿铁咖啡', 'latte', 28, 26),
        sampleDish('morning', 'espresso', '美式咖啡', 'americano', 22),
        sampleDish('velvet', 'espresso', '卡布奇诺', 'cappuccino', 28),
        sampleDish('orange', 'special', '香橙美式', 'orange', 30),
        sampleDish('tea', 'special', '抹茶拿铁', 'matcha', 32),
        sampleDish('butter', 'bake', '黄油可颂', 'croissant', 18),
        sampleDish('cake', 'bake', '巴斯克芝士蛋糕', 'cake', 32),
      ],
    },
  }
}

// 顾客消费按所属企业、实际分店定位，不依赖后台账号的维护授权。
export function cateringStore(db: Ledger, tenantId: string, branchId: string) {
  if (tenantId !== enterprise || branchId !== branch) return null
  return db.catering ?? initial()
}

function sorted(menu: BranchMenu) {
  return [...menu.categories].sort((a, b) => a.sort - b.sort || a.categoryId.localeCompare(b.categoryId))
}

function boolean(value: string) {
  if (/^(true|on|yes|1)$/i.test(value?.trim())) return true
  if (/^(false|off|no|0)$/i.test(value?.trim())) return false
  return fail(400, '请选择有效状态')
}

function whole(value: string, max: number, error: string) {
  if (!/^[+]?\d+$/.test(value?.trim()) || Number(value) > max) fail(400, error)
  return Number(value)
}

// 检查表单原文的小数位，避免 Number('28.500') 把后端拒绝的三位小数变成两位。
function price(value: string | undefined, member = false) {
  if (member && !value?.trim()) return 0
  const m = /^[+-]?(?:\d+(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(value?.trim() ?? '')
  const n = Number(value)
  if (
    !m ||
    (m[1] ?? m[2] ?? '').length - Number(m[3] ?? 0) > 2 ||
    !Number.isFinite(n) ||
    n > 9999999.99 ||
    (member ? n < 0 : n <= 0)
  )
    fail(400, '售价应大于零，会员价不能为负，金额须精确到分')
  return n
}

function saveDish(menu: BranchMenu, f: Record<string, string>) {
  const dishType = whole(f.dishType, 2, '请选择食品、饮料或其他类别')
  const name = field(f.name, '菜品名', 50)
  const unitName = field(f.unitName, '单位', 50)
  const categoryId = field(f.categoryId, '菜品分类', 32)
  const imagePath = f.imagePath?.trim()
  if (
    imagePath &&
    (imagePath.length > 255 ||
      !/^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(png|jpe?g|webp|gif)$/i.test(imagePath))
  )
    fail(400, '请填写以 / 开头的站内静态图片路径')
  const values = {
    dishType,
    name,
    unitName,
    categoryId,
    price: price(f.price),
    memberPrice: price(f.memberPrice, true),
  }
  // 原菜品和目标分类须同时属于本店。停用分类仍可维护。
  if (!menu.categories.some((c) => c.categoryId === categoryId)) conflict()
  if (f.dishId?.trim()) {
    const id = field(f.dishId, '菜品编号', 32)
    const old = menu.dishes.find((d) => d.dishId === id) ?? conflict()
    if (!menu.categories.some((c) => c.categoryId === old.categoryId)) conflict()
    Object.assign(old, values)
    if (imagePath) old.imagePath = imagePath
  } else {
    menu.dishes.push({
      ...values,
      dishId: uuid(),
      imagePath: imagePath || null,
      onShelf: false,
      soldOut: false,
    })
  }
}

export function branchMenu(db: Ledger, op: string, f: Record<string, string>, branchId: string) {
  const state = db.catering ?? initial()
  if (branchId !== branch || !state.open || !state.grant) {
    if (op === 'read') fail(403, '门店已停用或未开通菜单管理')
    conflict()
  }
  const menu = state.menu
  if (menu.rootNavId !== null && menu.rootName === null)
    fail(409, '本店菜单绑定无效，请先核对餐饮根导航')
  if (op === 'read') {
    const categories = sorted(menu)
    const dishes = categories.flatMap((c) =>
      menu.dishes
        .filter((d) => d.categoryId === c.categoryId)
        .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN') || a.dishId.localeCompare(b.dishId)),
    )
    return structuredClone({ ...menu, categories, dishes })
  }
  if (op === 'open') {
    const name = field(f.name, '菜单名', 50)
    if (menu.rootNavId !== null) fail(409, '本店已经绑定菜单')
    menu.rootNavId = uuid()
    menu.rootName = name
  } else {
    if (!menu.rootNavId) conflict()
    if (op === 'category') {
      const values = {
        name: field(f.name, '分类名', 50),
        sort: whole(f.sort, 2147483647, '请填写非负排序值'),
        enabled: boolean(f.enabled),
      }
      if (f.categoryId?.trim()) {
        const id = field(f.categoryId, '分类编号', 32)
        Object.assign(menu.categories.find((c) => c.categoryId === id) ?? conflict(), values)
      } else menu.categories.push({ ...values, categoryId: uuid() })
    } else if (op === 'dish') saveDish(menu, f)
    else if (op === 'shelf' || op === 'supply') {
      const id = field(f.dishId, '菜品编号', 32)
      const dish = menu.dishes.find((d) => d.dishId === id) ?? conflict()
      if (op === 'shelf') dish.onShelf = boolean(f.onShelf)
      else dish.soldOut = boolean(f.soldOut)
    } else fail(404, '未找到菜单维护操作')
  }
  db.catering = state
  return { errCode: 0, errMsg: 'ok' }
}

// 旧档案可读 brief_description，门店新增和编辑表单均没有此写入字段。
const descriptions: Record<string, string> = {
  'cafe-latte': '浓缩咖啡与鲜奶，覆一层细腻奶泡',
  'cafe-morning': '清爽的中深烘焙，带有坚果的回甘',
  'cafe-velvet': '绵密厚奶泡，衬出浓缩咖啡的醇香',
  'cafe-orange': '鲜橙汁搭配浓缩咖啡，果香明亮',
  'cafe-tea': '抹茶与鲜奶轻轻搅匀，茶香微苦',
  'cafe-butter': '层层酥皮裹着黄油香，外脆内软',
  'cafe-cake': '微焦的表面下，是柔滑细腻的芝士',
}
function present(d: BranchDish): CateDish {
  return {
    dishid: d.dishId,
    categoryId: d.categoryId,
    dName: d.name,
    dUnitName: d.unitName,
    dPrice: d.price,
    dSpecialPrice: d.memberPrice,
    dIsSpecial: (d.memberPrice ?? 0) > 0 ? 1 : 0,
    dDescribe: descriptions[d.dishId] ?? null,
    dIsHot: 0,
    dTaste: '大众',
    dPicture: d.imagePath,
    dPictureBig: d.imagePath,
    dSubCount: 0,
    allShopInfo: '',
  }
}

export function customerMenu(db: Ledger, op: string, q: URLSearchParams): CateMenu | CateDish {
  const eid = q.get('e_id'),
    sid = q.get('subbranch_id') ?? ''
  const nav = op === 'menu' ? (q.get('nav_id') ?? '') : ''
  if (!eid?.trim()) fail(400, '缺少菜单所属企业')
  if (sid.length > 32 || sid !== sid.trim()) fail(400, '请核对门店编号')
  if (op === 'cateShow2' && !q.has('cate_id')) fail(400, '请提供菜品编号')
  if (op !== 'menu' && op !== 'cateShow2') fail(404, '未找到菜单操作')
  // 企业旧首页不能默认取一家店。该样例只含分店独占根，无历史企业散菜。
  if (op === 'menu' && !sid && !nav) return { categories: [], dishes: [] }
  const { open, menu } = db.catering ?? initial()
  if (eid !== enterprise || (sid && sid !== branch) || !open) unavailable()
  const root = menu.rootNavId
  if (root === null && op === 'menu' && !nav) return { categories: [], dishes: [] }
  if (root === null || menu.rootName === null) return unavailable()
  const categories = sorted(menu)
    .filter((c) => c.enabled && (!nav || nav === root || c.categoryId === nav))
    .map((c) => ({ nav_id: c.categoryId, nav_name: c.name, father_nav_id: root }))
  if (nav && nav !== root && !categories.length) unavailable()
  const dishes = categories.flatMap((c) =>
    menu.dishes
      .filter((d) => d.categoryId === c.nav_id && d.onShelf && !d.soldOut)
      .sort((a, b) => a.dishId.localeCompare(b.dishId))
      .map(present),
  )
  if (op === 'cateShow2')
    return dishes.find((d) => d.dishid === q.get('cate_id')) ?? fail(404, '菜品不可用')
  return { categories, dishes }
}
