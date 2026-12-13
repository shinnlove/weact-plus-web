import { onBeforeUnmount, ref } from 'vue'

// 菜单长按只预览变化，松开才设置总份数。减到 1 后需另点一次才能移除。
export function usePressAmount(
  amount: (id: string) => number,
  save: (id: string, n: number) => Promise<boolean>,
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const preview = ref<{ id: string; quantity: number }>()
  function cancel() {
    clearTimeout(timer)
    preview.value = undefined
  }
  function press(id: string, delta: number, event: PointerEvent) {
    cancel()
    const original = amount(id)
    if (!event.isPrimary || event.button !== 0 || !original || original + delta < 1) return
    const button = event.currentTarget as HTMLButtonElement
    button.setPointerCapture(event.pointerId)
    function step() {
      const n = (preview.value?.quantity ?? original + delta) + delta
      if (n < 1 || n > 999) return
      preview.value = { id, quantity: n }
      timer = setTimeout(step, 100)
    }
    timer = setTimeout(step, 1000)
  }
  function stop() {
    clearTimeout(timer)
    // 浏览器通常紧接着发出 click，如手势被系统接管则自动放弃预览。
    if (preview.value) timer = setTimeout(cancel, 500)
  }
  function change(id: string, delta: number) {
    const n = preview.value?.id === id ? preview.value.quantity : amount(id) + delta
    cancel()
    void save(id, n)
  }
  onBeforeUnmount(cancel)
  return { preview, press, cancel, stop, change }
}
