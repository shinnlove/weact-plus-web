import { onMounted, ref } from 'vue'
import type { MerchantApi, Product, Profile } from '@weact/api'
import { useOffice } from '@weact/ui/useOffice'
import './sites.css'

import { initialSites } from './siteRules'
export * from './siteRules'
export function useSites(api: MerchantApi, profile: Profile) {
  const state = useOffice(api, profile, 'sites', initialSites)
  const products = ref<Product[]>([])
  const productError = ref('')
  async function refreshProducts() {
    try {
      products.value = await api.products()
      productError.value = ''
    } catch {
      productError.value = '商品读取失败，请刷新重试。'
    }
  }
  onMounted(() => {
    if (__WEACT_BACKEND__ !== 'api') void refreshProducts()
  })
  function image(key: string) {
    return key.startsWith('data:image/') ? key : products.value.find((p) => p.id === key)?.image
  }
  return { ...state, products, productError, image, refreshProducts }
}
