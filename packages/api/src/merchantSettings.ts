import { spring, type WireOptions } from './trade'

export type PaymentChannel = 'WECHAT' | 'ALIPAY'
export type PaymentStatus = {
  channel: PaymentChannel
  mode: 'ALIPAY' | 'ORDINARY' | 'SERVICE' | ''
  application: string
  merchant: string
  registered: boolean
  manageable: boolean
  blocked: boolean
  enabled: boolean
  revision: number
  operation?: 'SAVE' | 'ENABLE' | 'PAUSE' | null
  updated?: string | null
}
export type PaymentRegistration = {
  appId: string
  merchantId: string
  privateKey?: string
  certificate?: string
  apiV3Key?: string
}

// 本页只在真实 Admin 站点挂载。沿用 SSO Cookie，写入前重新取得 CSRF。
export function merchantSettings({ token, adapter }: Pick<WireOptions, 'token' | 'adapter'>) {
  let owner: { tenantId: string; userId: string } | undefined
  const request = spring({ token, adapter }, (session) => {
    if (
      !owner ||
      session.role !== 'MERCHANT' ||
      session.tenantId !== owner.tenantId ||
      session.userId !== owner.userId
    )
      throw Object.assign(new Error('登录身份已变化，请重新读取'), { status: 403 })
  })
  const root = '/Admin/PaymentSettings/'
  function status(row: PaymentStatus, channel: PaymentChannel, expected?: number): PaymentStatus {
    if (
      row?.channel !== channel ||
      !Number.isSafeInteger(row.revision) ||
      row.revision < 0 ||
      (expected !== undefined && row.revision !== expected) ||
      typeof row.blocked !== 'boolean' ||
      (row.mode !== '' &&
        (channel === 'ALIPAY' ? row.mode !== 'ALIPAY' : !['ORDINARY', 'SERVICE'].includes(row.mode))) ||
      typeof row.enabled !== 'boolean' ||
      typeof row.manageable !== 'boolean' ||
      typeof row.registered !== 'boolean'
    )
      throw new Error('未能确认渠道设置，请重新读取')
    return row
  }
  return {
    async read() {
      owner = undefined
      const session = await request<{
        authenticated: boolean
        role: string
        tenantId: string
        userId: string
      }>('/auth/status')
      if (
        session.authenticated !== true ||
        session.role !== 'MERCHANT' ||
        !session.tenantId ||
        !session.userId
      )
        throw Object.assign(new Error('请使用云总店商家账号'), {
          status: session.authenticated ? 403 : 401,
        })
      const result = await request<PaymentStatus[]>(root + 'index')
      if (!Array.isArray(result) || result.length !== 2) throw new Error('未取得两项渠道设置')
      const rows = [status(result[0], 'WECHAT'), status(result[1], 'ALIPAY')]
      owner = { tenantId: session.tenantId, userId: session.userId }
      return rows
    },
    async save(row: PaymentStatus, input: PaymentRegistration) {
      const { channel, revision } = row
      const payload = {
        channel,
        revision,
        appId: input.appId.trim(),
        merchantId: input.merchantId.trim(),
        privateKey: row.mode === 'SERVICE' ? undefined : input.privateKey,
        certificate: row.mode === 'SERVICE' ? undefined : input.certificate,
        apiV3Key: row.mode === 'ORDINARY' ? input.apiV3Key : undefined,
      }
      const result = await request<PaymentStatus>(root + 'save', payload)
      return status(result, channel, revision + 1)
    },
    async change({ channel, revision, enabled }: PaymentStatus) {
      const result = await request<PaymentStatus>(root + 'switch', {
        channel,
        revision,
        enabled: !enabled,
      })
      if (status(result, channel, revision + 1).enabled === enabled)
        throw new Error('开关已变化，请重新读取后核对')
      return result
    },
  }
}
