import type { CouponCampaign, CouponDraft, MerchantApi, Product, Profile, Store } from '@weact/api'
import { spring, type WireOptions } from '../../../../packages/api/src/trade'

type Template = {
  coupon_id: string
  coupon_name: string
  coupon_type: 1 | 2 | 3
  o2o_type: 1 | 2 | 3
  circulation: number
  publish_amount: number
  denomination: number
  discount: number
  special_price: number
  lowest_consume: number
  original_price_only: number
  obsolete_type: number
  obsolete_countdown: number
  start_time?: string
  end_time?: string
  advertise: string
  instruction: string
  remark: string
  coupon_cover?: string
}
type Goods = {
  product_id: string
  product_name: string
  product_number: string
  nav_id?: string
  nav_name?: string
  parent_id?: string
}
type Branch = { subbranch_id: string; subbranch_name: string }
export const claimFields = {
  coupon_name: '优惠券名称',
  coupon_sncode: '券号',
  customer_name: '会员姓名',
  account: '会员账号',
  customer_id: '会员编号',
} as const
export type ClaimField = keyof typeof claimFields
export type Claim = {
  coupon_id: string
  coupon_name: string
  coupon_sncode: string
  account: string
  used_for?: string
  remark?: string
  customercoupon_id: string
  customer_id: string
  customer_name: string
  get_time: string
  is_used: number
  used_time?: string
  used_subbranch?: string
  used_remark?: string
}
type Grid<T> = { total: number; rows: T[] }
export type CouponProduct = Pick<Product, 'id' | 'name' | 'code' | 'category'> & { path?: string[] }
export type CouponStore = Pick<Store, 'id' | 'name'>

const root = '/Admin/CouponRequest/'
function iso(s?: string) {
  if (!s) return ''
  const t = Date.parse(s.trim().replace(' ', 'T') + '+08:00')
  return Number.isNaN(t) ? '' : new Date(t).toISOString()
}
const local = (date: string) => new Date(Date.parse(date) + 8 * 3600000).toISOString().slice(0, 19)
function campaign(t: Template, claimed: number): CouponCampaign {
  const type = ({ 1: 'cash', 2: 'discount', 3: 'special' } as const)[t.coupon_type]
  const startsAt = iso(t.start_time),
    endsAt = iso(t.end_time)
  const now = Date.now()
  return {
    id: t.coupon_id,
    name: t.coupon_name,
    kind: type,
    channel: ({ 1: 'offline', 2: 'online', 3: 'both' } as const)[t.o2o_type],
    value: type === 'cash' ? t.denomination : type === 'discount' ? t.discount / 10 : t.special_price,
    threshold: t.lowest_consume,
    limit: t.publish_amount,
    startsAt,
    endsAt,
    daysAfterClaim: t.obsolete_type === 1 ? t.obsolete_countdown : undefined,
    ownStoreOnly: t.circulation === 2 || t.circulation === 4,
    originalOnly: t.original_price_only === 1,
    status:
      t.obsolete_type === 0 && now >= Date.parse(endsAt)
        ? 'ended'
        : t.publish_amount > 0 && claimed >= t.publish_amount
          ? 'exhausted'
          : t.obsolete_type === 0 && Date.parse(startsAt) > now
            ? 'upcoming'
            : 'active',
    claimed,
    used: NaN,
    locked: NaN,
    storeIds: [],
    productIds: [],
    cover: t.coupon_cover,
    advertise: t.advertise,
    instruction: t.instruction,
    internalRemark: t.remark,
  }
}

