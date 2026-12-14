import { spring, type WireOptions } from './trade'

export type DishForm = Record<
  | 'cun'
  | 'cna'
  | 'cct'
  | 'cuu'
  | 'una'
  | 'cpr'
  | 'mpr'
  | 'brd'
  | 'des'
  | 'crl'
  | 'chl'
  | 'checked'
  | 'mip'
  | 'mii',
  string
>
export type ManagedDish = {
  cate_id: string
  nav_id: string
  cate_name: string
  price: number
  member_price: number
  off_shell: number
  unit_name: string
  hot_level: number
}
export type DishAction = 'on' | 'off' | 'ok' | 'no' | 'del'
export function managedDishes(options: WireOptions) {
  const request = spring(options)
  const root = '/Admin/CateManageRequest/'
  return {
    read(page: number, searchcontent: string) {
      const query = new URLSearchParams({ page: String(page), rows: '20', searchcontent })
      return request<{ total: number; rows: ManagedDish[] }>(
        root + (searchcontent ? 'searchCate' : 'read') + '?' + query,
      )
    },
    save(form: DishForm, cid?: string) {
      const fields = new URLSearchParams(form)
      if (cid) fields.set('cid', cid)
      return request<{ errCode: 0; cate_id: string }>(
        root + (cid ? 'editCateConfirm' : 'addCateConfirm'),
        fields,
      )
    },
    act(ids: string[], action: DishAction) {
      const fields = new URLSearchParams({ rowdata: ids.join(',') })
      const shelf = action === 'on' || action === 'off'
      if (action !== 'del') fields.set(shelf ? 'type' : 'lable', action)
      return request<{ errCode: 0; errMsg: string }>(
        root + (action === 'del' ? 'delCate' : shelf ? 'cateFromShelf' : 'cateMarkPop'),
        fields,
      )
    },
  }
}
