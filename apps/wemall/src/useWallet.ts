import { onMounted, onUnmounted, ref } from 'vue'
import type { CouponWallet, MallQuote, MallSelection } from '@weact/api'
import { api, useShop } from './shop'
import { errorText } from './format'

/** 按门店挂载。折扣与不可用原因由报价提供，不在 H5 复制金额或适用范围算法。 */
export function useWallet(checkout?: MallSelection) {
  const storeId = useShop().storeId
  let disposed = false
  onUnmounted(() => {
    disposed = true
  })
  const wallet = ref<CouponWallet>({ campaigns: [], tickets: [] })
  const options = ref<MallQuote['couponOptions']>([])
  const loading = ref(false)
  const claiming = ref('')
  const failure = ref('')
  async function refresh() {
    if (loading.value || disposed) return
    loading.value = true
    failure.value = ''
    try {
      const [data, quote] = await Promise.all([
        api.wallet(storeId),
        checkout ? api.quote({ ...checkout, couponId: undefined }) : undefined,
      ])
      if (disposed) return
      wallet.value = data
      options.value = quote?.couponOptions || []
      return data
    } catch (e) {
      failure.value = errorText(e)
    } finally {
      loading.value = false
    }
  }
  async function claim(id: string) {
    if (loading.value || claiming.value) return
    claiming.value = id
    try {
      const ticket = await api.claimCoupon(id, storeId)
      // 剩余数量、已领取状态以及可抵金额均以领券后的数据为准。
      if (await refresh()) return ticket
    } catch (e) {
      failure.value = errorText(e)
    } finally {
      claiming.value = ''
    }
  }
  onMounted(refresh)
  return { wallet, options, loading, claiming, failure, refresh, claim }
}
