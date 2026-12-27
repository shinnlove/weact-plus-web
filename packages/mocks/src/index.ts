export { challenge, verifyChallenge, changePassword } from './signIn'
export { officeTransaction } from './office'
export * from './openAuthorization'
import { handleDish } from './merchantDishes'
import { mealOrderRequest } from './mealOrders'
import { mealPaymentRequest } from './mealPayment'
export { simulateMealBridge } from './mealPayment'
import { mealRequest, placeStaffMeal, staffMenu, type StaffTarget, type StaffMeal } from './meal'
import { branchMenu, cateringStore, customerMenu } from './catering'
import { applyMealReturn, branchMealRequest, mealFacts, type ReturnMealLine } from './branchMeals'
import { branchCouponRequest } from './coupons'
import { authority, services } from './authority'
import { manageDirectory, customerDirectory, shopUpload } from './directory'
import { addresses } from './addresses'
import { customerId } from './mall'
import { feedbackRequest } from './questions'
import { scoreRequest } from './score'
import { changeScoreShelf } from './scoreShelf'
import { distributionRequest } from './distribution'
import { trade } from './trade'
import { postage } from './postage'
import { merchantEvents, manifest } from './merchantOrder'
import { negotiate } from './orderDesk'
import { searchMerchantOrders } from './merchantOrderQuery'
import { fail } from './inventory'
import { handleMall } from './mall'
import type { Ledger } from './fixtures'
import { sharedLedger } from './ledger'
import { AxiosError, type AxiosAdapter } from 'axios'
import type { MerchantApi, Scope } from '@weact/api'
import { createMockApi } from './engine'
export { accounts } from './engine'

export type MockScope = Scope | 'wemall' | 'cateindustry'

interface MockRequest {
  method: string
  path: string
  authorization?: string | null
  csrf?: string
  idempotencyKey?: string
  contentType?: string
  form?: FormData
  body?: string
}

