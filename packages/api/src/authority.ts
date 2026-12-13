import { spring, type WireOptions } from './trade'
export type AuthorityRow = {
  auth_id: string
  e_id: string
  subbranch_id: string
  subbranch_name: string
  auth_account: string
  auth_time: string
  auth_open: 0 | 1
}
export type AuthorityQuery = 'auth_account' | 'subbranch_name'
export type ServiceNode = {
  servicenav_id: string
  father_id: string
  servicenav_name: string
  menu_name: string
  nav_level: number
  sort: number
  action: string | null
  action_name: string | null
  children?: ServiceNode[]
}
export type Services = {
  servicenavlist: ServiceNode[]
  menus: ServiceNode[]
  allcuscount: number
  todaycuscount: number
  couponcount: number
}
export function authorityClient(options: WireOptions) {
  const send = spring(options)
  const post = <T>(op: string, f: Record<string, string>) =>
    send<T>('/Admin/SubbranchAuthorizeRequest/' + op, new URLSearchParams(f))
  type Saved = { errCode: number; errMsg: string; auth_id?: string }
  return {
    async services() {
      return (await send<{ data: Services }>('/Admin/Enterprise/main')).data
    },
    page(page: number, key: AuthorityQuery, value: string) {
      return post<{ total: number; rows: AuthorityRow[] }>(value ? 'searchSubAuthority' : 'read', {
        page: String(page),
        rows: '10',
        sort: 'auth_time',
        order: 'desc',
        ...(value ? { searchcondition: key, searchcontent: value } : {}),
      })
    },
    save(input: { aid?: string; cus: string; aac: string; apa: string; iop: 0 | 1 }) {
      const { aid, cus, aac, apa, iop } = input
      return post<Saved>(aid ? 'editAuthorityConfirm' : 'addAuthorityConfirm', {
        ...(aid ? { aid } : { cus }),
        aac,
        ...(apa || !aid ? { apa } : {}),
        iop: String(iop),
      })
    },
    change(ids: string[], type: 'on' | 'off' | 'delete') {
      const rowdata = ids.join(',')
      return type === 'delete'
        ? post<Saved>('deleteAuthority', { rowdata })
        : post<Saved>('isOpenAuthority', { rowdata, type })
    },
  }
}
