import type { Product } from '@weact/api'
import { officeRequest } from '@weact/ui/liveOffice'
import { qrData } from '@weact/ui/qr'
import { productArchive } from './productArchive'

export async function productLinks(product: Product) {
  if (__WEACT_BACKEND__ === 'api') {
    const auth = await officeRequest<{ authenticated: boolean; tenantId: string }>('/auth/status')
    if (!auth.authenticated || !auth.tenantId) throw Error('登录已失效，请重新登录')
    const configured = import.meta.env.VITE_HOME_ORIGIN
    const home = new URL(configured || location.origin)
    if (!configured) home.hostname = home.hostname.replace(/^admin\./i, 'home.')
    if (!/^https?:$/.test(home.protocol) || home.username || home.password)
      throw Error('请核对商城域名配置')
    const page = new URL('/shop/', home)
    page.search = new URLSearchParams({ eid: auth.tenantId }).toString()
    page.hash = '/product/' + encodeURIComponent(product.id)
    const detail = new URL('/Home/ProductView/productShow', home)
    detail.search = new URLSearchParams({ e_id: auth.tenantId, pid: product.id }).toString()
    return {
      links: [
        { name: '总店链接', url: page.href },
        { name: '商品详情页', url: detail.href },
      ],
      qr: await qrData(page.href),
      archive:
        '/Admin/ProductManageRequest/downloadQRCode?' +
        new URLSearchParams({ direct2browser: '1', pid: product.id }),
      hint: 'PNG 指向总店商品页，ZIP 使用后台配置的商品详情页。',
    }
  }
  const domain = 'https://demo.weact.invalid'
  const detail = domain + '/Home/ProductView/productShow?'
  const qr = await qrData(detail + new URLSearchParams({ e_id: 'demo', pid: product.id }))
  return {
    links: [
      {
        name: '总店链接',
        url: product.categoryId
          ? detail +
            new URLSearchParams({ e_id: 'demo', nav_id: product.categoryId, product_id: product.id })
          : '',
      },
      {
        name: '线下商品快照',
        url: domain + '/WeMall/QRCode/product?' + new URLSearchParams({ pid: product.id }),
      },
    ],
    qr,
    archive: URL.createObjectURL(productArchive(product.id, qr)),
    hint: '二维码指向总店商品页。演示使用虚构域名，仅供核对链接和下载，不会访问真实商城。',
  }
}
