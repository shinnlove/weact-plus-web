// Admin / Subbranch 的 deliverProduct 表单使用相同的公司代码。
export const carriers: Readonly<Record<string, string>> = Object.freeze({
  CNEMS: '中国邮政EMS',
  CNST: '申通快递',
  CNTT: '天天快递',
  CNYT: '圆通速递',
  CNSF: '顺丰速运',
  CNYD: '韵达快递',
  CNZT: '中通速递',
  CNLB: '龙邦物流',
  CNZJS: '宅急送',
  CNQY: '全一快递',
  CNHT: '汇通速递',
  CNMH: '民航快递',
  CNYF: '亚风速递',
  CNKJ: '快捷速递',
  DDS: 'DDS快递',
  CNHY: '华宇物流',
  CNZY: '中铁快运',
  FEDEX: 'FedEx',
  UPS: 'UPS',
  DHL: 'DHL',
  OTHER: '其它',
})
export const expressCode = (name: string) => Object.keys(carriers).find((key) => carriers[key] === name)
export interface MerchantEvent {
  record_id: string
  order_id: string
  add_time: string
  remark: string
  is_read: number
  status_flag: number
  normal_status: number
  refund_status: number
  status_text: string
}
export interface DeliveryForm {
  eo: string
  ei: string
  en: string
  cc: string
  st: string
  ea: string
  er: string
  ef: string
  rn: string
  rt: string
  ra: string
  eflag: '0' | '1'
}
