export interface DeliveryDraft {
  receiver: string
  phone: string
  province: string
  city: string
  district: string
  detail: string
  isDefault: boolean
}
export type DeliveryUpdate = DeliveryDraft & { version: number }
export type DeliveryAddress = DeliveryUpdate & { id: string }
