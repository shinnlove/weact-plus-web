import { start } from '@weact/ui/start'
import Dashboard from '@weact/ui/Dashboard.vue'
import App from './App.vue'

// 本应用只编译自身拥有的业务页面。服务端菜单只能启用已登记的路由。
if (__WEACT_BACKEND__ === 'api' && location.pathname.startsWith('/platform/')) {
  void Promise.all([import('vue'), import('./pages/PlatformContracts.vue')]).then(([vue, page]) => {
    document.title = '企业服务与授权 · 微动'
    vue.createApp(page.default).mount('#app')
  })
} else void start('admin', App, {
  '/dashboard': __WEACT_BACKEND__ === 'api' ? () => import('@weact/ui/LiveDashboard.vue') : Dashboard,
  '/dishes': () => import('./pages/Dishes.vue'),
  '/trade': () => import('./pages/payments/Trade.vue'),
  // PHP 有依据但仍使用本地数据的页面不注册到联调构建。
  ...(__WEACT_BACKEND__ === 'api'
    ? {
        '/official': () => import('./pages/official/LiveAuthorization.vue'),
        '/enterprise': () => import('./pages/payments/MerchantSettings.vue'),
        '/create': Dashboard,
      }
    : {
        '/storefront': () => import('./pages/sites/Design.vue'),
        '/navigation': () => import('./pages/sites/Navigation.vue'),
        '/microsite': () => import('./pages/sites/Microsite.vue'),
        '/official': () => import('./pages/official/Official.vue'),
        '/materials': () => import('./pages/official/Content.vue'),
        '/followers': () => import('./pages/official/Followers.vue'),
        '/enterprise': () => import('./pages/official/Account.vue'),
        '/activities': () => import('./pages/promos/Activity.vue'),
        '/plugins': () => import('./pages/promos/Games.vue'),
        '/benefits': () => import('./pages/promos/Benefits.vue'),
        '/privileges': () => import('./pages/community/Privileges.vue'),
        '/distributors': () => import('./pages/sites/Distributors.vue'),
        '/counter': () => import('./pages/payments/Counter.vue'),
        '/payments': () => import('./pages/payments/Payments.vue'),
        '/shop-codes': () => import('./pages/ShopCodes.vue'),
        '/security': () => import('./pages/Security.vue'),
      }),
  '/authority': () => import('./pages/Authority.vue'),
  '/branches': () => import('./pages/Branches.vue'),
  '/postage': () => import('./pages/Postage.vue'),
  '/carriers': () => import('./pages/Carriers.vue'),
  '/orders':
    __WEACT_BACKEND__ === 'api'
      ? () => import('@weact/ui/LiveOrders.vue')
      : () => import('./pages/Orders.vue'),
  '/refunds':
    __WEACT_BACKEND__ === 'api'
      ? () => import('@weact/ui/LiveAftercare.vue')
      : () => import('@weact/ui/RefundTable.vue'),
  '/coupons': () => import('./pages/Coupons.vue'),
  '/guides': __WEACT_BACKEND__ === 'api' ? () => import('./pages/LiveGuides.vue') : () => import('./pages/Guides.vue'),
  '/gifts': () => import('./pages/Gifts.vue'),
  '/members': __WEACT_BACKEND__ === 'api' ? () => import('./pages/LiveMembers.vue') : () => import('./pages/Members.vue'),
  '/points': () => import('./pages/Points.vue'),
  '/points-products': () => import('./pages/PointsProducts.vue'),
  '/products': () => import('./pages/Products.vue'),
  '/categories': () => import('./pages/Categories.vue'),
  '/erp': () => import('./pages/Erp.vue'),
  '/import': () => import('./pages/Import.vue'),
  '/recycle': () => import('./pages/Recycle.vue'),
  '/allocate': __WEACT_BACKEND__ === 'api' ? () => import('@weact/ui/LiveInventory.vue') : () => import('./pages/Allocate.vue'),
  '/redemptions': () => import('@weact/ui/Redemptions.vue'),
  '/support': () => import('./pages/Support.vue'),
  '/reviews': () => import('@weact/ui/Reviews.vue'),
  '/movements': () => import('./pages/Movements.vue'),
})
