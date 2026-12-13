import type {
  MerchantReview,
  Order,
  Profile,
  Rating,
  Review,
  ReviewDraft,
  ReviewReply,
} from '@weact/api'
import { branches, onlineStore, type Ledger } from './fixtures'
import { mallGuides, orderGuideId } from './guides'
import { fail } from './productRules'
import { onShelf } from './shelf'

type ReviewRow = MerchantReview & { orderId: string }
export interface ReviewState {
  records: ReviewRow[]
}

// 两级投影分开处理。会员编号、姓名和收货资料不写入评价，公开列表也不携带订单号。
function publicReview(row: ReviewRow): Review {
  const {
    id,
    kind,
    targetId,
    targetName,
    storeId,
    storeName,
    author,
    anonymous,
    stars,
    content,
    createdAt,
  } = row
  return {
    id,
    kind,
    targetId,
    targetName,
    storeId,
    storeName,
    author,
    anonymous,
    stars,
    content,
    createdAt,
    ...(row.reply && { reply: row.reply, repliedAt: row.repliedAt }),
  }
}

function merchantReview(row: ReviewRow): MerchantReview {
  return { ...publicReview(row), orderNumber: row.orderNumber, version: row.version }
}

function records(db: Ledger) {
  return db.reviews?.records ?? []
}

function ownOrder(db: Ledger, customerId: string, id: string) {
  const order = db.orders.find((o) => o.id === id && o.customerId === customerId)
  if (!customerId || !order) fail(404, '未找到该订单')
  return order
}

function exact(data: object, fields: string[]) {
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    Object.keys(data).length !== fields.length ||
    !fields.every((key) => Object.hasOwn(data, key))
  )
    fail(400, '评价字段不完整或包含未授权字段')
}

function checkVersion(version: number, expected: number) {
  if (!Number.isSafeInteger(version) || version < 1) fail(400, '版本号无效')
  if (version !== expected) fail(409, '记录已发生变化，请刷新后重试')
}

function text(value: string, label: string) {
  if (typeof value !== 'string' || !value.trim() || Array.from(value.trim()).length > 300)
    fail(400, label + '须为 1 至 300 个字符')
  return value.trim()
}

function rating(data: Rating): Rating {
  const { stars, content } = data
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) fail(400, '请选择 1 至 5 星')
  return { stars, content: text(content, '评价内容') }
}

/** 同一商品的不同颜色尺码只评价一次。商品、导购和门店均取自成交快照。 */
function prepare(order: Order, data: ReviewDraft, createdAt: string): ReviewRow[] {
  // 导购归属在成交时确定。实体门店换绑不追溯，云总店即便有历史脏字段也不展示导购。
  const guideId = orderGuideId(order)
  exact(data, ['version', 'anonymous', 'products', ...(guideId ? ['guide'] : [])])
  checkVersion(data.version, order.version)
  const products = new Map(order.items.map((line) => [line.productId, line.name]))
  if (!products.size || !Array.isArray(data.products) || data.products.length !== products.size)
    fail(400, '请为订单内每款商品分别评价一次')
  if (typeof data.anonymous !== 'boolean') fail(400, '请确认是否匿名评价')
  const name = Array.from(order.customer.trim())
  const author = data.anonymous ? '匿名顾客' : (name.length > 1 ? name[0] : '顾') + '**'
  const row = (
    kind: Review['kind'],
    targetId: string,
    targetName: string,
    input: Rating,
  ): ReviewRow => ({
    id: crypto.randomUUID(),
    version: 1,
    orderId: order.id,
    orderNumber: order.number,
    storeId: order.storeId === 'cloud' ? onlineStore.id : order.storeId,
    storeName: order.storeId === 'cloud' ? onlineStore.name : order.storeName,
    author,
    anonymous: data.anonymous,
    kind,
    targetId,
    targetName,
    createdAt,
    ...rating(input),
  })
  const result: ReviewRow[] = []
  for (const item of data.products) {
    exact(item, ['productId', 'stars', 'content'])
    const product = products.get(item.productId)
    if (!product) fail(400, '请勿重复评价或评价订单以外的商品')
    products.delete(item.productId)
    result.push(row('product', item.productId, product, item))
  }
  if (guideId) {
    if (!data.guide) fail(400, '请完成导购评价')
    exact(data.guide, ['stars', 'content'])
    result.push(row('guide', guideId, order.guideName || '订单导购', data.guide))
  }
  return result
}