async function route(
  api: Omit<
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
  >,
  { method, path, body }: MockRequest,
) {
  const data = body ? JSON.parse(body) : {}
  switch (method.toUpperCase() + ' ' + path) {
    case 'POST /login':
      return api.login(data.username, data.password)
    case 'GET /me':
      return api.me()
    case 'POST /logout':
      return api.logout()
    case 'GET /dashboard':
      return api.dashboard()
    case 'GET /stores':
      return api.stores()
    case 'GET /categories':
      return api.categories()
    case 'POST /categories':
      return api.createCategory(data)
    case 'GET /products':
      return api.products()
    case 'GET /products/recycled':
      return api.recycledProducts()
    case 'POST /products/batch':
      return api.batchProducts(data)
    case 'POST /products/import':
      return api.importProducts(data.rows)
    case 'POST /orders/accept':
      return api.acceptOrders(data.items)
    case 'GET /redemptions':
      return api.redemptions()
    case 'GET /support':
      return api.support()
    case 'GET /support-replies':
      return api.savedReplies()
    case 'POST /support-replies':
      return api.createReply(data)
    case 'GET /reviews':
      return api.reviews()
    case 'GET /gifts':
      return api.gifts()
    case 'POST /gifts':
      return api.createGift(data)
    case 'GET /members':
      return api.members()
    case 'POST /members':
      return api.createMember(data)
    case 'GET /member-program':
      return api.memberProgram()
    case 'PUT /member-program':
      return api.updateMemberProgram(data)
    case 'GET /guides':
      return api.guides()
    case 'POST /guides':
      return api.createGuide(data)
    case 'GET /refunds':
      return api.refunds()
    case 'GET /coupons':
      return api.coupons()
    case 'POST /coupons':
      return api.createCoupon(data)
    case 'GET /coupons/records':
      return api.couponRecords()
    case 'POST /coupons/check':
      return api.checkCoupon(data)
    case 'POST /coupons/redeem':
      return api.redeemCoupon(data)
    case 'GET /carriers':
      return api.carriers()
    case 'PUT /carriers':
      return api.updateCarriers(data)
    case 'GET /orders':
      return api.orders()
    case 'POST /products':
      return api.createProduct(data)
    case 'GET /movements':
      return api.movements()
    case 'POST /movements':
      return api.move(data)
    case 'POST /reset':
      return api.reset()
  }
  const category = path.match(/^\/categories\/([^/]+)(\/delete)?$/)
  if (category) {
    const id = decodeURIComponent(category[1])
    if (!category[2] && method.toUpperCase() === 'PUT') return api.updateCategory(id, data)
    if (category[2] && method.toUpperCase() === 'POST') return api.deleteCategory(id, data)
  }
  const erp = path.match(/^\/erp\/([^/]+)\/products$/)
  if (method.toUpperCase() === 'GET' && erp) return api.erpProducts(decodeURIComponent(erp[1]))
  const match = path.match(
    /^\/(products|movements|orders|coupons|refunds|members|gifts|gift-claims|guides|redemptions|support|support-replies|reviews)\/([^/]+)(?:\/([\w-]+))?$/,
  )
  if (match) {
    const [, resource, rawId, op] = match
    const id = decodeURIComponent(rawId)
    switch ([method.toUpperCase(), resource, op].join('/')) {
      case 'POST/redemptions/actions':
        return api.actOnRedemption(id, data)
      case 'POST/support/actions':
        return api.actOnSupport(id, data)
      case 'PUT/support-replies/':
        return api.updateReply(id, data)
      case 'POST/support-replies/remove':
        if (!data || Object.keys(data).length !== 1 || !Object.hasOwn(data, 'version'))
          throw new Error('请确认快捷回复版本')
        return api.removeReply(id, data.version)
      case 'POST/reviews/reply':
        return api.replyReview(id, data)
      case 'POST/gifts/stop':
        if (!data || Object.keys(data).some((k) => k !== 'version'))
          throw Object.assign(new Error('活动版本不正确'), { status: 400 })
        return api.stopGift(id, data.version)
      case 'POST/gift-claims/check':
        return api.checkGift(id, data)
      case 'POST/gift-claims/issue':
        return api.issueGift(id, data)
      case 'GET/members/':
        return api.member(id)
      case 'PUT/members/':
        return api.updateMember(id, data)
      case 'PATCH/members/status':
        return api.setMemberStatus(id, data)
      case 'GET/members/points':
        return api.memberPoints(id)
      case 'POST/members/points':
        return api.adjustPoints(id, data)
      case 'PUT/guides/':
        return api.updateGuide(id, data)
      case 'PATCH/guides/status':
        return api.setGuideActive(id, data)
      case 'PUT/products/exchange-rules':
        return api.setExchangeRules(id, data)
      case 'POST/refunds/review':
        return api.reviewRefund(id, data)
      case 'POST/coupons/stop':
        return api.stopCoupon(id)
      case 'GET/orders/':
        return api.order(id)
      case 'POST/orders/actions':
        return api.actOnOrder(id, data)
      case 'POST/products/receipts':
        return api.receiveStock(id, data)
      case 'PUT/products/':
        return api.updateProduct(id, data)
      case 'PATCH/products/active':
        return api.setActive(id, data.active)
      case 'PUT/products/authorization':
        return api.authorize(id, data.storeIds)
      case 'POST/movements/receive':
        return api.receive(id)
      case 'POST/movements/reject':
        return api.reject(id)
      case 'POST/movements/cancel':
        return api.cancel(id)
    }
  }
  throw Object.assign(new Error('未找到该接口'), { status: 404 })
}

// 以下均是餐饮顾客会话。公开菜单可只读，点单能力不从页面入参取得。
const diningPaths = new Set([
  '/CateIndustry/CateCart/myCateCart',
  '/CateIndustry/CateCart/myCateCart2',
  '/CateIndustry/MenuView/updateCateNumber',
  '/CateIndustry/MenuView/removeCateOrder',
  '/CateIndustry/CateCart/clearCateCart',
  '/CateIndustry/MenuView/checkScanTable',
  '/CateIndustry/CateOrder/orderConfirm',
])

