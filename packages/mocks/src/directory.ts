import type { ShopRecord, ShopForm, LocatedShop } from '@weact/api'
import { branches, type Ledger } from './fixtures'
import { mallGuides } from './guides'
import { fail } from './inventory'
import { onShelf } from './shelf'
type Row = ShopRecord & { add_time: number; e_id: string; latest_modify: number; is_del: number }
export type ShopState = Row[]
const fields = {
  sn: 'subbranch_name',
  sc: 'subbranch_code',
  sm: 'manager',
  sp: 'contact_number',
  prov: 'province',
  city: 'city',
  area: 'county',
  addr: 'subbranch_address',
  lngx: 'longitude',
  laty: 'latitude',
  sd: 'subbranch_description',
  lop: 'image_path',
  sip: 'signs_path',
} as const
function create(id: string, time: number): Row {
  return {
    subbranch_id: id,
    subbranch_brand: '素川服饰',
    subbranch_name: '',
    subbranch_code: '',
    manager: '',
    contact_number: '',
    province: '',
    city: '',
    county: '',
    longitude: '',
    longtitude: '',
    latitude: '',
    image_path: '',
    signs_path: '',
    subbranch_address: '',
    subbranch_description: '',
    subbranch_type: null,
    closed_status: 0,
    add_time: time,
    latest_modify: time,
    e_id: 'demo',
    is_del: 0,
  }
}
export function directory(db: Ledger) {
  return (
    db.shopDirectory ??
    branches.map(({ id, name }, i) => {
      const [province, city, county, longitude, latitude] = [
        ['浙江省', '金华市', '婺城区', '119.64', '29.08'],
        ['浙江省', '杭州市', '拱墅区', '120.16', '30.28'],
        ['上海市', '上海市', '静安区', '121.45', '31.23'],
      ][i]
      return {
        ...create(id, 1700000000 - i),
        subbranch_name: name,
        subbranch_code: 'SC0' + (i + 1),
        province,
        city,
        county,
        longitude,
        latitude,
        longtitude: longitude,
        subbranch_address: city + county + '示例街 ' + (i + 1) + ' 号',
        subbranch_description: '素川服饰 · ' + name,
        subbranch_type: 1,
      }
    })
  )
}
export function openShop(db: Ledger, sid: string) {
  return (
    sid === 'online' ||
    directory(db).some(
      (s) => s.e_id === 'demo' && s.subbranch_id === sid && !s.closed_status && !s.is_del,
    )
  )
}
const searchable = [
  'subbranch_id',
  'subbranch_name',
  'subbranch_code',
  'subbranch_address',
  'manager',
  'contact_number',
  'province',
  'city',
  'county',
]
export function manageDirectory(db: Ledger, op: string, f: Partial<ShopForm> & Record<string, string>) {
  const rows = (db.shopDirectory ??= directory(db))
  const owned = rows.filter((r) => r.e_id === 'demo' && !r.is_del)
  if (op === 'readSubbranches' || op === 'searchSubbranch') {
    const key = f.searchcondition ?? 'subbranch_name',
      sort = f.sort ?? 'add_time'
    if (
      !searchable.includes(key) ||
      ![...searchable, 'add_time', 'latest_modify', 'closed_status'].includes(sort)
    )
      fail(400, '不支持此查询或排序字段')
    const page = Math.max(1, Number(f.page || 1)),
      n = Math.min(100, Math.max(1, Number(f.rows || 10)))
    const hits = owned.filter((r) => String(r[key as keyof Row] ?? '').includes(f.searchcontent || ''))
    hits.sort(
      (a, b) =>
        String(a[sort as keyof Row]).localeCompare(String(b[sort as keyof Row]), 'zh-CN', {
          numeric: true,
        }) * (f.order === 'desc' ? -1 : 1),
    )
    return { total: hits.length, rows: hits.slice((page - 1) * n, page * n) }
  }
  const current = () => owned.find((r) => r.subbranch_id === f.sid) ?? fail(404, '门店不存在')
  if (op === 'delSubbranch') {
    const row = current(),
      id = row.subbranch_id
    if (
      db.guides?.records.some((g) => g.storeId === id) ||
      db.catalog.some((p) => p.byStore[id] !== undefined) ||
      db.orders.some((o) => o.storeId === id) ||
      db.meals?.orders.some((o) => o.branchId === id && !o.deleted)
    )
      fail(409, '此店有导购、商品或订单，可改为停业')
    row.is_del = 1
    return { errCode: 0 }
  }
  if (op === 'closeSubbranch') {
    const row = current()
    const closed = f.closed == null ? 1 - row.closed_status : Number(f.closed)
    if (closed !== 1 && closed !== 0) return fail(400, '营业状态只接受 0 或 1')
    row.closed_status = closed
    return { status: 1, closed_status: closed }
  }
  const add = op === 'addSubbranchConfirm'
  if (!add && op !== 'editSubbranchConfirm') return fail(404, '未找到接口')
  const sid = f.sid || crypto.randomUUID().replaceAll('-', '')
  if (add && (!/^[A-Za-z0-9_-]{1,32}$/.test(sid) || !f.sn?.trim())) fail(400, '请提供有效的门店信息')
  if (add && rows.some((s) => s.subbranch_id === sid)) fail(409, '门店编号已存在')
  const now = Math.floor(Date.now() / 1000)
  const row = add ? create(sid, now) : current()
  if (f.sn !== undefined && !f.sn.trim()) fail(400, '门店名称不能为空')
  for (const key of ['lngx', 'laty'])
    if (
      f[key] &&
      (!Number.isFinite(Number(f[key])) || Math.abs(Number(f[key])) > (key === 'lngx' ? 180 : 90))
    )
      fail(400, '坐标超出范围')
  if (f.ct && !/^-?\d{1,8}$/.test(f.ct)) fail(400, '分店类型无效')
  if (f.ct !== undefined) row.subbranch_type = f.ct ? Number(f.ct) : null
  for (const [key, field] of Object.entries(fields)) if (f[key] !== undefined) row[field] = f[key]
  if (f.lngx !== undefined) row.longtitude = f.lngx
  row.latest_modify = now
  if (add) rows.push(row)
  return add ? { status: 1, sid } : { status: 1 }
}
export function customerDirectory(db: Ledger, op: string, q: URLSearchParams, customerId: string) {
  const error = (errCode: number, errMsg: string) => ({ errCode, errMsg })
  const rows = directory(db).filter((r) => r.e_id === q.get('eid') && !r.is_del && !r.closed_status)
  if (op === 'storeDetail') {
    const shop = rows.find((s) => s.subbranch_id === q.get('sid'))
    if (!shop) return error(10004, '门店不存在或已停业')
    const {
      subbranch_id,
      subbranch_name,
      subbranch_brand,
      subbranch_address,
      subbranch_description,
      image_path,
    } = shop
    const staff = branches.some((s) => s.id === subbranch_id)
      ? mallGuides(db, customerId, subbranch_id)
      : []
    const products = db.catalog
      .filter((p) => p.byStore[subbranch_id] && onShelf(p, subbranch_id))
      .slice(0, 10)
    return {
      errCode: 0,
      errMsg: 'ok',
      data: {
        store: {
          subbranch_id,
          subbranch_name,
          subbranch_brand,
          subbranch_address,
          subbranch_description,
          image_path,
        },
        guidelist: staff.map((g) => ({
          guide_id: g.id,
          guide_name: g.name,
          nickname: g.nickname,
          signature: g.introduction,
          headimg: '',
          star_level: null,
        })),
        myguide: !customerId ? [] : staff.filter((g) => g.selected).map((g) => g.id),
        productlist: products.map((p) => ({
          product_id: p.id,
          product_name: p.name,
          current_price: p.price,
        })),
      },
    }
  }
  const position = q.has('longitude') || q.has('latitude')
  const lng = Number(q.get('longitude')),
    lat = Number(q.get('latitude'))
  if (
    position &&
    (!q.get('longitude') ||
      !q.get('latitude') ||
      !Number.isFinite(lng + lat) ||
      Math.abs(lng) > 180 ||
      Math.abs(lat) > 90)
  )
    return error(10002, '经纬度须同时提供且在有效范围内')
  const rad = Math.PI / 180
  const list: LocatedShop[] = rows
    .sort((a, b) => b.add_time - a.add_time || a.subbranch_id.localeCompare(b.subbranch_id))
    .map(({ subbranch_id, subbranch_name, subbranch_address, longitude, latitude, image_path }) => {
      const item: LocatedShop = {
        subbranch_id,
        subbranch_name,
        subbranch_address,
        longitude,
        latitude,
        image_path,
      }
      if (position && latitude && longitude) {
        const cos =
          Math.sin(lat * rad) * Math.sin(Number(latitude) * rad) +
          Math.cos(lat * rad) *
            Math.cos(Number(latitude) * rad) *
            Math.cos((lng - Number(longitude)) * rad)
        item.distance = 6371000 * Math.acos(Math.min(1, Math.max(-1, cos)))
      }
      return item
    })
  if (position)
    list.sort(
      (a, b) =>
        (a.distance ?? Infinity) - (b.distance ?? Infinity) ||
        a.subbranch_id.localeCompare(b.subbranch_id),
    )
  const offset = Math.max(0, Number(q.get('nextstart') || 0))
  return { errCode: 0, errMsg: 'ok', data: list.slice(offset, offset + 50) }
}

// 离线演示以浏览器内的 PNG 代替媒体服务器返回的相对地址，不向外发送图片。
export async function shopUpload(form?: FormData) {
  const files: Blob[] = []
  form?.forEach((v) => {
    if (v instanceof Blob) files.push(v)
  })
  const bad = (errMsg: string) => ({ errCode: 10001, errMsg, data: [] })
  if (files.length !== 1) return bad('请每次上传一张图片')
  const file = files[0]
  if (!file.size || file.size > 1500000) return bad('单张图片不能超过 1500000 字节')
  try {
    const img = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 640 / Math.max(img.width, img.height))
    canvas.width = Math.max(1, Math.round(img.width * scale))
    canvas.height = Math.max(1, Math.round(img.height * scale))
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    img.close()
    const src = canvas.toDataURL('image/png')
    return {
      errCode: 0,
      errMsg: 'ok',
      data: { imgId: crypto.randomUUID(), uploadpath: src, wifipath: src, nowifipath: src },
    }
  } catch {
    return bad('请上传有效的图片')
  }
}
