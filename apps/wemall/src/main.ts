import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { appRouter } from '@weact/ui/history'
// Vant 的图标字体包含外部备用地址。商城使用内联 SVG 图标，只引入组件需要的 CSS。
import 'vant/es/style/base.css'
import 'vant/es/overlay/index.css'
import 'vant/es/popup/index.css'
import 'vant/es/badge/index.css'
import 'vant/es/button/index.css'
import 'vant/es/dialog/index.css'
import 'vant/es/swipe/index.css'
import 'vant/es/swipe-item/index.css'
import 'vant/es/stepper/index.css'
import 'vant/es/loading/index.css'
import 'vant/es/toast/index.css'
import 'vant/es/image/index.css'
import 'vant/es/image-preview/index.css'
import './theme.css'
import { connect, demo } from './shop'
import { currentShop, javaPage, memberPage, shopLink } from './live/context'
import App from './App.vue'
import Storefront from './Storefront.vue'
import Category from './Category.vue'
import Product from './Product.vue'
import Cart from './Cart.vue'
import Checkout from './Checkout.vue'
import Account from './Account.vue'
import Profile from './Profile.vue'
import Redeem from './Redeem.vue'
import Redemptions from './Redemptions.vue'
import Support from './Support.vue'
import OrderReviews from './OrderReviews.vue'
import Gifts from './Gifts.vue'
import Points from './Points.vue'
import Addresses from './Addresses.vue'
import Guides from './Guides.vue'
import './account-form.css'
import Coupons from './Coupons.vue'
import Orders from './Orders.vue'

const router = appRouter('wemall', {
  routes: [
    { path: '/', component: Storefront, meta: { title: '店铺精选', nav: true } },
    {
      path: '/stores/:sid?',
      component: () => import('./Stores.vue'),
      meta: { title: '实体门店', directory: true },
    },
    { path: '/category', component: Category, meta: { title: '商品分类', nav: true } },
    { path: '/product/:id', component: Product, meta: { title: '商品详情' } },
    { path: '/cart', component: Cart, meta: { title: '购物车', nav: true } },
    { path: '/checkout', component: Checkout, meta: { title: '确认订单' } },
    { path: '/me', component: Account, meta: { title: '我的', nav: true } },
    { path: '/profile', component: Profile, meta: { title: '个人资料' } },
    { path: '/redeem/:id', component: Redeem, meta: { title: '积分兑换' } },
    { path: '/redemptions', component: Redemptions, meta: { title: '积分兑换单' } },
    { path: '/support', component: Support, meta: { title: '在线客服' } },
    { path: '/reviews/:id', component: OrderReviews, meta: { title: '订单评价' } },
    { path: '/gifts', component: Gifts, meta: { title: '礼品活动' } },
    { path: '/points', component: Points, meta: { title: '会员卡与积分' } },
    { path: '/addresses', component: Addresses, meta: { title: '收货地址' } },
    { path: '/guides', component: Guides, meta: { title: '我的导购' } },
    { path: '/coupons', component: Coupons, meta: { title: '优惠券' } },
    { path: '/orders', component: Orders, meta: { title: '我的订单' } },
    { path: '/orders/:id', component: Orders, meta: { title: '订单详情' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior(to, from, saved) {
    if (to.path === from.path && !saved) return false
    return saved || { top: 0 }
  },
})
router.afterEach((to) => {
  document.title = String(to.meta.title) + ' · 素川服饰'
})
async function start() {
  try {
    if (!(await connect())) return
    if (!demo) {
      router.beforeEach((to) => {
        const ctx = currentShop()
        if (ctx.mall === 'WeMall' && !ctx.sid && !to.meta.directory) return '/stores'
        if (ctx.mall === 'WeMall' && /^\/(points|redemptions|redeem|profile)(?:\/|$)/.test(to.path)) {
          const target = new URL(shopLink('online'))
          target.hash = to.fullPath
          location.assign(target.href)
          return false
        }
        if (to.path === '/profile') {
          location.replace(javaPage('MemberHandle/customerInfo'))
          return false
        }
        if (/^\/(support|gifts)(?:\/|$)/.test(to.path)) {
          location.assign(memberPage())
          return false
        }
      })
    }
    const app = createApp(App)
    app.use(createPinia()).use(router)
    await router.isReady()
    app.mount('#app')
  } catch (e) {
    console.error(e)
    document.getElementById('app')!.textContent =
      e instanceof Error && !demo ? e.message : '商城暂时无法加载，请检查网络及站点存储权限后刷新。'
  }
}
void start()
