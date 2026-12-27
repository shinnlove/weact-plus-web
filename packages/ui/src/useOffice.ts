import { ref, onMounted, type Ref } from 'vue'
import type { MerchantApi, Profile } from '@weact/api'

// 只有演示构建才加载未联调的 PHP 交互。读写均重新核对登录人，失败不替换已保存的快照。
export function useOffice<T extends object>(
  api: MerchantApi,
  profile: Profile,
  name: string,
  seed: () => T,
) {
  const data = ref(seed()) as Ref<T>
  const ready = ref(false),
    busy = ref(false),
    error = ref('')
  let revision = ''
  async function run(apply?: (draft: T) => void) {
    if (busy.value) return false
    busy.value = true
    error.value = ''
    try {
      if (apply && !ready.value) throw new Error('请先重新读取当前资料')
      const actor = await api.me()
      if (
        actor.scope !== 'admin' ||
        actor.username !== profile.username ||
        actor.storeId !== profile.storeId
      )
        throw new Error('登录账号已变化，请重新进入')
      const officeTransaction =
        __WEACT_BACKEND__ !== 'api' ? (await import('@weact/mocks')).officeTransaction : undefined
      if (!officeTransaction) throw new Error('当前功能仅限本地演示')
      const response = await officeTransaction(
        localStorage,
        sessionStorage.getItem('weact:admin:token') || '',
        name,
        seed,
        apply ? { revision, apply } : undefined,
      )
      revision = response.revision
      data.value = response.data
      ready.value = true
      return true
    } catch (e) {
      error.value = e instanceof Error ? e.message : '资料读取失败，请稍候重试'
      if (!apply) ready.value = false
      return false
    } finally {
      busy.value = false
    }
  }
  const reload = () => run()
  const save = (modify: (draft: T) => void) => run(modify)
  onMounted(() => {
    if (__WEACT_BACKEND__ !== 'api') void reload()
  })
  return { data, busy, ready, error, save, reload }
}
