<script setup lang="ts">
import { computed, ref } from 'vue'
import { LockKeyhole, UserRound, ArrowRight } from '@lucide/vue'
import type { ConsoleSession } from './session'
import Logo from './Logo.vue'
import NetworkArt from './NetworkArt.vue'

const props = defineProps<{
  session: ConsoleSession
  title: string
  role: string
  description: string
}>()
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
async function submit() {
  if (busy.value) return
  if (!username.value.trim() || !password.value) {
    error.value = '请填写账号和密码'
    return
  }
  busy.value = true
  error.value = ''
  try {
    await props.session.login(username.value.trim(), password.value)
  } catch (e) {
    error.value = e instanceof Error ? e.message : '登录失败，请重试'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <main class="login-page">
    <section class="login-visual">
      <div class="wordmark"><Logo /> 微动 <span>WeAct</span></div>
      <div class="visual-content">
        <h2>{{ role }}</h2>
        <p>{{ description }}</p>
        <NetworkArt :warehouse="admin" />
      </div>
      <div class="visual-foot"><i /> {{ admin ? '品牌商品与云库分拨' : '门店库存与区域调拨' }}</div>
    </section>
    <section class="login-panel">
      <form @submit.prevent="submit" class="auth" autocomplete="off">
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
        <div role="alert" class="error">{{ error }}</div>
        <el-button native-type="submit" type="primary" size="large" :loading="busy"
          >进入{{ title }}<ArrowRight :size="17"
        /></el-button>
        <small v-if="accounts.length">切换身份可体验套餐和手工授权差异。套餐分档仅供本地演示。</small>
      </form>
    </section>
  </main>
</template>
<style scoped>
.login-page {
  display: grid;
  grid-template-columns: 51% 49%;
  background: white;
  min-height: 100dvh;
}
.login-visual {
  background: radial-gradient(ellipse at 40% 68%, var(--glow), transparent 65%), var(--deep);
  color: white;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: clamp(28px, 4vw, 70px) 9%;
  overflow: hidden;
}
.wordmark {
  font-size: 24px;
  display: flex;
  gap: 9px;
  align-items: center;
  font-weight: 700;
}
.wordmark span {
  font-size: 21px;
  letter-spacing: -0.6px;
}
.visual-content {
  margin: 45px 0 22px;
}
.visual-content h2 {
  font-size: clamp(36px, 3.3vw, 56px);
  margin: 0;
  font-weight: 650;
  letter-spacing: 1px;
}
.visual-content p {
  color: #e0ebf6;
  font-size: clamp(15px, 1.25vw, 19px);
  line-height: 1.8;
  margin: 14px 0 38px;
}
.network {
  width: 100%;
  max-height: 44vh;
  overflow: visible;
}
.visual-foot {
  color: #d5e4f4;
  font-size: 14px;
  display: flex;
  align-items: center;
  gap: 10px;
}
.visual-foot i {
  width: 7px;
  height: 7px;
  background: var(--roof);
  border-radius: 100%;
}
.login-panel {
  display: grid;
  place-items: center;
  padding: 36px;
}
.auth {
  max-width: 405px;
  width: 100%;
  margin-top: -1vh;
}
.entry {
  color: var(--accent);
  background: var(--soft);
  font-weight: 550;
  display: inline-block;
  padding: 6px 12px;
  border-radius: 6px;
  font-size: 13px;
}
.auth h1 {
  font-size: 32px;
  margin: 25px 0 10px;
  line-height: 1.4;
}
.auth p {
  color: #627289;
  margin: 0 0 35px;
  font-size: 16px;
}
.auth label {
  display: block;
  font-size: 14px;
  font-weight: 600;
  margin: 21px 0 9px;
}
.auth :deep(.el-input__wrapper),
.auth :deep(.el-select__wrapper) {
  min-height: 46px;
  border-radius: 7px;
}
.auth :deep(.el-input__prefix-inner svg) {
  width: 18px;
  height: 18px;
}
.auth :deep(.el-button) {
  width: 100%;
  height: 49px;
  border-radius: 7px;
  font-size: 16px;
  font-weight: 600;
}
.auth :deep(.el-button svg) {
  margin-left: 13px;
}
.error {
  color: #b32f38;
  min-height: 42px;
  padding-top: 9px;
  font-size: 14px;
}
small {
  display: block;
  color: #6b788b;
  font-size: 13px;
  margin-top: 20px;
  line-height: 1.6;
}
@media (max-width: 780px) {
  .login-page {
    display: block;
  }
  .login-visual {
    padding: 28px 7%;
  }
  .visual-content,
  .visual-foot {
    display: none;
  }
  .login-panel {
    padding: 32px 7%;
  }
  .auth {
    margin: 0;
  }
}
</style>
