import type { CategoryRow } from './categories'
import { productCategories } from '@weact/api'
import type { Commission, ExchangeRule, ExchangeUpdate, ProductBlock, ProductInput } from '@weact/api'
import type { StockedProduct } from './fixtures'
import { productImage } from './images'

export function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status })
}

export function field(value: string, label: string, limit: number, required = true) {
  if (typeof value !== 'string' || (required && !value.trim())) fail(400, '请填写' + label)
  if (value.trim().length > limit) fail(400, label + '不能超过 ' + limit + ' 个字符')
  return value.trim()
}

export function integer(value: number, label: string) {
  if (!Number.isInteger(value) || value < 0 || value > 999999)
    fail(400, label + '须为 0 到 999999 的整数')
  return value
}

function decimal(value: number, name: string, min = 0, max = 999999.99) {
  if (!Number.isFinite(value) || value < min || value > max || Number(value.toFixed(2)) !== value)
    fail(400, name + '须在 ' + min + ' 到 ' + max + ' 之间，最多保留两位小数')
  return value
}

const demoPictures = new Set(Array.from({ length: 6 }, (_, i) => productImage(i)))

function validatePicture(value: string) {
  return demoPictures.has(value) ? value : validateUpload(value)
}

export function validateUpload(value: string) {
  const invalid = '请上传不超过 256 KiB 的 PNG、JPEG 或 WebP 图片'
  if (typeof value !== 'string' || value.length > 350000) fail(400, invalid)
  const match = /^data:image\/(png|jpeg|webp);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(value)
  if (!match) fail(400, invalid)
  let bytes: string
  try {
    bytes = atob(match[2])
  } catch {
    fail(400, invalid)
  }
  const valid =
    match[1] === 'png'
      ? bytes.startsWith('\x89PNG\r\n\x1a\n')
      : match[1] === 'jpeg'
        ? bytes.startsWith('\xff\xd8\xff')
        : bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP'
  if (!valid || bytes.length > 256 * 1024) fail(400, invalid)
  return value
}

function gallery(data: ProductInput, old?: StockedProduct) {
  if (data.images !== undefined) {
    if (!Array.isArray(data.images) || !data.images.length || data.images.length > 5)
      fail(400, '请提供 1 到 5 张商品图片')
    const images = Array.from(data.images, validatePicture)
    if (data.image && data.image !== images[0]) fail(400, '封面必须是图集的第一张图片')
    return images
  }
  if (!old && data.kind !== undefined) fail(400, '请上传商品图片')
  // 旧表单只发送封面，替换时也要保留其余图集。
  if (typeof data.image !== 'string') fail(400, '请检查商品封面')
  const image = data.image ? validatePicture(data.image) : old?.image || productImage(0)
  return [image, ...(old?.images?.slice(1) ?? [])]
}

function content(blocks: ProductBlock[]) {
  if (!Array.isArray(blocks) || blocks.length > 20) fail(400, '图文详情最多 20 段')
  return Array.from(blocks, (block) => {
    const type = block?.type
    if (type === 'image') return { type, value: validatePicture(block.value) }
    if (type === 'heading' || type === 'text') {
      const value = field(
        block.value,
        type === 'heading' ? '图文小标题' : '图文正文',
        type === 'heading' ? 80 : 2000,
      )
      return { type, value }
    }
    return fail(400, '不支持的图文类型')
  })
}

function commission(input: Commission, price: number): Commission {
  const type = input?.type
  if (type === 'none' && input.value === 0) return { type, value: 0 }
  if (type === 'percent') return { type, value: decimal(input.value, '导购提成比例', 0.01, 100) }
  if (type === 'fixed') return { type, value: decimal(input.value, '导购固定提成', 0.01, price) }
  return fail(400, '请检查导购提成方式与金额')
}

function exchange(enabled: boolean, rules: ExchangeRule[]) {
  if (typeof enabled !== 'boolean' || !Array.isArray(rules) || rules.length !== 3)
    fail(400, '请设置三级会员换购规则')
  const levels = new Set<number>()
  const normalized = Array.from(rules, (rule) => {
    if (![1, 2, 3].includes(rule?.level) || levels.has(rule.level) || typeof rule.enabled !== 'boolean')
      fail(400, '会员等级必须为不重复的 1、2、3 级')
    levels.add(rule.level)
    const points = rule.points
    if (!Number.isInteger(points) || points < 0 || points > 999999999)
      fail(400, '换购积分须为 0 到 999999999 的整数')
    if (rule.enabled ? points === 0 : points !== 0) fail(400, '启用等级须填写正积分，关闭等级请填 0')
    return { level: rule.level, enabled: rule.enabled, points }
  })
  if (normalized.some((r) => r.enabled) !== enabled)
    fail(400, enabled ? '请至少启用一个会员换购等级' : '关闭积分换购时请同时关闭所有等级')
  return normalized.sort((a, b) => a.level - b.level)
}

function classification(
  rows: CategoryRow[],
  data: ProductInput,
  old: StockedProduct | undefined,
  source: 'editor' | 'csv',
) {
  const kind = data.kind === undefined ? (old?.kind ?? 'apparel') : data.kind
  const group = productCategories.find((item) => item.value === kind)
  if (!group) fail(400, '请选择服装或普通商品')
  if (old?.kind && old.kind !== kind) fail(409, '已建商品不可变更商品类型')
  const category = field(data.category, '分类', 64)
  if ([...category].length > 32) fail(400, '分类不能超过 32 个字符')
  const parents = new Set(rows.map((row) => row.parentId))
  const leaves = rows.filter((row) => row.kind === kind && !parents.has(row.id))
  if (data.categoryId !== undefined || data.kind !== undefined) {
    const leaf = leaves.find((child) => child.id === data.categoryId)
    if (!leaf || leaf.name !== category) fail(400, '请选择当前商品类型下的末级分类')
    return { kind, categoryId: leaf.id, category: leaf.name, categoryOrder: leaf.sortOrder }
  }
  // 旧接口仅有分类名称，CSV 导入的「未分类」也没有导航编号。
  const leaf = leaves.find((child) => child.name === category)
  const unchangedLegacy = old && !old.categoryId && old.category === category
  if (!leaf && !unchangedLegacy && !(source === 'csv' && category === '未分类'))
    fail(400, '请选择当前商品类型下的末级分类')
  return { kind, categoryId: leaf?.id, category, categoryOrder: leaf?.sortOrder }
}

