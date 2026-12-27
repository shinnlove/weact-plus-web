import { start } from '@weact/ui/start'
import Dashboard from '@weact/ui/Dashboard.vue'
import App from './App.vue'

// 本应用只编译自身拥有的业务页面。服务端菜单只能启用已登记的路由。
import { catalogApi } from './pages/catalog/productSource'

// 平台是独立的登录域，在离线总览中也用独立窗口运行同一份页面。
if (
  location.pathname.startsWith('/platform/') ||
  (__WEACT_BACKEND__ === 'offline' && window.name === 'weact-platform')
) {
  void Promise.all([import('vue'), import('./pages/PlatformContracts.vue')]).then(([vue, page]) => {
    document.title = '企业服务与授权 · 微动'
    vue.createApp(page.default).mount('#app')
  })
} else
  void start(
    'admin',
    App,
    {
      '/dashboard': Dashboard,
      '/dishes': () => import('./pages/Dishes.vue'),
      '/trade': () => import('./pages/payments/Trade.vue'),
      '/create': () => import('./pages/Products.vue'),
      '/official': () => import('./pages/official/Account.vue'),
      '/enterprise': () => import('./pages/official/Account.vue'),

      // 目前只具备本地数据契约的扩展功能不向 Java 站点开放。
      ...(__WEACT_BACKEND__ === 'api'
        ? {}
        : {
            '/storefront': () => import('./pages/sites/Design.vue'),
            '/navigation': () => import('./pages/sites/Navigation.vue'),
            '/microsite': () => import('./pages/sites/Microsite.vue'),
            '/materials': () => import('./pages/official/Content.vue'),
            '/followers': () => import('./pages/official/Followers.vue'),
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
    },
    catalogApi,
  )