export function submitReview(db: Ledger, customerId: string, id: string, data: ReviewDraft): Review[] {
  const order = ownOrder(db, customerId, id)
  if (order.status !== 'completed') fail(409, '仅已签收且不在退款流程中的订单可以评价')
  if (order.reviewed || records(db).some((r) => r.orderId === id)) fail(409, '已评价过该订单')
  const at = new Date().toISOString()
  const rows = prepare(order, data, at)
  // 所有评分都校验通过后再一次写入。保留已完成状态，后续退款和业绩统计沿用原交易流程。
  db.reviews ??= { records: [] }
  db.reviews.records.unshift(...rows)
  order.reviewed = true
  order.version++
  order.history.push({ at, operator: '顾客', message: '已提交订单评价' })
  return rows.map(publicReview)
}

export function orderReviews(db: Ledger, customerId: string, id: string): Review[] {
  ownOrder(db, customerId, id)
  return records(db)
    .filter((r) => r.orderId === id)
    .map(publicReview)
}

function byTarget(db: Ledger, kind: Review['kind'], storeId: string, id: string) {
  return records(db)
    .filter((r) => r.kind === kind && r.storeId === storeId && r.targetId === id)
    .map(publicReview)
}

export function productReviews(db: Ledger, _customerId: string, storeId: string, id: string): Review[] {
  if (!db.catalog.some((p) => p.id === id && onShelf(p, storeId))) fail(404, '商品已下架或不在本店销售')
  return byTarget(db, 'product', storeId, id)
}

export function guideReviews(db: Ledger, customerId: string, storeId: string, id: string): Review[] {
  if (
    !branches.some((b) => b.id === storeId) ||
    !mallGuides(db, customerId, storeId).some((g) => g.id === id)
  )
    fail(404, '未找到本店在职导购')
  return byTarget(db, 'guide', storeId, id)
}

function visible(db: Ledger, actor: Profile) {
  if (!actor.permissions.includes('review:read')) fail(403, '无权查看评价')
  if (actor.scope === 'admin') return records(db)
  if (!branches.some((store) => store.id === actor.storeId)) fail(403, '无权查看该门店评价')
  return records(db).filter((r) => actor.storeId === r.storeId)
}

export function reviews(db: Ledger, actor: Profile): MerchantReview[] {
  return visible(db, actor).map(merchantReview)
}

export function replyReview(db: Ledger, actor: Profile, id: string, data: ReviewReply): MerchantReview {
  if (!actor.permissions.includes('review:reply')) fail(403, '无权回复评价')
  const row = visible(db, actor).find((r) => r.id === id) ?? fail(404, '未找到该评价')
  exact(data, ['version', 'reply'])
  checkVersion(data.version, row.version)
  if (row.reply) fail(409, '该评价已回复')
  row.reply = text(data.reply, '回复内容')
  row.repliedAt = new Date().toISOString()
  row.version++
  return merchantReview(row)
}

/** 新建演示账本才调用，使用已签收的大衣历史订单。保留旧账本与商城实际创建的订单。 */
export function seedReviews(orders: Order[]): ReviewState {
  const rows: ReviewRow[] = []
  for (const store of ['jinhua', 'hangzhou']) {
    const order = orders.find(
      (o) =>
        o.storeId === store &&
        o.status === 'completed' &&
        o.number.startsWith('SC') &&
        !o.reviewed &&
        o.guideId &&
        o.items.length === 1 &&
        o.items[0].productId === 'SC-26103',
    )
    if (!order) continue
    const local = store === 'jinhua'
    const signed = Date.parse(order.signedAt ?? order.createdAt)
    const at = (delay: number) => new Date(Math.min(Date.now(), signed + delay * 60000)).toISOString()
    const [product, guide] = prepare(
      order,
      {
        version: order.version,
        anonymous: !local,
        products: [
          {
            productId: 'SC-26103',
            stars: local ? 5 : 4,
            content: local
              ? '燕麦棕比照片里暖一点，配米色针织衫很合适。'
              : '肩线很利落，袖子对我来说略长。',
          },
        ],
        guide: {
          stars: 5,
          content: local
            ? '帮我量了肩宽，推荐的 M 码正好。'
            : '耐心比较了两个尺码，上身效果讲得很清楚。',
        },
      },
      at(12),
    )
    if (!local) {
      product.reply = '谢谢你的反馈。到店时可以请导购帮你确认合适的袖长。'
      product.repliedAt = at(42)
      product.version++
    }
    order.reviewed = true
    order.history.push({ at: product.createdAt, operator: '顾客', message: '已提交订单评价' })
    rows.push(product, guide)
  }
  return { records: rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt)) }
}
