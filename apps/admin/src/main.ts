import { start } from '@weact/ui/start'
import Dashboard from '@weact/ui/Dashboard.vue'
import App from './App.vue'

// 本应用只编译自身拥有的业务页面。服务端菜单只能启用已登记的路由。
void start('admin', App, {
  '/dashboard': Dashboard,
  '/authority': () => import('./pages/Authority.vue'),
  '/branches': () => import('./pages/Branches.vue'),
  '/postage': () => import('./pages/Postage.vue'),
  '/carriers': () => import('./pages/Carriers.vue'),
  '/orders': () => import('./pages/Orders.vue'),
  '/refunds': () => import('@weact/ui/RefundTable.vue'),
  '/coupons': () => import('./pages/Coupons.vue'),
  '/guides': () => import('./pages/Guides.vue'),
  '/gifts': () => import('./pages/Gifts.vue'),
  '/members': () => import('./pages/Members.vue'),
  '/points': () => import('./pages/Points.vue'),
  '/points-products': () => import('./pages/PointsProducts.vue'),
  '/products': () => import('./pages/Products.vue'),
  '/categories': () => import('./pages/Categories.vue'),
  '/erp': () => import('./pages/Erp.vue'),
  '/import': () => import('./pages/Import.vue'),
  '/recycle': () => import('./pages/Recycle.vue'),
  '/allocate': () => import('./pages/Allocate.vue'),
  '/redemptions': () => import('@weact/ui/Redemptions.vue'),
  '/support': () => import('./pages/Support.vue'),
  '/reviews': () => import('@weact/ui/Reviews.vue'),
  '/movements': () => import('./pages/Movements.vue'),
})
