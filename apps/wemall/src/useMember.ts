import { onMounted, ref } from 'vue'
import type { MemberCenter } from '@weact/api'
import { api } from './shop'
import { errorText } from './format'

export function useMember(enabled = true, read = () => api.memberCenter()) {
  const center = ref<MemberCenter>()
  const loading = ref(false)
  const failure = ref('')
  async function reload() {
    if (loading.value) return
    loading.value = true
    failure.value = ''
    try {
      center.value = await read()
    } catch (e) {
      failure.value = errorText(e)
    } finally {
      loading.value = false
    }
  }
  if (enabled) onMounted(reload)
  return { center, loading, failure, reload }
}
