import { ref, shallowRef, computed, type Component } from 'vue'
import { defineStore } from 'pinia'
import { appRouter } from './history'
import { ElMessage } from 'element-plus'
import { createClient, type Profile, type Scope, type Account, type MerchantApi } from '@weact/api'

import { readOffice, officeRequest } from './liveOffice'
import { overview } from './overview'
import { links, visibleMenu } from './navigation'
export async function createSession(
  scope: Scope,
  pages: Record<string, Component>,
  extend?: (api: MerchantApi) => Partial<MerchantApi>,
) {
  const live = __WEACT_BACKEND__ === 'api'
  const key = 'weact:' + scope + ':token'
  const router = appRouter(scope, {
    routes: [
      { path: '/login', component: { render: () => null } },
      ...(scope === 'subbranch' ? [{ path: '/allocate', redirect: '/transfer' }] : []),
      ...Object.entries(pages).map(([path, component]) => ({ path, component })),
      { path: '/:pathMatch(.*)*', redirect: '/dashboard' },
    ],
  })
  // The browser bundles own separate Pinia roots, router instances and session keys.
  const store = defineStore(scope, () => {
    const profile = shallowRef<Profile>()
    const token = ref(live ? '' : sessionStorage.getItem(key) || '')
    const menus = computed(() => visibleMenu(profile.value?.menus || [], new Set(Object.keys(pages))))
    const allowed = computed(() => links(menus.value).map((item) => item.path!))
    function clear() {
      profile.value = undefined
      token.value = ''
      if (!live) sessionStorage.removeItem(key)
    }
    function accept(user: Profile, credential: string) {
      if (
        user.scope !== scope ||
        (!live && !credential) ||
        !visibleMenu(user.menus, new Set(Object.keys(pages))).length
      ) {
        clear()
        throw new Error('此账号没有当前后台的访问权限')
      }
      profile.value = user
      token.value = credential
      if (!live) sessionStorage.setItem(key, credential)
    }
    return { profile, token, menus, allowed, accept, clear }
  })()
  let accounts: Account[] = []
  let adapter
  if (__WEACT_BACKEND__ !== 'api') {
    const mock = await import('@weact/mocks')
    accounts = mock.accounts[scope]
    if (__WEACT_BACKEND__ === 'offline') adapter = mock.offlineAdapter(scope)
    else {
      const { startWorker } = await import('@weact/mocks/worker')
      await startWorker(scope)
    }
  }
  const api = createClient(scope, {
    mock: __WEACT_BACKEND__ !== 'api',
    token: () => store.token,
    adapter,
    baseURL: __WEACT_BACKEND__ === 'api' ? import.meta.env.VITE_API_BASE_URL : undefined,
    expired() {
      if (store.token) {
        store.clear()
        void router.replace('/login')
      }
    },
  })
  if (live) {
    Object.assign(api, extend?.(api))
    api.dashboard = async () => {
      if (!store.profile) throw new Error('请先登录')
      return overview(store.profile, officeRequest)
    }
  }
  // 离线功能总览允许深链。登录后仍要用当前账号实际获授的菜单重新核对入口。
  let requested = ''
  async function login(username: string, password: string) {
    const result = await api.login(username, password)
    store.accept(result.profile, result.token)
    const target = requested
    requested = ''
    if (target && !store.allowed.includes(target)) ElMessage.warning('当前账号没有此菜单权限')
    await router.replace(store.allowed.includes(target) ? target : store.allowed[0])
  }
  async function logout() {
    try {
      if (live) await officeRequest('/auth/logout', new URLSearchParams())
      else await api.logout()
    } catch {
      ElMessage.warning('服务未响应，已清除本地登录状态')
    } finally {
      store.clear()
      await router.replace('/login')
    }
  }
  const authError = ref('')
  if (live) {
    try {
      const profile = await readOffice(scope)
      if (profile) store.accept(profile, '')
    } catch (e) {
      authError.value = e instanceof Error ? e.message : '无法读取本次登录，请重新登录'
    }
  } else if (store.token) {
    try {
      store.accept(await api.me(), store.token)
    } catch {
      store.clear()
      ElMessage.warning('请重新登录')
    }
  }
  router.beforeEach((to) => {
    if (!store.profile) {
      if (
        __WEACT_BACKEND__ === 'offline' &&
        location.protocol === 'about:' &&
        Object.hasOwn(pages, to.path)
      )
        requested = to.path
      return to.path === '/login' || '/login'
    }
    if (store.allowed.includes(to.path)) {
      return true
    }
    if (!['/login', '/dashboard'].includes(to.path)) ElMessage.warning('当前账号没有此菜单权限')
    return store.allowed[0]
  })
  // 从离线目录进入餐饮时，只预选对应的演示账号。仍需点击登录，实际菜单由新会话确定。
  const suggestedAccount = () =>
    requested === '/dishes'
      ? 'cafe.owner'
      : ['/catering', '/meal-orders'].includes(requested)
        ? 'cafe.chen'
        : ''
  return { scope, store, accounts, api, router, login, logout, suggestedAccount, authError }
}
export type ConsoleSession = Awaited<ReturnType<typeof createSession>>
