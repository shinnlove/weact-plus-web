<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { LockKeyhole, UserRound, ArrowRight } from '@lucide/vue'
import type { ConsoleSession } from './session'
import { signInOffice } from './liveOffice'
import LoginLayout from './LoginLayout.vue'

const props = defineProps<{
  session: ConsoleSession
  title: string
  role: string
  description: string
}>()
const live = __WEACT_BACKEND__ === 'api'
const tenant = ref(new URL(location.href).searchParams.get('e_id') || '')
const admin = props.session.scope === 'admin'
const accounts = props.session.accounts
const username = ref(accounts[0]?.username || '')
const selected = computed(() => accounts.find((a) => a.username === username.value.trim())?.username)
const password = ref(accounts[0]?.password || '')
const busy = ref(false)
const error = ref('')
function choose(id: string) {
  const account = accounts.find((a) => a.username === id)
  if (account) {
    username.value = account.username
    password.value = account.password
    error.value = ''
  }
}
const verify = ref(''),
  picture = ref('')
async function renew(fill = false) {
  if (__WEACT_BACKEND__ === 'api') return
  const { challenge } = await import('@weact/mocks')
  picture.value = challenge(sessionStorage, props.session.scope)
  verify.value = fill ? picture.value : ''
}
onMounted(() => {
  choose(props.session.suggestedAccount())
  void renew(true)
})
async function submit() {
  if (busy.value) return
  if (!username.value.trim() || !password.value) {
    error.value = '请填写账号和密码'
    return
  }
  busy.value = true
  error.value = ''
  try {
    if (__WEACT_BACKEND__ !== 'api') {
      const { verifyChallenge } = await import('@weact/mocks')
      verifyChallenge(sessionStorage, props.session.scope, verify.value)
    }
    await props.session.login(username.value.trim(), password.value)
  } catch (e) {
    error.value = e instanceof Error ? e.message : '登录失败，请重试'
    if (
      __WEACT_BACKEND__ !== 'api' &&
      !sessionStorage.getItem('weact:mock:verify:' + props.session.scope)
    )
      await renew(true)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <LoginLayout
    :role="role"
    :description="description"
    :foot="admin ? '品牌商品与云库分拨' : '分店独立经营'"
    :warehouse="admin"
  >
    <form v-if="live" @submit.prevent="signInOffice(tenant)">
      <span class="entry">微动 · 统一登录</span>
      <h1>{{ title }}登录</h1>
      <p>前往认证中心，使用{{ admin ? '企业' : '门店员工' }}账号登录。</p>
      <label for="tenant">企业编号</label>
      <el-input
        id="tenant"
        v-model.trim="tenant"
        maxlength="64"
        placeholder="请输入企业编号"
        size="large"
      />
      <div role="alert" class="error">{{ session.authError.value }}</div>
      <el-button type="primary" size="large" native-type="submit" :disabled="!tenant"
        >前往统一登录<ArrowRight :size="17"
      /></el-button>
    </form>
    <form v-else @submit.prevent="submit" autocomplete="off">
      <span class="entry">{{ admin ? '品牌独立入口' : '门店独立入口' }}</span>
      <h1>{{ title }}登录</h1>
      <p>{{ admin ? '使用品牌企业账号登录' : '使用门店授权的员工账号登录' }}</p>
      <template v-if="accounts.length">
        <label for="demo">演示身份</label>
        <el-select
          id="demo"
          :model-value="selected"
          placeholder="选择演示身份"
          size="large"
          @change="choose"
          aria-label="演示身份"
        >
          <el-option
            v-for="a in accounts"
            :key="a.username"
            :value="a.username"
            :label="a.label + '  /  ' + a.plan"
          />
        </el-select>
      </template>
      <label for="username">{{ admin ? '企业账号' : '员工账号' }}</label>
      <el-input
        id="username"
        v-model="username"
        size="large"
        placeholder="请输入账号"
        :prefix-icon="UserRound"
        autocomplete="username"
      />
      <label for="password">登录密码</label>
      <el-input
        id="password"
        v-model="password"
        size="large"
        type="password"
        placeholder="请输入密码"
        :prefix-icon="LockKeyhole"
        autocomplete="current-password"
        show-password
      />
      <template v-if="accounts.length">
        <label for="verify">验证码 <small>演示已预填</small></label>
        <div class="code-line">
          <el-input
            id="verify"
            v-model="verify"
            maxlength="4"
            size="large"
            autocomplete="off"
            inputmode="numeric"
            placeholder="四位验证码"
          />
          <button type="button" aria-label="更换验证码" title="点击更换验证码" @click="renew()">
            {{ picture }}
          </button>
        </div>
      </template>
      <div role="alert" class="error">{{ error }}</div>
      <el-button native-type="submit" type="primary" size="large" :loading="busy"
        >进入{{ title }}<ArrowRight :size="17"
      /></el-button>
      <small v-if="accounts.length">切换身份可体验套餐和手工授权差异。套餐分档仅供本地演示。</small>
      <slot v-if="accounts.length" />
    </form>
  </LoginLayout>
</template>
<style scoped>
.code-line {
  display: flex;
  gap: 12px;
}
.code-line button {
  border: none;
  background: var(--soft);
  color: var(--deep);
  font:
    bold italic 20px Georgia,
    serif;
  letter-spacing: 6px;
  border-radius: 8px;
  min-width: 110px;
  cursor: pointer;
}
</style>
