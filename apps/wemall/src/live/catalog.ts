import { directoryMall, type MallApi, type MallProduct, type Store, type MallGuide } from '@weact/api'
import type { ShopContext } from './context'

interface Row {
  product_id: string
  product_name: string
  nav_id: string
  current_price: number
  original_price?: number
  product_type: number
  macro_path?: string
  html_description?: string
  units?: string
  present_score?: number
}
interface Variant {
  product_id: string
  sku_id: string
  product_color: string
  product_size: string
  available: number
  product_number: string
  nav_name: string
  logistics: number
  postage: number
  present_score: number
  is_new: number
  is_feature: number
  is_preferential: number
}
interface Detail {
  product: Row
  images: { macro_path: string }[]
}

export function catalogProduct(
  storeId: string,
  row: Row,
  skus: Variant[],
  images: string[] = [],
): MallProduct {
  const sku = skus[0]
  const tags: MallProduct['tags'] = []
  if (sku?.is_feature) tags.push('feature')
  if (sku?.is_new) tags.push('new')
  if (sku?.is_preferential) tags.push('preferential')
  const kind = row.product_type === 2 ? 'apparel' : 'general'
  const image = row.macro_path || images[0] || ''
  return {
    id: row.product_id,
    storeId,
    code: sku?.product_number || row.product_id,
    name: row.product_name,
    price: Number(row.current_price),
    originalPrice: row.original_price,
    categoryId: row.nav_id,
    category: sku?.nav_name || '其他',
    tags,
    kind,
    image,
    images: images.length ? images : image ? [image] : [],
    description: '',
    content: [],
    unit: row.units,
    rewardPoints: row.present_score || sku?.present_score || 0,
    delivery: sku?.logistics === 1 ? 'pickup' : 'both',
    postage: sku?.postage === 1 ? 'template' : 'free',
    skus: skus.map((v, index) => ({
      id: v.sku_id,
      size: v.product_size || '',
      color: v.product_color || '默认',
      sortOrder: index,
      stock: Math.max(0, v.available || 0),
    })),
  }
}

/** 不渲染商家提交的 HTML，保留纯文本、标题和合法的站内或网络图片。 */
function description(html: string): MallProduct['content'] {
  const template = document.createElement('template')
  template.innerHTML = html
  template.content
    .querySelectorAll('script,style,iframe,object,noscript')
    .forEach((node) => node.remove())
  const result: MallProduct['content'] = []
  function collect(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.textContent?.trim()
      if (value) result.push({ type: 'text', value })
    } else if (node instanceof HTMLImageElement) {
      const src = node.getAttribute('src')
      if (src && /^(https?:\/\/|\/(?!\/))/i.test(src)) result.push({ type: 'image', value: src })
    } else if (node instanceof Element && /^H[1-6]$/.test(node.tagName)) {
      result.push({ type: 'heading', value: node.textContent || '' })
    } else node.childNodes.forEach(collect)
  }
  collect(template.content)
  return result
}

export function liveCatalog(
  ctx: ShopContext,
): Pick<MallApi, 'directory' | 'stores' | 'guides' | 'selectGuide' | 'products' | 'product'> {
  const { mall, eid, sid, request } = ctx
  const path = mall === 'Home' ? '/Home/ProductView/' : '/WeMall/Product/'
  const directory = directoryMall(ctx.opts)
  const read = async <T>(op: string, q: URLSearchParams) =>
    (await request<{ data: T }>(path + op + '?' + q)).data
  async function variants(rows: Row[]) {
    const map = new Map<string, Variant[]>()
    if (!rows.length) return map
    const q = new URLSearchParams({ sid })
    rows.forEach((r) => q.append('pid', r.product_id))
    for (const variant of await read<Variant[]>('saleVariants', q)) {
      const group = map.get(variant.product_id) || []
      group.push(variant)
      map.set(variant.product_id, group)
    }
    return map
  }
  const guides = async (storeId: string): Promise<MallGuide[]> => {
    const { guidelist, myguide } = await directory.detail(eid, storeId)
    return guidelist.map(
      (g: {
        guide_id: string
        guide_name: string
        nickname: string
        signature?: string
        headimg?: string
      }) => ({
        id: g.guide_id,
        name: g.guide_name || g.nickname,
        nickname: g.nickname,
        storeId,
        version: 0,
        level: '普通',
        role: '普通导购',
        avatar: g.headimg,
        introduction: g.signature || '',
        selected: myguide.includes(g.guide_id),
        hasPreference: myguide.length > 0,
      }),
    )
  }
  return {
    directory,
    async stores() {
      const online: Store = { id: 'online', name: '云总店', region: '' }
      if (!sid) return [online]
      const { store } = await directory.detail(eid, sid)
      return [{ id: sid, name: store.subbranch_name, region: store.subbranch_address }, online]
    },
    guides,
    async selectGuide(storeId, selection) {
      if (storeId !== sid || !selection.guideId) throw Error('请选择本店导购')
      await request(
        '/WeMall/CustomerRequest/selectGuide',
        new URLSearchParams({ eid, sid, gid: selection.guideId }),
      )
      return guides(storeId)
    },
    async products(storeId) {
      const products = new Map<string, MallProduct>()
      for (let offset = 0; ; offset += 100) {
        const rows = await read<Row[]>(
          'productList',
          new URLSearchParams({ eid, sid, nextstart: String(offset), perpage: '100' }),
        )
        const grouped = await variants(rows)
        for (const row of rows)
          products.set(row.product_id, catalogProduct(storeId, row, grouped.get(row.product_id) || []))
        if (rows.length < 100) return [...products.values()]
      }
    },
    async product(storeId, pid) {
      const detail = await read<Detail>(
        mall === 'Home' ? 'productShow' : 'productDetail',
        new URLSearchParams({ eid, sid, pid }),
      )
      const grouped = await variants([detail.product])
      const p = catalogProduct(
        storeId,
        detail.product,
        grouped.get(pid) || [],
        detail.images.map((i) => i.macro_path).filter(Boolean),
      )
      if (detail.product.html_description) p.content = description(detail.product.html_description)
      return p
    },
  }
}