const noExchange: ExchangeRule[] = [
  { level: 1, enabled: false, points: 0 },
  { level: 2, enabled: false, points: 0 },
  { level: 3, enabled: false, points: 0 },
]

// 只比较和更新换购条件，避免覆盖运营人员同期修改的售价与库存。
export function applyExchangeRules(product: StockedProduct, input: ExchangeUpdate) {
  const before = input?.previous
  if (
    !before ||
    Object.keys(input).some((k) => !['exchangeRules', 'exchangeEnabled', 'previous'].includes(k)) ||
    Object.keys(before).some((k) => !['exchangeRules', 'exchangeEnabled'].includes(k))
  )
    fail(400, '请提交原积分换购规则')
  const previous = exchange(before.exchangeEnabled, before.exchangeRules)
  const current = exchange(product.exchangeEnabled ?? false, product.exchangeRules ?? noExchange)
  if (JSON.stringify(previous) !== JSON.stringify(current)) fail(409, '换购规则已变更，请刷新后重试')
  const rules = exchange(input.exchangeEnabled, input.exchangeRules)
  product.score_onshelf ??= product.exchangeEnabled ? 1 : 0
  product.exchangeEnabled = input.exchangeEnabled
  product.exchangeRules = rules
}

/** 商品编辑和积分商品两个入口共用同一权限和旧值校验。 */
export function checkProductExchange(data: ProductInput, allowed: boolean, product?: StockedProduct) {
  if (data?.exchangeEnabled === undefined && data?.exchangeRules === undefined) return
  const enabled = data.exchangeEnabled ?? product?.exchangeEnabled ?? false
  const desired = exchange(enabled, data.exchangeRules ?? product?.exchangeRules ?? noExchange)
  const current = exchange(product?.exchangeEnabled ?? false, product?.exchangeRules ?? noExchange)
  if (JSON.stringify(desired) === JSON.stringify(current)) return
  if (!allowed) fail(403, '当前账号不能设置积分商品')
  if (product) {
    const previous = data.previousExchange
    if (
      !previous ||
      JSON.stringify(exchange(previous.exchangeEnabled, previous.exchangeRules)) !==
        JSON.stringify(current)
    )
      fail(409, '换购规则已变更，请刷新后重试')
  }
}

export function productFields(
  rows: CategoryRow[],
  data: ProductInput,
  old: StockedProduct | undefined,
  source: 'editor' | 'csv',
) {
  const category = classification(rows, data, old, source)
  const required = !old && data.kind !== undefined
  const price = decimal(data.price, '零售价', 0.01)
  if (typeof data.active !== 'boolean') fail(400, '请选择商品状态')
  const unit =
    data.unit === undefined ? old?.unit : field(data.unit, '单位', 10, data.kind !== undefined)
  if (required && !unit) fail(400, '请填写单位')
  const sex = data.sex === undefined ? old?.sex : data.sex
  if (
    (sex !== undefined || (required && category.kind === 'apparel')) &&
    !['男', '女', '通用'].includes(sex ?? '')
  )
    fail(400, '请选择适用性别')
  const weight = data.weight === undefined ? old?.weight : decimal(data.weight, '重量')
  const originalPrice =
    data.originalPrice === undefined ? old?.originalPrice : decimal(data.originalPrice, '吊牌价')
  if (required && (weight === undefined || originalPrice === undefined))
    fail(400, '请填写商品重量和吊牌价')
  const postage = data.postage === undefined ? (old?.postage ?? 'free') : data.postage
  const delivery = data.delivery === undefined ? (old?.delivery ?? 'both') : data.delivery
  if (!['free', 'template'].includes(postage) || !['both', 'pickup'].includes(delivery))
    fail(400, '请检查邮费与配送方式')
  if (delivery === 'pickup' && postage !== 'free') fail(400, '仅限到店自提的商品须免邮')
  if (postage === 'template' && weight === undefined) fail(400, '按模板计费须填写重量')
  const exchangeEnabled =
    data.exchangeEnabled === undefined ? (old?.exchangeEnabled ?? false) : data.exchangeEnabled
  const images = gallery(data, old)
  return {
    ...category,
    price,
    active: data.active,
    name: field(data.name, '商品名称', 80),
    sex: category.kind === 'apparel' ? sex : undefined,
    weight,
    originalPrice,
    unit,
    material: data.material === undefined ? old?.material : field(data.material, '质地', 80, false),
    image: images[0],
    images,
    description: field(data.description ?? '', '商品说明', 500, false),
    content: data.content === undefined ? (old?.content ?? []) : content(data.content),
    postage,
    delivery,
    commission: commission(
      data.commission === undefined ? (old?.commission ?? { type: 'none', value: 0 }) : data.commission,
      price,
    ),
    rewardPoints:
      data.rewardPoints === undefined
        ? (old?.rewardPoints ?? 0)
        : integer(data.rewardPoints, '返还积分'),
    exchangeEnabled,
    exchangeRules: exchange(
      exchangeEnabled,
      data.exchangeRules === undefined ? (old?.exchangeRules ?? noExchange) : data.exchangeRules,
    ),
  }
}
