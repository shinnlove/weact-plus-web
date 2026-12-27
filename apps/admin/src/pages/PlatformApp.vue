<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { ArrowRight, LockKeyhole, UserRound } from '@lucide/vue'
import { spring } from '@weact/api'
import LoginLayout from '@weact/ui/LoginLayout.vue'
import { signInOffice } from '@weact/ui/liveOffice'
import PlatformContracts from './PlatformContracts.vue'

type Status = {
  authenticated: boolean
  role: string | null
  userId: string | null
  tenantId: string | null
}
const live = __WEACT_BACKEND__ === 'api'
const identity = shallowRef<Status>()
const username = ref('')
const password = ref('')
const error = ref('')
const busy = ref(true)
const tenant = new URLSearchParams(location.search).get('e_id') || ''

function checkOperator(s: Pick<Status, 'role' | 'userId' | 'tenantId'>) {
  const current = identity.value
  if (
    !current ||
    s.role !== 'PLATFORM' ||
    s.userId !== current.userId ||
    s.tenantId !== current.tenantId
  )
    throw Object.assign(new Error('登录身份已变更'), { status: 401 })
}
const transport: ReturnType<typeof spring> =
  __WEACT_BACKEND__ === 'api'
    ? spring({ token: () => '' }, checkOperator)
    : async (path, fields, key) => {
        const demo = await import('./platformDemo')
        return demo.request(path, fields instanceof URLSearchParams ? fields : undefined, key)
      }

function lock(message = '') {
  identity.value = undefined
  username.value = password.value = ''
  error.value = message
}

// 业务组件只在平台身份确认后挂载。写操作由 spring 校验当前会话和 CSRF。
async function request<T>(path: string, fields?: object, key?: string): Promise<T> {
  const current = identity.value
  if (!current) throw new Error('请先登录超级管理后台')
  try {
    if (live && !fields) checkOperator(await transport<Status>('/auth/status'))
    if (identity.value !== current) throw new Error('登录已失效')
    return await transport<T>(path, fields, key)
  } catch (e) {
    const status = (e as { status?: number })?.status
    if (identity.value === current && (status === 401 || status === 403))
      lock('登录已失效或权限已变更，请重新登录')
    throw e
  }
}
async function logout() {
  try {
    await request('/auth/logout', {})
    lock()
  } catch {
    if (identity.value) lock('未能确认服务器已退出，请检查网络并刷新核实')
  }
}
async function fillDemo() {
  if (__WEACT_BACKEND__ === 'api') return
  const { demoAccount } = await import('./platformDemo')
  username.value = demoAccount.username
  password.value = demoAccount.password
  error.value = ''
}
async function authenticate(submit = false) {
  busy.value = true
  error.value = ''
  try {
    if (submit && __WEACT_BACKEND__ !== 'api') {
      const demo = await import('./platformDemo')
      demo.login(username.value.trim(), password.value)
    }
    const s = await transport<Status>('/auth/status')
    if (s.authenticated !== true) return
    if (s.role !== 'PLATFORM' || !s.userId || !s.tenantId)
      throw new Error('此入口仅供超级管理员使用，请更换账号')
    username.value = ''
    identity.value = s
  } catch (e) {
    error.value = e instanceof Error ? e.message : '无法确认登录状态，请重试'
  } finally {
    password.value = ''
    busy.value = false
  }
}
function signIn() {
  if (busy.value) return
  if (live) signInOffice(/^[\w-]{1,32}$/.test(tenant) ? tenant : '', true)
  else if (username.value.trim() && password.value) void authenticate(true)
}
async function recheck() {
  const current = identity.value
  if (!current || document.hidden) return
  try {
    const s = await transport<Status>('/auth/status')
    if (identity.value !== current) return
    if (s.authenticated !== true) return lock('登录已失效，请重新登录')
    checkOperator(s)
  } catch {
    if (identity.value === current) lock('无法确认当前身份，请重新登录')
  }
}
onMounted(() => {
  void authenticate()
  if (live) document.addEventListener('visibilitychange', recheck)
})
onUnmounted(() => document.removeEventListener('visibilitychange', recheck))
</script>

<template>
  <PlatformContracts v-if="identity" :request="request" :logout="logout" />
  <LoginLayout
    v-else
    role="超级管理后台"
    description="管理企业入驻、合同续期与门店服务授权。"
    foot="微动平台 · 独立管理入口"
    warehouse
  >
    <form @submit.prevent="signIn" autocomplete="off">
      <span class="entry">{{ live ? '平台专属入口' : '平台专属入口 · 离线演示' }}</span>
      <h1>超级管理员登录</h1>
      <p>{{ live ? '请使用超级管理员账号在认证中心登录。' : '请使用平台演示账号登录。' }}</p>
      <template v-if="!live">
        <label for="username">超级管理员账号</label>
        <el-input
          id="username"
          v-model="username"
          :prefix-icon="UserRound"
          size="large"
          placeholder="请输入账号"
          autocomplete="off"
        />
        <label for="password">登录密码</label>
        <el-input
          id="password"
          v-model="password"
          :prefix-icon="LockKeyhole"
          size="large"
          type="password"
          show-password
          placeholder="请输入密码"
          autocomplete="off"
        />
      </template>
      <div role="alert" class="error">{{ error }}</div>
      <el-button
        type="primary"
        size="large"
        native-type="submit"
        :loading="busy"
        :disabled="!live && (!username.trim() || !password)"
      >
        {{ live ? '前往统一登录' : '进入超级管理后台' }}<ArrowRight :size="17" />
      </el-button>
      <small v-if="!live"
        ><button type="button" class="plain fill" :disabled="busy" @click="fillDemo">填入演示账号</button
        >仅供体验，请勿输入真实密码。</small
      >
    </form>
  </LoginLayout>
</template>
<style scoped>
.fill {
  color: var(--accent);
  margin-right: 8px;
  font: inherit;
  font-weight: 600;
}
</style>