export function couponFields(draft: CouponDraft, cover = '') {
  if ((draft.perClaim ?? 1) !== 1 || draft.maxRecipients)
    throw Error('当前每位会员限领一张，不可单独限制人数')
  if (draft.channel === 'online' && (draft.storeIds.length || draft.ownStoreOnly))
    throw Error('仅商城券不支持指定门店')
  if (draft.channel === 'offline' && !draft.storeIds.length) throw Error('请指定线下门店')
  const stepfirst = {
    ctype: { cash: 1, discount: 2, special: 3 }[draft.kind],
    o2otype: { offline: 1, online: 2, both: 3 }[draft.channel],
    o2oshoptype: (draft.storeIds.length ? 3 : 1) + Number(draft.ownStoreOnly),
    pricelimit: Number(draft.originalOnly),
  }
  const stepsecond = {
    coupon_name: draft.name,
    denomination: draft.kind === 'cash' ? draft.value : 0,
    discount: draft.kind === 'discount' ? Math.round(draft.value * 10) : 100,
    special_price: draft.kind === 'special' ? draft.value : 0,
    lowest_consume: draft.threshold,
    publish_amount: draft.limit,
    limit_perget: 1,
    ...(draft.daysAfterClaim
      ? { obsolete_type: 1, obsolete_countdown: draft.daysAfterClaim }
      : { obsolete_type: 0, start_time: local(draft.startsAt), end_time: local(draft.endsAt) }),
    instruction: draft.instruction,
    advertise: draft.advertise,
    remark: draft.internalRemark,
    imgpath: cover,
  }
  return new URLSearchParams({
    stepfirst: JSON.stringify(stepfirst),
    stepsecond: JSON.stringify(stepsecond),
    pids: draft.productIds.join(','),
    sids: draft.storeIds.join(','),
  })
}

