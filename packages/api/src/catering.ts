import { spring, type WireOptions } from './trade'

export interface BranchCategory {
  categoryId: string
  name: string
  sort: number
  enabled: boolean
}
export interface BranchDish {
  dishId: string
  categoryId: string
  name: string
  dishType: number
  unitName: string
  price: number
  memberPrice: number | null
  imagePath: string | null
  onShelf: boolean
  soldOut: boolean
}
export interface BranchMenu {
  branchName: string
  rootNavId: string | null
  rootName: string | null
  categories: BranchCategory[]
  dishes: BranchDish[]
}
export type BranchCategoryForm = Omit<BranchCategory, 'categoryId'> & { categoryId?: string }
export type BranchDishForm = Pick<BranchDish, 'categoryId' | 'name' | 'dishType' | 'unitName'> & {
  dishId?: string
  price: number | string
  memberPrice?: number | string | null
  imagePath?: string | null
}
export interface CateCategory {
  nav_id: string
  nav_name: string
  father_nav_id: string
}
export interface CateDish {
  dishid: string
  categoryId: string
  dName: string
  dUnitName: string
  dPrice: number
  dSpecialPrice: number | null
  dDescribe: string | null
  dIsHot: number | null
  dTaste: string | null
  dPicture: string | null
  dPictureBig: string | null
  o2uNum?: number
  dIsSpecial: number
  dSubCount: number
  allShopInfo: string
}
export interface CateMenu {
  categories: CateCategory[]
  dishes: CateDish[]
}
type Saved = { errCode: 0; errMsg: 'ok' }
export function cateringClient(options: WireOptions) {
  const request = spring(options)
  const branch = '/Subbranch/CateMenu/'
  const write = (op: string, fields: Record<string, string | number | boolean | null | undefined>) => {
    const form = new URLSearchParams()
    for (const [key, value] of Object.entries(fields)) {
      if (value != null) form.set(key, String(value))
    }
    return request<Saved>(branch + op, form)
  }
  return {
    read: () => request<BranchMenu>(branch + 'read'),
    open: (name: string) => write('open', { name }),
    category: ({ categoryId, name, sort, enabled }: BranchCategoryForm) =>
      write('category', { categoryId, name, sort, enabled }),
    // 菜品资料不携带上架、沽清状态。分店归属由会话决定。
    dish: ({
      dishId,
      categoryId,
      name,
      dishType,
      unitName,
      price,
      memberPrice,
      imagePath,
    }: BranchDishForm) =>
      write('dish', { dishId, categoryId, name, dishType, unitName, price, memberPrice, imagePath }),
    shelf: (dishId: string, onShelf: boolean) => write('shelf', { dishId, onShelf }),
    supply: (dishId: string, soldOut: boolean) => write('supply', { dishId, soldOut }),
    menu: (eid: string, branchId: string, navId = '') =>
      request<CateMenu>(
        '/CateIndustry/MenuView/menu?' +
          new URLSearchParams({
            e_id: eid,
            subbranch_id: branchId,
            ...(navId ? { nav_id: navId } : {}),
          }),
      ),
    detail: (eid: string, branchId: string, dishId: string) =>
      request<CateDish>(
        '/CateIndustry/CateView/cateShow2?' +
          new URLSearchParams({ e_id: eid, cate_id: dishId, subbranch_id: branchId }),
      ),
  }
}
