import { createApp } from 'vue'
import { cateringClient } from '@weact/api'
import 'vant/es/style/base.css'
import 'vant/es/overlay/index.css'
import 'vant/es/popup/index.css'
import 'vant/es/loading/index.css'
import './menu.css'
import App from './App.vue'

async function start() {
  let adapter
  if (__WEACT_BACKEND__ === 'offline')
    adapter = (await import('@weact/mocks')).offlineAdapter('cateindustry')
  else if (__WEACT_BACKEND__ === 'msw')
    await (await import('@weact/mocks/worker')).startWorker('cateindustry')
  const demo = __WEACT_BACKEND__ !== 'api'
  const api = cateringClient({
    token: () => (demo ? 'cateindustry-demo' : ''),
    mock: demo,
    adapter,
    baseURL: demo ? undefined : import.meta.env.VITE_API_BASE_URL,
  })
  const query = new URLSearchParams(location.search)
  const hash = location.hash.indexOf('?')
  if (hash !== -1)
    new URLSearchParams(location.hash.slice(hash + 1)).forEach((value, key) => query.set(key, value))
  const eid = query.get('e_id') ?? (demo ? 'demo-cafe' : '')
  const branchId = query.get('subbranch_id') ?? (demo && eid === 'demo-cafe' ? 'cafe-jinhua' : '')
  createApp(App, {
    api,
    eid,
    branchId,
    navId: query.get('nav_id') ?? '',
    example: demo && eid === 'demo-cafe' && branchId === 'cafe-jinhua',
  }).mount('#app')
}
void start().catch(() => {
  const root = document.querySelector('#app')
  if (root) root.textContent = '菜单加载失败，请刷新页面重试。'
})
