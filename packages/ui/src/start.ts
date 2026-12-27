import { createApp, h, type Component } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { ElConfigProvider } from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/theme-chalk/base.css'
import 'element-plus/theme-chalk/el-message.css'
import 'element-plus/theme-chalk/el-message-box.css'
import 'element-plus/theme-chalk/el-loading.css'
import './theme.css'
import type { Scope, MerchantApi } from '@weact/api'
import { createSession } from './session'

export async function start(
  scope: Scope,
  root: Component,
  pages: Record<string, Component>,
  extend?: (api: MerchantApi) => Partial<MerchantApi>,
) {
  try {
    const pinia = createPinia()
    setActivePinia(pinia)
    const session = await createSession(scope, pages, extend)
    const app = createApp({
      render: () => h(ElConfigProvider, { locale: zhCn }, () => h(root, { session })),
    })
    app.use(pinia).use(session.router)
    await session.router.isReady()
    app.mount('#app')
  } catch (error) {
    console.error(error)
    document.querySelector('#app')!.textContent =
      '初始化失败，请检查浏览器是否允许站点存储，使用 localhost 或 HTTPS 后刷新。'
  }
}
