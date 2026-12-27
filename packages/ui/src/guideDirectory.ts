import type { Guide, GuideDraft, MerchantApi, Profile, Store } from '@weact/api'
import { officeRequest } from './liveOffice'
import { isoTime, officeStores, pageSize, type Page } from './directoryOffice'

export type Shop = Pick<Store, 'id' | 'name'>
type Staff = {
  guide_id: string
  guide_name: string
  subbranch_id: string
  subbranch_name: string
  nickname?: string
  guide_number?: string
  account: string
  cellphone?: string
  guide_level?: number
  guide_type?: number
  add_time?: number
  birthday?: string
  sex?: number
}
type StaffOrder = {
  order_id: string
  visual_number?: string
  order_time: number
  subbranch_id: string
  is_payed: number
  pay_indeed: number
}
export type StaffSale = { number: string; createdAt: string; storeName: string; amount?: number }
type AccountGuide = Pick<
  Guide,
  | 'id'
  | 'storeId'
  | 'storeName'
  | 'number'
  | 'name'
  | 'nickname'
  | 'phone'
  | 'createdAt'
  | 'birthday'
  | 'sex'
> & {
  account: string
  typeCode: number
  levelCode: number
}
export type GuideRow = Guide | AccountGuide
export type LoginForm = { account: string; password: string; level: string; typeCode: number }
const root = '/Admin/GuideManageRequest/'

export const guideFields: Record<string, string> = {
  guide_name: '导购姓名',
  guide_number: '工号',
  account: '登录账号',
  cellphone: '手机号',
  subbranch_name: '完整门店名称',
}
type Search = { key: string; term: string }
const accountActions = {
  async search(page: number, q: Search): Promise<Page<AccountGuide>> {
    const params = new URLSearchParams({
      page: String(page),
      rows: String(pageSize),
      searchcondition: q.key,
      searchcontent: q.term.trim(),
    })
    const result = await officeRequest<Page<Staff>>(root + 'read?' + params)
    return {
      total: result.total,
      rows: result.rows.map((g) => ({
        id: g.guide_id,
        name: g.guide_name || '',
        account: g.account || '',
        nickname: g.nickname || '',
        storeId: g.subbranch_id,
        storeName: g.subbranch_name || g.subbranch_id,
        number: g.guide_number || '',
        phone: g.cellphone || '',
        typeCode: g.guide_type ?? 0,
        levelCode: g.guide_level ?? 1,
        birthday: g.birthday || '',
        sex: g.sex === 1 ? '男' : g.sex === 2 ? '女' : '未填写',
        createdAt: isoTime(g.add_time),
      })),
    }
  },
  async orders(id: string, stores: Shop[]): Promise<StaffSale[]> {
    const r = await officeRequest<{ data: { detaillist: StaffOrder[] } }>(
      root + 'getGuideOrder?' + new URLSearchParams({ gid: id }),
    )
    return r.data.detaillist.map((o) => ({
      number: o.visual_number || o.order_id,
      createdAt: isoTime(o.order_time),
      storeName: stores.find((s) => s.id === o.subbranch_id)?.name || o.subbranch_id,
      amount: o.is_payed ? o.pay_indeed : undefined,
    }))
  },
  async leave(id: string) {
    const r = await officeRequest<{ count: number }>(root + 'del', new URLSearchParams({ rowgdata: id }))
    if (r.count !== 1) throw Error('导购状态已变化，请刷新')
  },
  async save(data: GuideDraft, login: LoginForm, guide?: GuideRow) {
    if (!data.name || !data.storeId || !/^[A-Za-z0-9_@.+-]{1,32}$/.test(login.account))
      throw Error('请核对实体门店、姓名和登录账号')
    if (
      (!guide || login.password) &&
      (!login.password.trim() ||
        [...login.password].length < 12 ||
        new TextEncoder().encode(login.password).length > 72 ||
        login.password.toLowerCase() === login.account.toLowerCase())
    )
      throw Error('请设置与账号不同的独立口令，至少 12 个字符、最多 72 字节')
    const body = new URLSearchParams({
      gac: login.account,
      gsi: data.storeId,
      gna: data.name,
      gni: data.nickname,
      gnu: data.number,
      gph: data.phone,
      gls: login.level,
      gts: String(login.typeCode),
    })
    if (guide) body.set('gid', guide.id)
    if (login.password) body.set('password', login.password)
    // 未改动的可选字段不回写，避免覆盖旧档案中未知的枚举值。
    if (data.birthday !== (guide?.birthday || '')) body.set('gbd', data.birthday)
    if (data.sex !== (guide?.sex || '未填写'))
      body.set('gss', data.sex === '男' ? '1' : data.sex === '女' ? '2' : '')
    const r = await officeRequest<{ guide_id: string }>(
      root + (guide ? 'editGuideCfm' : 'addGuideCfm'),
      body,
    )
    if (!r.guide_id || (guide && r.guide_id !== guide.id)) throw Error('请刷新核对导购资料')
  },
}

export function guideDirectory(
  api: MerchantApi,
  profile: Profile,
  remote = __WEACT_BACKEND__ === 'api',
) {
  const branch = profile.scope === 'subbranch'
  const accounts =
    remote && !branch && profile.permissions.includes('guides') ? accountActions : undefined
  const read = remote ? !!accounts : profile.permissions.includes('guide:read')
  return {
    accounts,
    read,
    write: read && (!!accounts || profile.permissions.includes('guide:write')),
    async list(page: number, q: Search): Promise<Page<GuideRow> & { stores: Shop[] }> {
      if (!read) throw Error('暂无导购查看权限')
      if (accounts) {
        const [result, stores] = await Promise.all([accounts.search(page, q), officeStores()])
        return { ...result, stores }
      }
      // 分店的 stores() 是调拨范围，不能拿它生成导购范围。
      const [all, stores] = await Promise.all([
        api.guides(),
        branch ? [{ id: profile.storeId, name: profile.storeName }] : api.stores(),
      ])
      const rows = branch ? all.filter((g) => g.storeId === profile.storeId) : all
      return { rows, total: rows.length, stores }
    },
    async save(data: GuideDraft, login: LoginForm, guide?: GuideRow): Promise<Guide | undefined> {
      if (accounts) {
        await accounts.save(data, login, guide)
        return
      }
      if (remote || (guide && !('version' in guide))) throw Error('暂无导购维护权限')
      return guide
        ? api.updateGuide(guide.id, { ...data, version: guide.version })
        : api.createGuide(data)
    },
    async toggle(row: GuideRow) {
      if (accounts) {
        await accounts.leave(row.id)
        return
      }
      if (remote || !('version' in row)) throw Error('暂无导购维护权限')
      return api.setGuideActive(row.id, { version: row.version, active: !row.active })
    },
  }
}
export type GuideDirectorySource = ReturnType<typeof guideDirectory>