const customerOrders = '/CateIndustry/CateOrder/'
const orderRoutes = new Map([
  ['historyOrder', 'GET'],
  ['orderInfo', 'GET'],
  ['orderCancel', 'POST'],
  ['delOrder', 'POST'],
  ['editOrderCheck', 'GET POST'],
  ['payMethodConfirm', 'POST'],
])

async function diningRoute(req: MockRequest, method: string, token: string, storage: Storage) {
  const { pathname: path, search: query } = new URL(req.path, 'https://weact.invalid')
  const ledger = sharedLedger(storage)
  if (path === '/CateIndustry/MenuView/menu' || path === '/CateIndustry/CateView/cateShow2') {
    if (method !== 'GET') fail(405, '请求方法不匹配')
    return customerMenu(ledger.snapshot(), path.split('/')[3], new URLSearchParams(query))
  }
  const authenticated = token === 'cateindustry-demo'
  const csrfToken = 'mock-csrf-cateindustry'
  const actor = { tenantId: 'demo-cafe', userId: 'cafe-guest', deviceId: 'cafe-device', memberLevel: 0 }
  if (path === '/auth/status' && method === 'GET')
    return {
      authenticated,
      csrfToken: authenticated ? csrfToken : null,
      role: authenticated ? 'CUSTOMER' : null,
      userId: authenticated ? actor.userId : null,
      tenantId: authenticated ? actor.tenantId : null,
      branchId: null,
    }
  const orderMethods = path.startsWith(customerOrders)
    ? orderRoutes.get(path.slice(customerOrders.length))
    : undefined
  const payment = /^\/wechat\/cate\/pay\/[^/]+(?:\/(JSAPI|close))?$/.exec(path)
  if (!diningPaths.has(path) && !orderMethods && !payment) fail(404, '未找到餐饮入口')
  if (!authenticated) fail(401, '请先登录餐饮顾客账号')
  const read = method === 'GET'
  const cartRead =
    path === '/CateIndustry/CateCart/myCateCart' || path === '/CateIndustry/CateCart/myCateCart2'
  const allowed = orderMethods ?? (cartRead || (payment && !payment[1]) ? 'GET' : 'POST')
  if (!allowed.split(' ').includes(method)) fail(405, '请求方法不匹配')
  if (!read && req.csrf !== csrfToken) fail(403, '请先获取本次访问的 CSRF 令牌')
  const db = ledger.snapshot()
  // Spring @RequestParam 从查询串和表单取值，JSON 属性不绑定到这些字段。
  const fields = new URLSearchParams(query)
  if (
    !read &&
    req.contentType?.split(';')[0].trim().toLowerCase() === 'application/x-www-form-urlencoded'
  )
    new URLSearchParams(req.body).forEach((value, name) => fields.append(name, value))
  const result = payment
    ? mealPaymentRequest(db, actor, path, fields)
    : orderMethods
      ? mealOrderRequest(db, actor, path, fields)
      : await mealRequest(db, actor, path, fields, req.idempotencyKey ?? '')
  // 微信查单也可能在核对成功后把原餐单记为已付。
  if (!read || payment) ledger.persist(db)
  return result
}

// 本地预览和支持 Web Locks 的浏览器按同源串行写入。测试环境或不支持锁的
// 离线页至少在同一份 Storage 上串行，防止异步核价后用旧快照覆盖另一请求。
const pending = new WeakMap<Storage, Promise<void>>()
async function inOrder<T>(storage: Storage, task: () => Promise<T>) {
  if (typeof navigator !== 'undefined' && navigator.locks)
    return navigator.locks.request('weact:mock-transaction', task)
  const previous = pending.get(storage)
  let done!: () => void
  const tail = new Promise<void>((resolve) => (done = resolve))
  pending.set(storage, tail)
  try {
    await previous
    return await task()
  } finally {
    done()
    if (pending.get(storage) === tail) pending.delete(storage)
  }
}

