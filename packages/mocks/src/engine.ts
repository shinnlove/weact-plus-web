import { accountVersion, matchesPassword } from './signIn'
import { giftBoard, createGift, stopGift, checkGift, issueGift } from './gifts'
import { redemptions, actOnRedemption } from './redemptions'
import { support, actOnSupport, savedReplies, createReply, updateReply, removeReply } from './support'
import { reviews, replyReview } from './reviews'
import {
  members,
  member,
  createMember,
  updateMember,
  setMemberStatus,
  memberPoints,
  adjustPoints,
  memberProgram,
  updateMemberProgram,
} from './members'
import { guides, createGuide, updateGuide, setGuideActive } from './guides'
import { applyExchangeRules, checkProductExchange } from './productRules'
import { visibleRefunds, reviewRefund } from './refunds'
import { coupons, createCoupon, stopCoupon, couponRecords, checkCoupon, redeemCoupon } from './coupons'
import { sharedLedger } from './ledger'
import { dashboard } from './dashboard'
import type { Account, MerchantApi, Profile, Scope } from '@weact/api'
import { branchSession, loginBranch } from './authority'
import { demoPassword, loginChoices, profileFor, seedLedger, users } from './fixtures'
import type { Ledger } from './fixtures'
import { carriers, updateCarriers } from './carriers'
import { actOnOrder, orderDetail, visibleOrders } from './orders'
import { categories, createCategory, updateCategory, deleteCategory } from './categories'
import { batchProducts, importProducts, recycledProducts, erpProducts, receiveStock } from './catalog'
import {
  authorize,
  destinations,
  fail,
  finalize,
  lookup,
  presentProduct,
  saveProduct,
  submit,
  visibleMovements,
  visibleProducts,
} from './inventory'

// 餐饮演示使用独立企业和门店，不继承服装店的菜单、库存或套餐权限。
const cafe: Profile = {
  scope: 'subbranch',
  username: 'cafe.chen',
  name: '陆青',
  role: '店长',
  storeId: 'cafe-jinhua',
  brand: '山岚咖啡',
  storeName: '金华店',
  plan: '餐饮门店',
  menus: [
    { key: 'catering', icon: 'catering', title: '菜单与菜品', path: '/catering' },
    { key: 'mealOrders', icon: 'movements', title: '门店接单', path: '/meal-orders' },
  ],
  permissions: ['cate-store-menu', 'cate-order-read', 'cate-order-receive', 'cate-order-collect'],
}
const owner: Profile = {
  scope: 'admin',
  username: 'cafe.owner',
  name: '叶青',
  role: '餐饮商家',
  storeId: 'cafe-cloud',
  brand: '山岚咖啡',
  storeName: '餐饮云总店',
  plan: '餐饮商家',
  menus: [{ key: 'dishes', title: '商家菜品', icon: 'catering', path: '/dishes' }],
  permissions: ['office:dishes', 'office:security'],
}
export const accounts: Record<Scope, Account[]> = {
  admin: [
    ...loginChoices('admin'),
    { username: owner.username, password: demoPassword, plan: owner.plan, label: '山岚咖啡 · 餐饮商家' },
  ],
  subbranch: [
    ...loginChoices('subbranch'),
    {
      username: cafe.username,
      password: demoPassword,
      plan: cafe.plan,
      label: '山岚咖啡 · 金华店 · 陆青',
    },
  ],
}

export function createMockApi(
  scope: Scope,
  token: () => string,
  storage: Storage,
): Omit<
  MerchantApi,
  | 'feedback'
  | 'score'
  | 'scoreShelf'
  | 'distribution'
  | 'postage'
  | 'directory'
  | 'authority'
  | 'catering'
  | 'branchMeals'
  | 'branchCoupons'
