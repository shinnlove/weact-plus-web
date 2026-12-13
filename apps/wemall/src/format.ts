import type { DeliveryDraft } from '@weact/api'

export const money = (amount: number) =>
  '¥' +
  amount.toLocaleString('zh-CN', {
    maximumFractionDigits: 2,
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  })
export const time = (str: string) =>
  new Date(str).toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }).slice(0, 16)
export const errorText = (e: unknown) => (e instanceof Error ? e.message : '网络异常，请稍后重试')

export function addressLine({ province, city, district, detail }: DeliveryDraft) {
  return [province, city === province ? '' : city, district, detail].join('')
}