export function couponProducts(catalog: Goods[], categories: Goods[]): CouponProduct[] {
  const nodes = new Map(categories.map((c) => [c.nav_id, c]))
  return catalog.map((g) => {
    const path: string[] = []
    const seen = new Set<string>()
    let id = g.nav_id
    while (id && id !== '-1') {
      if (seen.has(id)) throw Error('发现循环分类，请检查商品导航')
      seen.add(id)
      const node = nodes.get(id)
      path.unshift(node?.nav_name || g.nav_name || '未分类')
      id = node?.parent_id
    }
    return {
      id: g.product_id,
      name: g.product_name,
      code: g.product_number || g.product_id,
      category: path.join(' / ') || g.nav_name || '未分类',
      path,
    }
  })
}
export function couponSource(
  profile: Profile,
  api: MerchantApi,
  wire: WireOptions = { token: () => '' },
) {
  const demo = __WEACT_BACKEND__ !== 'api'
  const allowed =
    profile.scope === 'admin' && profile.permissions.includes(demo ? 'coupon:manage' : 'coupons')
  const request = spring(wire, (session) => {
    if (session.role !== 'MERCHANT' || !session.userId || session.tenantId !== profile.brand)
      throw Error('商户已切换，请重新登录')
  })
  async function pages<T>(
    method: string,
    key: keyof T,
    params: Record<string, string> = {},
  ): Promise<T[]> {
    const rows = new Map<unknown, T>()
    let total: number | undefined
    for (let page = 1; ; page++) {
      const data = await request<Grid<T>>(
        root + method,
        new URLSearchParams({ ...params, page: String(page), rows: '250' }),
      )
      total ??= data.total
      if (
        !Number.isSafeInteger(total) ||
        total < 0 ||
        total !== data.total ||
        !Array.isArray(data.rows) ||
        data.rows.length !== Math.min(250, total - rows.size)
      )
        throw Error('优惠券数据已变更，请刷新重试')
      for (const item of data.rows) {
        if (!item[key] || rows.has(item[key])) throw Error('优惠券记录重复，请刷新核对')
        rows.set(item[key], item)
      }
      if (rows.size === total) return [...rows.values()]
    }
  }
  async function load() {
    if (!allowed) throw Error('暂无优惠券管理权限')
    if (demo) {
      const [list, records, stores, products] = await Promise.all([
        api.coupons(),
        api.couponRecords(),
        api.stores(),
        api.products(),
      ])
      return { list, records, stores, products }
    }
    // 摘要仅覆盖最近 200 个活动，未返回的活动按需打开详情，不把未知计作零。
    const [templates, summary] = await Promise.all([
      pages<Template>('readMyCoupon', 'coupon_id'),
      request<{ data: { coupon_id: string; claimed: number }[] }>(root + 'readMyCoupon'),
    ])
    const claimed = new Map(summary.data.map((row) => [row.coupon_id, row.claimed]))
    const list = templates.map((t) => campaign(t, claimed.get(t.coupon_id) ?? NaN))
    return { list, records: [], stores: [], products: [] }
  }
  async function choices() {
    const [shops, goods, categories] = await Promise.all([
      pages<Branch>('subbranchInit', 'subbranch_id'),
      pages<Goods>('catalog', 'product_id'),
      pages<Goods>('getTreeProduct', 'nav_id', { id: '-1' }),
    ])
    return {
      stores: shops.map((s) => ({ id: s.subbranch_id, name: s.subbranch_name })),
      products: couponProducts(goods, categories),
    }
  }
  async function detail(row: CouponCampaign) {
    const query = { coupon_id: row.id }
    const [shops, goods, claims] = await Promise.all([
      pages<Branch>('couponUsedSubbranch', 'subbranch_id', query),
      pages<Goods>('couponUsedProduct', 'product_id', query),
      pages<Claim>('readUserCoupon', 'customercoupon_id', query),
    ])
    const updated: CouponCampaign = {
      ...row,
      storeIds: shops.map((s) => s.subbranch_id),
      productIds: goods.map((g) => g.product_id),
      claimed: claims.length,
      used: claims.filter((c) => c.is_used === 1).length,
      recipients: claims.map((c) => ({
        name: c.customer_name,
        customerId: c.customer_id,
        storeId: c.used_subbranch || '—',
        claimedAt: iso(c.get_time),
        count: 1,
        used: Number(c.is_used === 1),
      })),
    }
    return {
      updated,
      stores: shops.map((s) => ({ id: s.subbranch_id, name: s.subbranch_name })),
      products: couponProducts(goods, []),
    }
  }
  async function publish(draft: CouponDraft) {
    if (!allowed) throw Error('暂无优惠券管理权限')
    if (demo) return api.createCoupon(draft)
    let path = ''
    if (draft.cover) {
      if (!/^data:image\/(png|jpeg|webp);base64,/.test(draft.cover)) throw Error('请重新选择图片')
      const blob = await (await fetch(draft.cover)).blob()
      const form = new FormData()
      form.append('file', blob, 'cover.' + blob.type.split('/')[1])
      const result = await request<{ data: { uploadpath: string } }>(root + 'singleUploadHandle', form)
      path = result.data.uploadpath
      if (!path) throw Error('未取得券封面回执')
    }
    const result = await request<{ status: number; coupon_id: string }>(
      root + 'addCouponConfirm',
      couponFields(draft, path),
    )
    if (result.status !== 1 || !result.coupon_id) throw Error('发券结果待核对，请刷新后确认')
  }
  async function claims(field: ClaimField, term: string, page: number, couponId = '') {
    if (demo || !allowed) throw Error('暂无领券记录查看权限')
    if (!Object.hasOwn(claimFields, field) || !Number.isSafeInteger(page) || page < 1)
      throw Error('请核对查询条件')
    const result = await request<Grid<Claim>>(
      root + 'readUserCoupon',
      new URLSearchParams({
        coupon_id: couponId,
        searchcondition: field,
        searchcontent: term.trim(),
        page: String(page),
        rows: '10',
      }),
    )
    if (
      !Number.isSafeInteger(result.total) ||
      result.total < 0 ||
      !Array.isArray(result.rows) ||
      result.rows.some((row) => !row.customercoupon_id || (couponId && row.coupon_id !== couponId))
    )
      throw Error('领券记录不匹配，请刷新核对')
    return result
  }
  async function remove(id: string, confirmation: string) {
    if (demo || !allowed) throw Error('暂无模板删除权限')
    if (!id || confirmation.trim() !== id) throw Error('活动编号不匹配')
    const receipt = await request<{ data: string }>(
      root + 'delMyCoupon',
      new URLSearchParams({ coupon_id: id }),
    )
    if (receipt.data !== id) throw Error('删除结果待核对，请刷新后确认')
  }
  // Java delMyCoupon 会删除模板，与仅停止发放并保留持券人权益的操作不等价。
  return {
    demo,
    allowed,
    load,
    choices,
    detail,
    publish,
    claims,
    remove: demo ? undefined : remove,
    stop: demo ? api.stopCoupon : undefined,
  }
}
export type CouponSource = ReturnType<typeof couponSource>
