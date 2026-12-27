import { start } from '@weact/ui/start'
import Dashboard from '@weact/ui/Dashboard.vue'
import App from './App.vue'

// 本应用只编译自身拥有的业务页面。服务端菜单只能启用已登记的路由。
void start('subbranch', App, {
  '/dashboard': __WEACT_BACKEND__ === 'api' ? () => import('@weact/ui/LiveDashboard.vue') : Dashboard,
  '/meal-orders': () => import('./pages/BranchMeals.vue'),
  '/catering': () => import('./pages/Catering.vue'),
  '/orders':
    __WEACT_BACKEND__ === 'api'
      ? () => import('@weact/ui/LiveOrders.vue')
      : () => import('./pages/Orders.vue'),
  '/refunds':
    __WEACT_BACKEND__ === 'api'
      ? () => import('@weact/ui/LiveAftercare.vue')
      : () => import('@weact/ui/RefundTable.vue'),
  '/coupons': () => import('./pages/Coupons.vue'),
  '/guides': () => import('./pages/Guides.vue'),
  '/members': () => import('@weact/ui/MemberTable.vue'),
  '/products': () => import('./pages/Products.vue'),
  ...(__WEACT_BACKEND__ === 'api' ? { '/allocate': () => import('@weact/ui/LiveInventory.vue') } : {}),
  '/transfer': () => import('./pages/Transfer.vue'),
  '/redemptions': () => import('@weact/ui/Redemptions.vue'),
  '/reviews': () => import('@weact/ui/Reviews.vue'),
  '/movements': () => import('./pages/Movements.vue'),
})