> {
  const sessionKey = (id: string) => 'weact:demo:session:' + scope + ':' + id

  function current(permission?: string) {
    const username = storage.getItem(sessionKey(token()))
    if (scope === 'admin' && username) {
      if (
        (storage.getItem(sessionKey(token()) + ':credential') ?? '') !==
        accountVersion(storage, username)
      )
        fail(401, '账号密码已更新，请重新登录')
      if (username === owner.username) {
        if (permission && !owner.permissions.includes(permission)) fail(403, '餐饮商家没有该操作权限')
        return structuredClone(owner)
      }
    }
    if (
      scope === 'subbranch' &&
      username === cafe.username &&
      storage.getItem(sessionKey(token()) + ':version') === 'cafe'
    ) {
      if (permission && !cafe.permissions.includes(permission)) fail(403, '餐饮账号无此操作权限')
      return structuredClone(cafe)
    }
    const user =
      scope === 'subbranch' && username
        ? branchSession(snapshot(), username, storage.getItem(sessionKey(token()) + ':version'))
        : users[scope].find((item) => item.username === username)
    if (!user) fail(401, '登录已失效，请重新登录')
    if (user.plan === '已过期') fail(403, '品牌服务已过期，请联系管理员续期')
    const actor = profileFor(scope, user)
    if (permission && !actor.permissions.includes(permission)) fail(403, '当前账号无此操作权限')
    return actor
  }

  const { persist, snapshot } = sharedLedger(storage)

  // 每次都重新读取共同账本。校验失败直接丢弃副本，全部规格一起写入。
  function change<T>(permission: string, operation: (db: Ledger, actor: Profile) => T) {
    const actor = current(permission)
    const db = snapshot()
    const result = operation(db, actor)
    persist(db)
    return result
  }

  return {
    async login(username, password) {
      if (typeof username !== 'string' || !username.trim() || !password) fail(400, '请填写账号和密码')
      if (scope === 'admin' && username.trim() === owner.username) {
        if (!(await matchesPassword(storage, owner.username, password)))
          fail(401, '账号或密码不正确，请确认登录入口')
        const id = crypto.randomUUID()
        storage.setItem(sessionKey(id), owner.username)
        storage.setItem(sessionKey(id) + ':credential', accountVersion(storage, owner.username))
        return { token: id, profile: structuredClone(owner) }
      }
      if (scope === 'subbranch' && username.trim() === cafe.username) {
        if (password !== demoPassword) fail(401, '账号或密码不正确，请确认登录入口')
        const id = crypto.randomUUID()
        storage.setItem(sessionKey(id), cafe.username)
        storage.setItem(sessionKey(id) + ':version', 'cafe')
        return { token: id, profile: structuredClone(cafe) }
      }
      const branch =
        scope === 'subbranch' ? await loginBranch(snapshot(), username.trim(), password) : undefined
      const user = branch?.user ?? users[scope].find((item) => item.username === username.trim())
      if (!user || (!branch && !(await matchesPassword(storage, user.username, password))))
        fail(401, '账号或密码不正确，请确认登录入口')
      if (user.plan === '已过期') fail(403, '品牌服务已过期，请联系管理员续期')
      const id = crypto.randomUUID()
      storage.setItem(sessionKey(id), user.username)
      if (scope === 'admin')
        storage.setItem(sessionKey(id) + ':credential', accountVersion(storage, user.username))
      if (branch?.version) storage.setItem(sessionKey(id) + ':version', branch.version)
      return { token: id, profile: profileFor(scope, user) }
    },
    async me() {
      return current()
    },
    async logout() {
      current()
      storage.removeItem(sessionKey(token()) + ':version')
      storage.removeItem(sessionKey(token()) + ':credential')
      storage.removeItem(sessionKey(token()))
    },
    async dashboard() {
      const actor = current('product:read')
      return dashboard(snapshot(), actor)
    },
    async categories() {
      const actor = current('product:read')
      return categories(snapshot(), actor)
    },
    async createCategory(data) {
      return change('category:write', (db, actor) => createCategory(db, actor, data))
    },
    async updateCategory(id, data) {
      return change('category:write', (db, actor) => updateCategory(db, actor, id, data))
    },
    async deleteCategory(id, data) {
      return change('category:write', (db, actor) => deleteCategory(db, actor, id, data))
    },
    async products() {
      const actor = current('product:read')
      return visibleProducts(snapshot(), actor)
    },
    async recycledProducts() {
      const actor = current('product:recycle')
      return recycledProducts(snapshot(), actor)
    },
    async batchProducts(data) {
      const permission = ['restore', 'recycle'].includes(data?.type)
        ? 'product:recycle'
        : 'product:write'
      return change(permission, (db, actor) => {
        if (scope !== 'admin') fail(403, '只有云总店可批量维护品牌商品')
        return batchProducts(db, actor, data)
      })
    },
    async importProducts(rows) {
      return change('product:import', (db) => importProducts(db, rows))
    },
    async receiveStock(id, data) {
      return change('product:erp', (db, actor) => receiveStock(db, actor, id, data))
    },
    async erpProducts(storeId) {
      const actor = current('product:erp')
      return erpProducts(snapshot(), actor, storeId)
    },
    async redemptions() {
      const actor = current('redemption:read')
      return redemptions(snapshot(), actor)
    },
    async actOnRedemption(id, data) {
      return change('redemption:write', (db, actor) => actOnRedemption(db, actor, id, data))
    },
    async support() {
      current('support:read')
      return support(snapshot())
    },
    async actOnSupport(id, data) {
      return change('support:reply', (db) => actOnSupport(db, id, data))
    },
    async savedReplies() {
      current('support:read')
      return savedReplies(snapshot())
    },
    async createReply(data) {
      return change('support:templates', (db) => createReply(db, data))
    },
    async updateReply(id, data) {
      return change('support:templates', (db) => updateReply(db, id, data))
    },
    async removeReply(id, version) {
      return change('support:templates', (db) => removeReply(db, id, version))
    },
    async reviews() {
      const actor = current('review:read')
      return reviews(snapshot(), actor)
    },
    async replyReview(id, data) {
      return change('review:reply', (db, actor) => replyReview(db, actor, id, data))
    },
    async gifts() {
      const actor = current('gift:read')
      return giftBoard(snapshot(), actor)
    },
    async createGift(data) {
      return change('gift:manage', (db, actor) => createGift(db, actor, data))
    },
    async stopGift(id, version) {
      return change('gift:manage', (db, actor) => stopGift(db, actor, id, version))
    },
    async checkGift(id, data) {
      const actor = current('gift:manage')
      return checkGift(snapshot(), actor, id, data)
    },
    async issueGift(id, data) {
      return change('gift:manage', (db, actor) => issueGift(db, actor, id, data))
    },
    async members() {
      const actor = current('member:read')
      return members(snapshot(), actor)
    },
    async member(id) {
      const actor = current('member:read')
      return member(snapshot(), actor, id)
    },
    async createMember(data) {
      return change('member:write', (db, actor) => createMember(db, actor, data))
    },
    async updateMember(id, data) {
      return change('member:write', (db, actor) => updateMember(db, actor, id, data))
    },
    async setMemberStatus(id, data) {
      return change('member:write', (db, actor) => setMemberStatus(db, actor, id, data))
    },
    async memberPoints(id) {
      const actor = current('member:points')
      return memberPoints(snapshot(), actor, id)
    },
    async adjustPoints(id, data) {
      return change('member:points', (db, actor) => adjustPoints(db, actor, id, data))
    },
    async memberProgram() {
      const actor = current('member:read')
      return memberProgram(snapshot(), actor)
    },
    async updateMemberProgram(data) {
      return change('member:program', (db, actor) => updateMemberProgram(db, actor, data))
    },
    async setExchangeRules(id, data) {
      return change('member:points', (db, actor) => {
        if (scope !== 'admin' || !actor.permissions.includes('product:write'))
          fail(403, '当前账号不能设置积分商品')
        const product = lookup(db, id)
        applyExchangeRules(product, data)
        return presentProduct(product, actor)
      })
    },
    async guides() {
      const actor = current('guide:read')
      return guides(snapshot(), actor)
    },
    async createGuide(data) {
      return change('guide:write', (db, actor) => createGuide(db, actor, data))
    },
    async updateGuide(id, data) {
      return change('guide:write', (db, actor) => updateGuide(db, actor, id, data))
    },
    async setGuideActive(id, data) {
      return change('guide:write', (db, actor) => setGuideActive(db, actor, id, data))
    },
    async refunds() {
      const actor = current('refund:read')
      return visibleRefunds(snapshot(), actor)
    },
    async reviewRefund(id, data) {
      return change('refund:review', (db, actor) => reviewRefund(db, actor, id, data))
    },
    async coupons() {
      const actor = current('coupon:manage')
      return coupons(snapshot(), actor)
    },
    async createCoupon(data) {
      return change('coupon:manage', (db, actor) => createCoupon(db, actor, data))
    },
    async stopCoupon(id) {
      return change('coupon:manage', (db, actor) => stopCoupon(db, actor, id))
    },
    async couponRecords() {
      const actor = current(scope === 'admin' ? 'coupon:manage' : 'coupon:redeem')
      return couponRecords(snapshot(), actor)
    },
    async checkCoupon(data) {
      const actor = current('coupon:redeem')
      return checkCoupon(snapshot(), actor, data)
    },
    async redeemCoupon(data) {
      return change('coupon:redeem', (db, actor) => redeemCoupon(db, actor, data))
    },
    async carriers() {
      current('order:write')
      return carriers(snapshot())
    },
    async updateCarriers(data) {
      return change('carrier:manage', (db, actor) => updateCarriers(db, actor, data))
    },
    async orders() {
      const actor = current('order:read')
      return visibleOrders(snapshot(), actor)
    },
    async order(id) {
      const actor = current('order:read')
      return orderDetail(snapshot(), actor, id)
    },
    async actOnOrder(id, data) {
      return change('order:write', (db, actor) => actOnOrder(db, actor, id, data))
    },
    async acceptOrders(items) {
      return change('order:write', (db, actor) => {
        if (
          !Array.isArray(items) ||
          !items.length ||
          items.length > 10 ||
          items.some((i) => typeof i?.id !== 'string' || !i.id.trim()) ||
          new Set(items.map((i) => i.id)).size !== items.length
        )
          fail(400, '请选择 1 至 10 笔不同的订单')
        // 任一订单越权、版本过期或已处理，整次接单不落库。
        return items.map(({ id, version }) => actOnOrder(db, actor, id, { type: 'accept', version }))
      })
    },
    async stores() {
      return destinations(current('product:read')).map((store) => ({ ...store }))
    },
    async createProduct(data) {
      return change('product:write', (db, actor) => {
        if (scope !== 'admin') fail(403, '只有云总店可以新增商品')
        checkProductExchange(data, actor.permissions.includes('member:points'))
        return presentProduct(saveProduct(db, data), actor)
      })
    },
    async updateProduct(id, data) {
      return change('product:write', (db, actor) => {
        if (scope !== 'admin') fail(403, '只有云总店可以编辑商品资料')
        const product = lookup(db, id)
        checkProductExchange(data, actor.permissions.includes('member:points'), product)
        return presentProduct(saveProduct(db, data, product), actor)
      })
    },
    async setActive(id, active) {
      return change('product:write', (db, actor) => {
        if (typeof active !== 'boolean') fail(400, '请选择商品状态')
        const product = lookup(db, id)
        if (scope === 'admin') product.active = active
        else {
          if (!Object.hasOwn(product.branchActive, actor.storeId)) fail(403, '尚未开通本店销售资格')
          product.branchActive[actor.storeId] = active
        }
        return presentProduct(product, actor)
      })
    },
    async authorize(id, storeIds) {
      return change('product:authorize', (db, actor) => {
        const product = lookup(db, id)
        authorize(db, product, storeIds)
        return presentProduct(product, actor)
      })
    },
    async movements() {
      const actor = current('movement:read')
      return visibleMovements(snapshot(), actor)
    },
    async move(data) {
      return change('movement:create', (db, actor) => submit(db, actor, data))
    },
    async receive(id) {
      const permission = scope === 'admin' ? 'movement:receive-return' : 'movement:receive'
      return change(permission, (db, actor) => finalize(db, actor, id, 'received'))
    },
    async reject(id) {
      const permission = scope === 'admin' ? 'movement:receive-return' : 'movement:receive'
      return change(permission, (db, actor) => finalize(db, actor, id, 'rejected'))
    },
    async cancel(id) {
      return change('movement:cancel', (db, actor) => finalize(db, actor, id, 'cancelled'))
    },
    async reset() {
      if (current('movement:create').plan !== 'Ultra') fail(403, '仅 Ultra 演示账号可重置数据')
      // 服装品牌重置演示数据不能改变另一家企业的菜单。
      const old = snapshot()
      persist({
        ...seedLedger(),
        catering: old.catering,
        meals: old.meals,
        office: Object.fromEntries(
          Object.entries(old.office ?? {}).filter(([key]) => key.startsWith('cafe-cloud/')),
        ),
        merchantDishes: old.merchantDishes,
      })
    },
  }
}
