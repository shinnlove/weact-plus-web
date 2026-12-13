import { createRouter, createMemoryHistory, createWebHashHistory, type RouterOptions } from 'vue-router'

/**
 * 联动文件把三个应用分别装入 srcdoc。该文档没有自己的文件路径，写浏览器
 * history 会跳到外层 HTML。仅此处改用内存路由，刷新应用后恢复本页。
 */
export function appRouter(
  app: 'admin' | 'subbranch' | 'wemall',
  options: Omit<RouterOptions, 'history'>,
) {
  if (
    __WEACT_BACKEND__ !== 'offline' ||
    location.pathname !== 'srcdoc' ||
    location.protocol !== 'about:'
  ) {
    return createRouter({ ...options, history: createWebHashHistory() })
  }
  const key = 'weact:review:route:' + app
  const history = createMemoryHistory()
  history.replace(sessionStorage.getItem(key) || '/')
  const router = createRouter({ ...options, history })
  router.afterEach((to, _from, failure) => {
    if (!failure) sessionStorage.setItem(key, to.fullPath)
  })
  return router
}
