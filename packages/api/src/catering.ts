import { managedDishes } from './managedDishes'
import { mealPaymentClient } from './mealPayment'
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
export interface MealSession {
  authenticated: boolean
  tenantId: string | null
  userId: string | null
  branchId: string | null
  role: string | null
  csrfToken: string | null
}
export interface MealRow {
  cart_id: string
  cate_id: string
  // 菜品资料丢失时仍返回餐车行，以便顾客按原菜号和做法移除。
  cate_name: string | null
  unit_name: string | null
  price: number | null
  member_price: number | null
  unit_price: number | null
  amount: number
  special_mark: string
  available: boolean
}
export interface MealCart {
  rows: MealRow[]
  cartToken: string
  selectedTableId: string
}
// CateDaoMapper 的历史查询和详情使用不同投影，旧餐单上的可空字段不能补成当前门店值。
interface MealOrderStatus {
  /** 仅本地演示。全退轮次保留原单，既非已付也不再待收。 */
  fullyReturned?: boolean
  /** 仅本地演示。区分顾客自助和本店代点，不展示店员账号。 */
  staffOrdered?: boolean
  order_id: string
  total_price: number | null
  receive_status: number | null
  is_outsend: number | null
  is_payed: number | null
  is_send: number | null
  pay_method: number | null
}
export interface MealHistoryRow extends MealOrderStatus {
  visual_number: string | null
  order_time: number | null // 服务端 UNIX 时间戳，单位为秒
  consume_table_id: string | null
  consume_subbranch_id: string | null
  session_id: string | null
  round_no: number | null
}
export interface MealOrderHeader extends MealOrderStatus {
  cus_mark_del: number | null
}
export interface MealOrderLine {
  /** 仅本地演示。amount 为尚保留的份数。明细标识仅随可退的分店行下发。 */
  returnedAmount?: number
  returnLineId?: string
  cate_id: string
  cate_name: string | null
  amount: number | null
  price: number
  special_mark: string | null
  unit_name: string | null
}
export interface MealOrderDetail {
  order: MealOrderHeader
  rows: MealOrderLine[]
}
export interface MealOrderHistory {
  rows: MealHistoryRow[]
}
type Saved = { errCode: 0; errMsg: 'ok' }
export type MealEditCheck = Saved | { errCode: 10000; errMsg: string }
export type MealConfirmation = Saved & { data: { newOrderId: string } }
export function cateringClient(options: WireOptions) {
  // 同一浏览器另一页可能切换登录。核对写前拿到令牌的账号与首次读餐车的账号，
  // 防止把原顾客看到的份数或桌号写入新顾客的餐车。后端仍独立校验会话与权限。
  let guest: MealSession | undefined
  const checkGuest = (current: Pick<MealSession, 'userId' | 'tenantId' | 'role'>) => {
    if (
      guest &&
      (guest.tenantId !== current.tenantId ||
        guest.userId !== current.userId ||
        guest.role !== current.role)
    )
      throw Object.assign(new Error('点餐账号已变更，请重新打开门店菜单。'), { status: 401 })
  }
  const request = spring(options, checkGuest)
  const branch = '/Subbranch/CateMenu/'
  const orders = '/CateIndustry/CateOrder/'
  const write = (op: string, fields: Record<string, string | number | boolean | null | undefined>) => {
    const form = new URLSearchParams()
    for (const [key, value] of Object.entries(fields)) {
      if (value != null) form.set(key, String(value))
    }
    return request<Saved>(branch + op, form)
  }
  const quantity = async (
    op: 'updateCateNumber' | 'removeCateOrder',
    fields: Record<string, string>,
  ) => {
    const result = await request<{ code: 0 }>(
      '/CateIndustry/MenuView/' + op,
      new URLSearchParams(fields),
    )
    if (result.code !== 0) throw new Error('餐车未更新，请刷新后重试')
    return result
  }
  return {
    merchant: managedDishes(options),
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
    async session() {
      const current = await request<MealSession>('/auth/status')
      if (current.authenticated) {
        checkGuest(current)
        if (current.role === 'CUSTOMER') guest ??= { ...current, csrfToken: null }
      }
      return current
    },
    cart: (branchId: string) =>
      request<MealCart>(
        '/CateIndustry/CateCart/myCateCart?' + new URLSearchParams({ subbranch_id: branchId }),
      ),
    setQuantity: (branchId: string, dishId: string, amount: number, mark = '') =>
      quantity('updateCateNumber', {
        subbranch_id: branchId,
        dishid: dishId,
        o2uNum: String(amount),
        special_mark: mark,
      }),
    removeLast: (branchId: string, dishId: string, mark = '') =>
      quantity('removeCateOrder', { subbranch_id: branchId, dishid: dishId, special_mark: mark }),
    clearCart: (branchId: string) =>
      request<Saved>(
        '/CateIndustry/CateCart/clearCateCart',
        new URLSearchParams({ subbranch_id: branchId }),
      ),
    scanTable: (branchId: string, tableId: string) =>
      request<Saved>(
        '/CateIndustry/MenuView/checkScanTable',
        new URLSearchParams({ subbranch_id: branchId, table_id: tableId }),
      ),
    payment: mealPaymentClient(options, checkGuest),
    historyOrders: (page = 1, rows = 20) =>
      request<MealOrderHistory>(
        orders + 'historyOrder?' + new URLSearchParams({ page: String(page), rows: String(rows) }),
      ),
    orderInfo: (oid: string) =>
      request<MealOrderDetail>(orders + 'orderInfo?' + new URLSearchParams({ oid })),
    // 原 PHP 模板的撤单与删除参数不同。撤单恢复餐车，删除未完成餐单不退回菜品。
    cancelOrder: (oid: string) =>
      request<Saved>(orders + 'orderCancel', new URLSearchParams({ order_id: oid })),
    deleteOrder: (oid: string) => request<Saved>(orders + 'delOrder', new URLSearchParams({ oid })),
    payMethod: (oid: string, method: 1 | 2 | 3) =>
      request<Saved>(
        orders + 'payMethodConfirm',
        new URLSearchParams({ order_id: oid, method: String(method) }),
      ),
    async editOrderCheck(oid: string): Promise<MealEditCheck> {
      try {
        return await request<MealEditCheck>(orders + 'editOrderCheck', new URLSearchParams({ oid }))
      } catch (error) {
        // spring 将非零 errCode 统一抛出。预检的 10000 是 HTTP 200 下的正常分支。
        if (error instanceof Error && 'code' in error && error.code === 10000)
          return { errCode: 10000, errMsg: error.message }
        throw error
      }
    },
    async confirmMeal(branchId: string, tableId: string, cartToken: string, key: string) {
      // Java 收到空指纹会读取旧版无门店餐车。新入口只提交顾客刚核对的门店报价。
      if (!cartToken) throw new Error('缺少本店报价，请刷新餐车后重新确认')
      const result = await request<MealConfirmation>(
        '/CateIndustry/CateOrder/orderConfirm',
        new URLSearchParams({ subbranch_id: branchId, table_id: tableId, cart_token: cartToken }),
        key,
      )
      if (!result.data?.newOrderId) throw new Error('未收到餐单编号，请保留本页并核实点餐记录')
      return result
    },
  }
}
