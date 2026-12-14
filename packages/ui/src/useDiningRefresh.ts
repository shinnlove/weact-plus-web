import { onBeforeUnmount, onMounted, watch } from 'vue'

/**
 * 通知只作为重新读单的信号，交易状态始终来自各自账号的查询接口。
 * 同屏演示、两个标签页都能收到 storage 事件。切回前台及网络模式下也复核。
 */
export function useDiningRefresh(
  enabled: () => boolean,
  read: (current: () => boolean) => Promise<void>,
  poll = true,
) {
  let timer: number | undefined
  let scheduled: number | undefined
  let generation = 0
  let disposed = false
  let pending = false
  let running = false
  function request() {
    if (disposed) return
    pending = true
    if (scheduled !== undefined || document.hidden || !enabled() || running) return
    scheduled = window.setTimeout(async () => {
      scheduled = undefined
      if (disposed || document.hidden || !enabled()) return
      const revision = ++generation
      running = true
      pending = false
      try {
        await read(() => !disposed && revision === generation && enabled())
      } catch {
        /* 背景查询失败时保留原信息，下一次可见时重读，按钮操作仍须重新校验。 */
      } finally {
        running = false
        if (pending) request()
      }
    }, 55)
  }
  function changed(e: StorageEvent) {
    if (e.key?.startsWith('weact:demo:stock:v') || e.key === null) request()
  }
  watch(enabled, (ready) => {
    if (!ready) {
      generation++
      if (running) pending = true
    } else if (pending) request()
  })
  onMounted(() => {
    if (__WEACT_BACKEND__ !== 'api') window.addEventListener('storage', changed)
    window.addEventListener('focus', request)
    window.addEventListener('pageshow', request)
    document.addEventListener('visibilitychange', request)
    if (poll)
      timer = window.setInterval(() => {
        if (enabled() && !document.hidden) request()
      }, 4500)
  })
  onBeforeUnmount(() => {
    disposed = true
    window.clearInterval(timer)
    window.clearTimeout(scheduled)
    window.removeEventListener('storage', changed)
    window.removeEventListener('focus', request)
    window.removeEventListener('pageshow', request)
    document.removeEventListener('visibilitychange', request)
  })
}
