import { spring, type WireOptions } from './trade'

export type ScoreShelfAction = 'publish' | 'remove' | 'deleteRules'
export function scoreShelfClient(options: WireOptions) {
  const send = spring(options)
  return async (action: ScoreShelfAction, ids: string[]) => {
    const unique = [...new Set(ids)]
    if (
      !unique.length ||
      unique.length > 100 ||
      unique.some((k) => !k || k.length > 32 || k.includes(','))
    )
      throw new Error('请选择 1 至 100 件有效商品')
    const [url, field] =
      action === 'publish'
        ? ['/Admin/ScoreExchangeRequest/onShelf', 'proid']
        : action === 'deleteRules'
          ? ['/Admin/ScoreProductManageRequest/delProductExchangeRule', 'pidlist']
          : unique.length > 1
            ? ['/Admin/ScoreExchangeRequest/removebatch', 'proidlist']
            : ['/Admin/ScoreExchangeRequest/removeProduct', 'proid']
    const response = await send<{ errCode: number; errMsg: string; data: boolean }>(
      url,
      new URLSearchParams({ [field]: unique.join(',') }),
    )
    if (response.errCode !== 0 || response.data !== true)
      throw new Error(response.errMsg || '积分商品操作失败')
  }
}
