<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Menu as MenuIcon,
  ChevronDown,
  ChevronRight,
  X,
  RotateCcw,
  LogOut,
  RefreshCw,
  Building2,
  Store,
} from '@lucide/vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import Logo from './Logo.vue'
import NavItems from './NavItems.vue'
import type { ConsoleSession } from './session'
import { links } from './navigation'
const { session } = defineProps<{ session: ConsoleSession; title: string; section: string }>()
const route = useRoute(),
  router = useRouter()
const profile = computed(() => session.store.profile!)
const menus = computed(() => session.store.menus)
const admin = session.scope === 'admin'
const allLinks = computed(() => links(menus.value))
const menuRows = computed(
  () => allLinks.value.length + menus.value.filter((m) => m.children?.length).length,
)
const search = ref('')
const navigation = computed(() => {
  const term = search.value.trim().toLowerCase()
  if (!term) return menus.value
  return menus.value.flatMap((item) => {
    if (item.title.toLowerCase().includes(term)) return [item]
    const children = item.children?.filter(
      (child) => child.title.toLowerCase().includes(term) || child.path?.toLowerCase().includes(term),
    )
    return children?.length ? [{ ...item, children }] : []
  })
})
const active = computed(() => allLinks.value.find((m) => m.path === route.path))
const group = computed(() =>
  menus.value.find((m) => m.children?.some((child) => child.path === route.path)),
)
const tabs = ref<string[]>([session.store.allowed[0]])
const mobile = window.matchMedia('(max-width: 900px)')
const open = ref(!mobile.matches)
const revision = ref(0)
watch(
  () => route.path,
  (path) => {
    if (session.store.allowed.includes(path) && !tabs.value.includes(path)) tabs.value.push(path)
    if (mobile.matches) open.value = false
    else
      void nextTick(() =>
        document.querySelector('.rail .el-menu-item.is-active')?.scrollIntoView({ block: 'nearest' }),
      )
  },
  { immediate: true },
)
function credentialsChanged() {
  session.store.clear()
  void session.router.replace('/login')
}
function close(path: string) {
  const at = tabs.value.indexOf(path)
  if (at < 1) return
  tabs.value.splice(at, 1)
  if (path === route.path) router.push(tabs.value[at - 1])
}
async function command(action: string) {
  if (action === 'logout') {
    await session.logout()
    return
  }
  try {
    await ElMessageBox.confirm(
      '将重置云总店与各分店的商品、库存、调拨、订单、退款、优惠券、会员、积分、兑换单、评价、导购、收货地址、活动、微站、公众号和商家设置。餐饮记录、演示密码、商城购物车和收藏仍保留。确定继续吗？',
      '重置演示数据',
      { type: 'warning', confirmButtonText: '确认重置', cancelButtonText: '取消' },
    )
    await session.api.reset()
    revision.value++
    await router.replace('/dashboard')
    ElMessage.success('演示数据已重置')
  } catch (e) {
    if (e instanceof Error) ElMessage.error(e.message)
  }
}
</script>
<template>
  <div class="layout" :class="{ expanded: open }">
    <div v-if="open" class="mask" @click="open = false" />
    <aside
      v-if="open"
      class="rail"
      :class="{ compact: menuRows > 14 }"
      :style="{ '--menu-rows': menuRows }"
    >
      <div class="brand">
        <Logo />微动 <span>{{ title }}</span>
      </div>
      <div class="rail-section">{{ section }}</div>
      <el-input
        class="nav-search"
        v-if="menuRows > 14"
        v-model="search"
        placeholder="查找菜单"
        aria-label="查找菜单"
        clearable
        size="small"
      />
      <small v-if="!navigation.length" class="nav-none">没有匹配的菜单</small>
      <el-menu
        class="navigation"
        :default-active="route.path"
        :default-openeds="menus.filter((m) => m.children).map((m) => m.key)"
        @select="(p: string) => router.push(p)"
      >
        <NavItems :items="navigation" />
      </el-menu>
      <div class="plan"><i />{{ profile.plan }} {{ session.accounts.length ? '演示账号' : '' }}</div>
    </aside>
    <div class="main">
      <header class="topbar">
        <button aria-label="展开或收起菜单" class="plain" @click="open = !open">
          <MenuIcon :size="20" />
        </button>
        <div class="crumb">
          <span>{{ section }}</span><ChevronRight :size="15" /><template v-if="group"
            ><span>{{ group.title }}</span
            ><ChevronRight :size="15" /></template
          >{{ active?.title }}
        </div>
        <div class="identity">
          <component :is="admin ? Building2 : Store" :size="16" />{{ profile.brand }} <span>/</span>
          {{ admin ? '全国' : profile.storeName }}
        </div>
        <el-dropdown @command="command" trigger="click">
          <button class="plain user" aria-label="账号菜单">
            <b>{{ profile.name.slice(0, 1) }}</b><span
              >{{ profile.name }} &nbsp;/&nbsp; {{ profile.role }}</span
            ><ChevronDown :size="15" />
          </button>
          <template #dropdown
            ><el-dropdown-menu>
              <el-dropdown-item
                v-if="
                  session.accounts.length &&
                  profile.plan === 'Ultra' &&
                  profile.permissions.includes('movement:create')
                "
                command="reset"
                ><RotateCcw :size="15" />重置演示数据</el-dropdown-item
              >
              <el-dropdown-item command="logout"><LogOut :size="15" />退出登录</el-dropdown-item>
            </el-dropdown-menu></template
          >
        </el-dropdown>
      </header>
      <nav class="tab-strip" aria-label="打开的页面">
        <div class="tab-list">
          <div v-for="(t, i) in tabs" :key="t" :class="{ current: t === route.path }" class="tab">
            <router-link :to="t">{{ allLinks.find((m) => m.path === t)?.title }}</router-link>
            <button
              v-if="i"
              class="plain"
              :aria-label="'关闭 ' + allLinks.find((m) => m.path === t)?.title"
              @click="close(t)"
            >
              <X :size="14" />
            </button>
          </div>
        </div>
        <button class="plain" aria-label="刷新当前页面" title="刷新当前页面" @click="revision++">
          <RefreshCw :size="16" />
        </button>
      </nav>
      <main class="content">
        <router-view v-slot="{ Component }"
          ><component
            :is="Component"
            :key="route.path + '#' + revision"
            :api="session.api"
            :profile="profile"
            @credentials-changed="credentialsChanged"
        /></router-view>
      </main>
    </div>
  </div>
</template>