// 和微信模拟桥一样，仅由演示入口调用。与 MSW / 离线交易共用写锁，不新增 HTTP 路由。
function staffOperation<T>(
  token: string,
  storage: Storage,
  write: boolean,
  action: (db: Ledger, actor: { tenantId: string; branchId: string; userId: string }) => T,
  permission: 'cate-order-read' | 'cate-order-receive' = 'cate-order-receive',
) {
  return inOrder(storage, async () => {
    const profile = await createMockApi('subbranch', () => token, storage).me()
    if (
      profile.scope !== 'subbranch' ||
      profile.storeId !== 'cafe-jinhua' ||
      !profile.permissions.includes(permission)
    )
      fail(403, '请使用有餐单权限的本店账号')
    const ledger = sharedLedger(storage)
    const db = ledger.snapshot()
    const actor = { tenantId: 'demo-cafe', branchId: profile.storeId, userId: profile.username }
    if (!cateringStore(db, actor.tenantId, actor.branchId)?.grant) fail(403, '门店服务授权已失效')
    const result = action(db, actor)
    if (write) ledger.persist(db)
    return result
  })
}
export function readMealFacts(token: string, orderIds: string[], storage: Storage = localStorage) {
  return staffOperation(
    token,
    storage,
    false,
    (db, actor) => mealFacts(db, actor, orderIds),
    'cate-order-read',
  )
}
export function returnMealLine(
  { token, ...input }: ReturnMealLine & { token: string },
  storage: Storage = localStorage,
) {
  return staffOperation(token, storage, true, (db, actor) => applyMealReturn(db, actor, input))
}
export function readStaffMenu(
  { token, ...input }: StaffTarget & { token: string },
  storage: Storage = localStorage,
) {
  return staffOperation(token, storage, false, (db, actor) => staffMenu(db, actor, input))
}
export function submitStaffMeal(
  { token, ...input }: StaffMeal & { token: string },
  storage: Storage = localStorage,
) {
  return staffOperation(token, storage, true, (db, actor) => placeStaffMeal(db, actor, input))
}

