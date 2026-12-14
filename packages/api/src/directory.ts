import { spring, type WireOptions } from './trade'
export type ShopRecord = {
  subbranch_id: string
  subbranch_name: string
  subbranch_code: string
  subbranch_type: number | null
  subbranch_address: string
  subbranch_description: string
  subbranch_brand: string
  manager: string
  contact_number: string
  image_path: string
  signs_path: string
  province: string
  city: string
  county: string
  longitude: string
  latitude: string
  longtitude: string
  closed_status: 0 | 1
}
export type ShopForm = {
  sn: string
  sc: string
  ct: string
  prov: string
  city: string
  area: string
  addr: string
  lngx: string
  laty: string
  sm: string
  sp: string
  sd: string
  lop: string
  sip: string
}
export type LocatedShop = Pick<
  ShopRecord,
  'subbranch_id' | 'subbranch_name' | 'subbranch_address' | 'longitude' | 'latitude' | 'image_path'
> & { distance?: number }
export type ShopDetail = {
  store: Pick<
    ShopRecord,
    | 'subbranch_id'
    | 'subbranch_name'
    | 'subbranch_brand'
    | 'subbranch_address'
    | 'subbranch_description'
    | 'image_path'
  >
  guidelist: { guide_id: string; guide_name: string; nickname: string }[]
  myguide: string[]
  productlist: unknown[]
}
export function directoryAdmin(opts: WireOptions) {
  const send = spring(opts),
    root = '/Admin/SubbranchRequest/'
  return {
    read: (page: number, searchcondition: string, searchcontent: string) =>
      send<{ total: number; rows: ShopRecord[] }>(
        root + 'readSubbranches',
        new URLSearchParams({
          page: String(page),
          rows: '10',
          searchcondition,
          searchcontent,
          sort: 'add_time',
          order: 'desc',
        }),
      ),
    save: (form: ShopForm, sid?: string) =>
      sid
        ? send<{ status: number }>(root + 'editSubbranchConfirm', { ...form, sid })
        : send<{ status: number; sid: string }>(root + 'addSubbranchConfirm', form),
    locate: (
      sid: string,
      changes: Pick<ShopForm, 'sn' | 'prov' | 'city' | 'area' | 'addr' | 'lngx' | 'laty' | 'sd'>,
    ) => send<{ status: number }>(root + 'editSubbranchConfirm', { ...changes, sid }),
    remove: (sid: string) =>
      send<{ errCode: number }>(root + 'delSubbranch', new URLSearchParams({ sid })),
    close: (sid: string, closed: 0 | 1) =>
      send<{ status: number; closed_status: 0 | 1 }>(
        root + 'closeSubbranch',
        new URLSearchParams({ sid, closed: String(closed) }),
      ),
    async upload(file: File) {
      const data = new FormData()
      data.append('file', file)
      return (
        await send<{
          data: { imgId: string; uploadpath: string; nowifipath: string; wifipath: string }
        }>(root + 'subImgUpload', data)
      ).data
    },
  }
}
export function directoryMall(opts: WireOptions) {
  const send = spring(opts)
  const read = async <T>(op: string, query: Record<string, string>) =>
    (await send<{ data: T }>('/WeMall/Store/' + op + '?' + new URLSearchParams(query))).data
  return {
    list: (eid: string, nextstart = 0, location?: { longitude: number; latitude: number }) =>
      read<LocatedShop[]>('querySubbranch', {
        eid,
        nextstart: String(nextstart),
        ...(location
          ? { longitude: String(location.longitude), latitude: String(location.latitude) }
          : {}),
      }),
    detail: (eid: string, sid: string) => read<ShopDetail>('storeDetail', { eid, sid }),
  }
}
