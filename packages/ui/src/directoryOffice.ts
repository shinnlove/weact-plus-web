import type { Store } from '@weact/api'
import { officeRequest } from './liveOffice'

export type Page<T> = { rows: T[]; total: number }
export const pageSize = 10

export async function officeStores(): Promise<Store[]> {
  const rows = await officeRequest<{ subbranch_id: string; subbranch_name: string }[]>(
    '/Admin/GuideManage/addGuideInfo',
  )
  return rows
    .filter((r) => !['-1', 'online', 'cloud'].includes(r.subbranch_id))
    .map((r) => ({ id: r.subbranch_id, name: r.subbranch_name, region: '' }))
}

export function isoTime(seconds?: number) {
  if (!seconds) return ''
  const date = new Date(seconds * 1000)
  return Number.isFinite(date.getTime()) ? date.toISOString() : ''
}
