import type { DishForm, Profile } from '@weact/api'
import type { Ledger } from './fixtures'
import { fail } from './productRules'
import { sharedLedger } from './ledger'
import { createMockApi } from './engine'
type Entry = { id: string; form: DishForm; off: number; popular: boolean; removed?: boolean }
const navs = [
  ['coffee', '咖啡'],
  ['bakery', '烘焙'],
  ['tea', '茶饮'],
]
function catalog(db: Ledger, profile?: Profile) {
  if (
    !profile ||
    profile.scope !== 'admin' ||
    profile.storeId !== 'cafe-cloud' ||
    !profile.permissions.includes('office:dishes')
  )
    fail(403, '仅餐饮商家可维护本企业菜品')
  return (db.merchantDishes ??= [
    {
      id: 'demo-latte',
      form: {
        cna: '山岚拿铁',
        cun: 'coffee',
        cct: '1',
        cuu: '1',
        una: '杯',
        cpr: '28',
        mpr: '25',
        brd: '浓缩咖啡与鲜奶',
        des: '奶香柔和，现磨制作',
        crl: '4',
        chl: '-1',
        checked: '1',
        mip: '/demo/latte',
        mii: '/demo/latte',
      },
      off: 0,
      popular: true,
    },
  ])
}
export type MerchantCatalog = Entry[]
// Java 列表没有完整编辑字段。仅演示从本租户表单快照回填，禁止用缺省值覆盖真实菜品。
export async function dishEditor(storage: Storage, token: string) {
  const actor = await createMockApi('admin', () => token, storage).me()
  const items = catalog(sharedLedger(storage).snapshot(), actor).filter((x) => !x.removed)
  return { navs, items }
}
export function handleDish(
  db: Ledger,
  profile: Profile | undefined,
  op: string,
  method: string,
  params: URLSearchParams,
) {
  const dishes = catalog(db, profile)
  const value = (key: string, defaults = '') => params.get(key) ?? defaults
  const active = dishes.filter((x) => !x.removed)
  if (['read', 'searchCate'].includes(op)) {
    if (!['GET', 'POST'].includes(method)) fail(405, '查询方式不符')
    const page = Number(value('page', '1')),
      size = Number(value('rows', '20'))
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      !Number.isInteger(size) ||
      size < 1 ||
      size > 100 ||
      page > 100000
    )
      fail(400, '请检查页码')
    const list = active.filter((x) => x.form.cna.includes(value('searchcontent')))
    return {
      total: list.length,
      rows: list.slice((page - 1) * size, page * size).map(({ id, off, form: f }) => ({
        cate_id: id,
        nav_id: f.cun,
        cate_name: f.cna,
        price: +f.cpr,
        member_price: +f.mpr,
        off_shell: off,
        unit_name: f.una,
        hot_level: +f.chl,
      })),
    }
  }
  if (method !== 'POST') fail(405, '请使用 POST 表单')
  const must = (key: string, n: number) => {
    const v = value(key).trim()
    if (!v || value(key).length > n) fail(400, '请检查 ' + key)
    return v
  }
  if (['addCateConfirm', 'editCateConfirm'].includes(op)) {
    const id = params.has('cid') ? must('cid', 32) : crypto.randomUUID().replaceAll('-', '')
    const cun = must('cun', 32),
      cna = must('cna', 50)
    if (cun === 'root') fail(409, '请把菜品挂到本商家的叶子导航')
    if (!navs.some(([key]) => key === cun)) fail(404, '未找到当前商家的导航')
    const price = (s: string) => {
      if (!/^\d+(\.\d{1,2})?$/.test(s) || Number(s) > 9999999.99)
        fail(400, '价格应在 0 至 9999999.99 元之间，最多两位小数')
      return s
    }
    const previous = active.find((x) => x.id === id)
    const cover = (key: 'mip' | 'mii') => {
      const path = value(key, previous?.form[key])
      if (
        path &&
        (!path.startsWith('/') ||
          path.startsWith('//') ||
          path.includes('..') ||
          path.includes('\\') ||
          path.length > 255)
      )
        fail(400, '封面必须为站内资源路径')
      return path
    }
    const form: DishForm = {
      cna,
      cun,
      cct: value('cct', '0'),
      cuu: value('cuu', '0'),
      una: value('una'),
      cpr: price(value('cpr')),
      mpr: price(value('mpr', '0')),
      brd: value('brd'),
      des: value('des'),
      crl: value('crl', '0'),
      chl: value('chl', '0'),
      checked: value('checked') === '1' ? '1' : '0',
      mip: cover('mip'),
      mii: cover('mii'),
    }
    if (op === 'addCateConfirm') {
      if (dishes.some((x) => x.id === id)) fail(409, '菜品编号已存在')
      dishes.unshift({ id, form, off: 1, popular: false })
    } else {
      if (!previous) fail(404, '未找到当前商家的菜品')
      previous.form = form
    }
    return { errCode: 0, cate_id: id }
  }
  const group = [...new Set(must('rowdata', 3300).split(','))].map(
    (id) => active.find((x) => x.id === id) ?? fail(404, '未找到当前商家的菜品'),
  )
  for (const item of group) {
    if (op === 'cateFromShelf' && ['on', 'off'].includes(value('type')))
      item.off = Number(value('type') === 'off')
    else if (op === 'cateMarkPop' && ['ok', 'no'].includes(value('lable')))
      item.popular = value('lable') === 'ok'
    else if (op === 'delCate') item.removed = true
    else fail(400, '操作或状态不正确')
  }
  return { errCode: 0, errMsg: 'ok' }
}