export async function dispatch(scope: MockScope, req: MockRequest, storage: Storage) {
  try {
    const token = req.authorization?.match(/^Bearer (.+)$/)?.[1] || ''
    const run = async () => {
      const methodName = req.method.toUpperCase()
      if (scope === 'cateindustry') return diningRoute(req, methodName, token, storage)
      const springPath = /^\/(Home|WeMall|Admin|Subbranch)\//.test(req.path)
      if (springPath || req.path === '/auth/status') {
        const lookup = req.path.match(/^\/WeMall\/Store\/(querySubbranch|storeDetail)\?(.*)$/)
        if (scope === 'wemall' && methodName === 'GET' && lookup) {
          const query = new URLSearchParams(lookup[2])
          if (!query.has('eid') || (lookup[1] === 'storeDetail' && !query.has('sid')))
            fail(400, '缺少企业或门店参数')
          return customerDirectory(
            sharedLedger(storage).snapshot(),
            lookup[1],
            query,
            token === 'wemall-demo' ? customerId : '',
          )
        }
        const profile =
          scope === 'wemall' ? undefined : await createMockApi(scope, () => token, storage).me()
        if (!profile && token !== 'wemall-demo') fail(401, '请先登录')
        const csrfToken = 'mock-csrf-' + scope
        if (req.path === '/auth/status' && methodName === 'GET')
          return {
            authenticated: true,
            csrfToken,
            role: profile ? (scope === 'admin' ? 'MERCHANT' : 'BRANCH') : 'CUSTOMER',
            userId: profile?.username ?? 'demo-customer',
            tenantId:
              profile?.storeId === 'cafe-jinhua' || profile?.storeId === 'cafe-cloud'
                ? 'demo-cafe'
                : 'demo',
            branchId: profile?.storeId ?? null,
          }
        if (methodName === 'POST' && req.csrf !== csrfToken) fail(403, '请先获取本次访问的 CSRF 令牌')
        const { snapshot, persist } = sharedLedger(storage)
        const db = snapshot()
        if (req.path.startsWith('/Subbranch/CouponEnroll/')) {
          if (!profile || scope !== 'subbranch') fail(403, '请使用分店账号登录')
          const result = branchCouponRequest(db, profile, methodName, req)
          if ('status' in result) persist(db)
          return result
        }
        const oldRules = JSON.stringify(db.scoreRules)
        const score = scoreRequest(db, profile, customerId, methodName, req)
        if (score) {
          if (!score.errCode && (methodName === 'POST' || JSON.stringify(db.scoreRules) !== oldRules))
            persist(db)
          return score
        }
        if (req.path.startsWith('/Admin/CateManageRequest/')) {
          const { pathname, searchParams: fields } = new URL(req.path, 'https://weact.invalid')
          if (methodName === 'POST' && req.contentType?.startsWith('application/x-www-form-urlencoded'))
            new URLSearchParams(req.body).forEach((v, k) => fields.set(k, v))
          const result = handleDish(
            db,
            profile,
            pathname.slice('/Admin/CateManageRequest/'.length),
            methodName,
            fields,
          )
          if (methodName === 'POST') persist(db)
          return result
        }
        if (
          /^\/(Admin\/CustomerServiceRequest\/|Home\/MemberHandle\/(?:onlineQuestionSubmit|myQuestions|questionDetail|followQuestion)(?:\?|$))/.test(
            req.path,
          )
        ) {
          const result = feedbackRequest(db, scope, profile, customerId, methodName, req)
          if (result.changed) persist(db)
          return result.body
        }
        if (/^\/Subbranch\/Cate(?:Order|Bill)\//.test(req.path)) {
          const { pathname: path, searchParams: form } = new URL(req.path, 'https://weact.invalid')
          const op = path.slice('/Subbranch/'.length)
          const methods: Record<string, string[]> = {
            'CateOrder/read': ['GET', 'POST'],
            'CateOrder/conditionSearchOrder': ['GET', 'POST'],
            'CateOrder/checkNewOrder': ['GET'],
            'CateOrder/getOrderDetail': ['GET'],
            'CateOrder/orderReceiveConfirm': ['POST'],
            'CateOrder/sendAllConfirm': ['POST'],
            'CateOrder/orderPayedConfirm': ['POST'],
            'CateOrder/remarkOrder': ['POST'],
            'CateBill/preview': ['GET'],
            'CateBill/confirm': ['POST'],
          }
          if (!methods[op]) fail(404, '未找到餐单操作')
          if (!methods[op].includes(methodName)) fail(405, '请求方法不匹配')
          const cash = op.startsWith('CateBill/') || op === 'CateOrder/orderPayedConfirm'
          const change = methodName === 'POST' && methods[op].length === 1
          const permission = cash
            ? 'cate-order-collect'
            : change
              ? 'cate-order-receive'
              : 'cate-order-read'
          if (
            scope !== 'subbranch' ||
            !profile ||
            profile.storeId !== 'cafe-jinhua' ||
            !profile.permissions.includes(permission)
          )
            fail(403, '请使用有餐单权限的本店账号')
          const actor = { tenantId: 'demo-cafe', branchId: profile.storeId, userId: profile.username }
          const store = cateringStore(db, actor.tenantId, actor.branchId)
          if (!store?.grant) fail(403, '门店服务授权已失效')
          if (methodName === 'POST') {
            const type = req.contentType?.split(';')[0].trim().toLowerCase()
            if (type === 'application/x-www-form-urlencoded')
              new URLSearchParams(req.body).forEach((v, k) => form.append(k, v))
            else if (op === 'CateBill/confirm') fail(415, '请使用表单提交合结')
          }
          const result = await branchMealRequest(db, actor, path, form, req.idempotencyKey ?? '')
          if (change) persist(db)
          return result
        }
        if (req.path.startsWith('/Subbranch/CateMenu/')) {
          if (
            scope !== 'subbranch' ||
            !profile ||
            profile.storeId !== 'cafe-jinhua' ||
            !profile.permissions.includes('cate-store-menu')
          )
            fail(403, '门店未开通菜单管理')
          const op = req.path.slice('/Subbranch/CateMenu/'.length)
          if (!['read', 'open', 'category', 'dish', 'shelf', 'supply'].includes(op))
            fail(404, '未找到菜单操作')
          if (methodName !== (op === 'read' ? 'GET' : 'POST')) fail(405, '请求方法不匹配')
          if (
            methodName === 'POST' &&
            req.contentType?.split(';')[0] !== 'application/x-www-form-urlencoded'
          )
            fail(415, '请求格式不匹配')
          const result = branchMenu(
            db,
            op,
            Object.fromEntries(new URLSearchParams(req.body)),
            profile.storeId,
          )
          if (methodName === 'POST') persist(db)
          return result
        }
        if (req.path === '/Admin/Enterprise/main' && methodName === 'GET') {
          if (scope !== 'admin' || !profile) fail(403, '仅云总店可查询企业菜单')
          return services(db, profile)
        }
        if (req.path.startsWith('/Admin/SubbranchAuthorizeRequest/') && methodName === 'POST') {
          if (
            scope !== 'admin' ||
            !profile?.permissions.includes('authority:manage') ||
            !profile.permissions.includes('directory:manage')
          )
            fail(403, '无权管理分店账号')
          if (req.contentType?.split(';')[0] !== 'application/x-www-form-urlencoded')
            fail(415, '请求格式不匹配')
          const op = req.path.split('/').pop()!
          const result = await authority(db, op, Object.fromEntries(new URLSearchParams(req.body)))
          if ('errCode' in result && result.errCode === 0) persist(db)
          return result
        }
        if (
          req.path.startsWith('/Admin/ScoreExchangeRequest/') ||
          req.path === '/Admin/ScoreProductManageRequest/delProductExchangeRule'
        ) {
          const result = changeScoreShelf(db, profile, methodName, req.path, req.body, req.contentType)
          if (result.errCode === 0) persist(db)
          return result
        }
        if (
          req.path.startsWith('/Admin/ProductManageRequest/getAllCategory?') ||
          req.path.startsWith('/Admin/SubbranchProduct/') ||
          req.path.startsWith('/Admin/SubbranchProductRequest/')
        ) {
          const result = distributionRequest(
            db,
            profile,
            methodName,
            req.path,
            req.body,
            req.contentType,
          )
          if (methodName === 'POST') persist(db)
          return result
        }
        if (req.path.startsWith('/Admin/SubbranchRequest/') && methodName === 'POST') {
          if (scope !== 'admin' || !profile?.permissions.includes('directory:manage'))
            fail(403, '无权管理该品牌的分店')
          const op = req.path.split('/').pop()!
          if (op === 'subImgUpload') return shopUpload(req.form)
          const json = op === 'addSubbranchConfirm' || op === 'editSubbranchConfirm'
          if (
            req.contentType?.split(';')[0] !==
            (json ? 'application/json' : 'application/x-www-form-urlencoded')
          )
            fail(415, '请求格式不匹配')
          const result = manageDirectory(
            db,
            op,
            json ? JSON.parse(req.body || '{}') : Object.fromEntries(new URLSearchParams(req.body)),
          )
          if (!['readSubbranches', 'searchSubbranch'].includes(op)) persist(db)
          return result
        }
        if (methodName === 'POST') {
          const expected =
            req.path.endsWith('/OrderRequest/quote') || req.path === '/WeMall/OrderRequest/orderConfirm'
              ? 'application/json'
              : 'application/x-www-form-urlencoded'
          if (req.contentType?.split(';')[0] !== expected) fail(415, '请求格式不匹配')
        }
        if (req.path.startsWith('/Admin/OrderManageRequest/') && methodName === 'POST') {
          if (
            [
              '/Admin/OrderManageRequest/getOrderStatus',
              '/Admin/OrderManageRequest/conditionSearchOrder',
              '/Admin/OrderManageRequest/deliverConfirm',
              '/Admin/OrderManageRequest/negotiateCancelOrder',
            ].includes(req.path)
          ) {
            if (scope !== 'admin' || !profile) fail(403, '请使用商家身份')
            const form = Object.fromEntries(new URLSearchParams(req.body))
            if (req.path.endsWith('/getOrderStatus')) return merchantEvents(db, profile, form)
            if (req.path.endsWith('/conditionSearchOrder'))
              return searchMerchantOrders(db, profile, form)
            const result = req.path.endsWith('/negotiateCancelOrder')
              ? negotiate(db, profile, form.nego)
              : manifest(db, profile, form)
            if (!result.errCode) persist(db)
            return result
          }
          if (scope !== 'admin' || !profile?.permissions.includes('order:write'))
            fail(403, '当前账号无此操作权限')
          const op = req.path.split('/').pop()!
          const result = postage(db, op, Object.fromEntries(new URLSearchParams(req.body)))
          if (!['read', 'searchMode', 'getModeDetail'].includes(op)) persist(db)
          return result
        }
        if (scope !== 'wemall') fail(403, '请使用顾客身份')
        if (req.path === '/WeMall/CustomerCenter/queryDelivery' && methodName === 'POST') {
          const start = Number(new URLSearchParams(req.body).get('nextstart') || 0)
          const all = addresses(db, customerId)
          const deliverylist = all.slice(start, start + 10).map((a) => ({
            deliveryinfo_id: a.id,
            customer_id: customerId,
            receive_person: a.receiver,
            contact_number: a.phone,
            province: a.province,
            city: a.city,
            region: a.district,
            receive_address: a.detail,
            default_selected: Number(a.isDefault),
            add_time: '',
            latest_modify: '',
            jsoninfo: '',
          }))
          return {
            errCode: 0,
            errMsg: 'ok',
            nextstart: start + deliverylist.length,
            totalcount: all.length,
            data: { deliverylist },
          }
        }
        if (!(
          (methodName === 'GET' && /^\/(Home|WeMall)\/Cart\/cartView(\?|$)/.test(req.path)) ||
          (methodName === 'POST' &&
            /^\/(Home|WeMall)\/(CartRequest\/(addCart|updateCart|deleteCart)|OrderRequest\/(quote|orderConfirm))$/.test(
              req.path,
            ))
        ))
          fail(404, '未找到该接口')
        const reply = trade(db, req.path, req.body || '')
        if (reply.errCode === 0 && methodName === 'POST' && !req.path.endsWith('/quote')) persist(db)
        return reply
      }
      if (scope !== 'wemall')
        return route(
          createMockApi(scope, () => token, storage),
          req,
        )
      const method = req.method.toUpperCase()

      const data = req.body ? JSON.parse(req.body) : {}
      const { snapshot, persist } = sharedLedger(storage)
      const db = snapshot()
      const result = handleMall(db, method, req.path, data, token)
      if (method !== 'GET') persist(db)
      return result
    }
    const data = await inOrder(storage, run)
    return { status: data == null ? 204 : 200, data }
  } catch (error) {
    const fault = error as Error & { status?: number }
    return { status: fault.status || 400, data: { message: fault.message } }
  }
}

/** file:// cannot use Service Workers. Use the very same routes in the portable demo. */
export function offlineAdapter(scope: MockScope): AxiosAdapter {
  return async (config) => {
    const packet = await dispatch(
      scope,
      {
        method: config.method || 'GET',
        path: config.url || '/',
        authorization: config.headers.Authorization?.toString(),
        csrf: config.headers.get('X-CSRF-Token')?.toString(),
        idempotencyKey: config.headers.get('Idempotency-Key')?.toString(),
        contentType: config.headers.get('Content-Type')?.toString(),
        ...(config.data instanceof FormData ? { form: config.data } : { body: config.data }),
      },
      localStorage,
    )
    const response = { ...packet, config, headers: {}, statusText: String(packet.status) }
    if (packet.status >= 400)
      throw new AxiosError<unknown>('Mock HTTP error', undefined, config, undefined, response)
    return response
  }
}
