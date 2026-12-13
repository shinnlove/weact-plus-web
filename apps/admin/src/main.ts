import { start } from '@weact/ui/start'
import Dashboard from '@weact/ui/Dashboard.vue'
import App from './App.vue'

// 本应用只编译自身拥有的业务页面。服务端菜单只能启用已登记的路由。
void start('admin', App, {
  '/dashboard': Dashboard,
  '/orders': () => import('./pages/Orders.vue'),
  '/refunds': () => import('@weact/ui/RefundTable.vue'),
  '/coupons': () => import('./pages/Coupons.vue'),
  '/products': () => import('./pages/Products.vue'),
  '/erp': () => import('./pages/Erp.vue'),
  '/import': () => import('./pages/Import.vue'),
  '/recycle': () => import('./pages/Recycle.vue'),
  '/allocate': () => import('./pages/Allocate.vue'),
  '/movements': () => import('./pages/Movements.vue'),
})
