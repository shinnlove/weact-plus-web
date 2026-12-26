<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RefreshCw } from '@lucide/vue'
import { spring, type Profile } from '@weact/api'

const props = defineProps<{ profile: Profile }>()
type Binding = {
  mode: 'direct' | 'component'
  appid?: string
  original_id?: string
  revision: number
  rotation_enabled: boolean
  'app-secret-configured'?: boolean
  'message-token-configured'?: boolean
  'encoding-key-configured'?: boolean
}
type OfficialAccount = {
  nick_name?: string
  user_name?: string
  principal_name?: string
}
type Session = { authenticated: boolean; role: string; userId: string; tenantId: string }
const binding = ref<Binding>()
const account = ref<OfficialAccount>()
const scopes = ref<number[]>()
const busy = ref(false)
const warning = ref('')
const secure = window.isSecureContext
let owner: Pick<Session, 'tenantId' | 'userId'> | undefined
const request = spring({ token: () => '' }, (session) => {
  if (!owner || session.role !== 'MERCHANT' || session.tenantId !== owner.tenantId || session.userId !== owner.userId)
    throw Object.assign(new Error('登录身份已变更'), { status: 403 })
})
function configured(value?: boolean) {
  return value === true ? '已配置' : value === false ? '未配置' : '待核实'
}
function failure(error: unknown, fallback: string) {
  const status = (error as { status?: number })?.status
  warning.value = status === 401 || status === 403 ? '请使用本企业的云总店账号重新登录。' : fallback
}
async function read() {
  if (busy.value || props.profile.scope !== 'admin') return
  busy.value = true
  warning.value = ''
  account.value = undefined
  scopes.value = undefined
  binding.value = undefined
  owner = undefined
  try {
    const session = await request<Session>('/auth/status')
    if (!session.authenticated || session.role !== 'MERCHANT' || !session.tenantId || !session.userId)
      throw { status: 403 }
    const row = await request<Binding>('/Admin/EnterpriseSetRequest/bindingStatus')
    if (!['direct', 'component'].includes(row.mode) || !Number.isSafeInteger(row.revision))
      throw new Error('未取得绑定状态')
    owner = { tenantId: session.tenantId, userId: session.userId }
    binding.value = row
    if (row.mode === 'component' && row.appid) {
      try {
        const granted = await request<number[]>('/wechat/open/authorizer/scopes')
        if (!Array.isArray(granted) || !granted.every(Number.isSafeInteger))
          throw new Error('微信权限记录无效')
        scopes.value = granted
        const result = await request<OfficialAccount>('/wechat/open/authorizer/profile')
        if (!result.user_name || (row.original_id && row.original_id !== result.user_name))
          throw new Error('公众号标识待复核')
        account.value = result
      } catch (error) {
        failure(error, '暂未从微信核实授权资料。请核对公众号和开放平台配置，或重新发起授权。')
      }
    }
  } catch (error) {
    failure(error, '未取得公众号绑定状态，请稍后重新读取。')
  } finally {
    busy.value = false
  }
}

async function authorize() {
  if (!secure || busy.value || binding.value?.mode !== 'component' || !binding.value.appid) return
  busy.value = true
  warning.value = ''
  try {
    // 由原 Java 流程生成与商家、操作员和设备绑定的一次性回调，前端不拼接预授权码。
    const result = await request<{ url: string }>('/wechat/open/preAuth', {})
    const url = new URL(result.url)
    const callback = new URL(url.searchParams.get('redirect_uri') || '')
    if (url.origin !== 'https://mp.weixin.qq.com' || url.pathname !== '/cgi-bin/componentloginpage' ||
        url.username || url.password || !url.searchParams.get('component_appid') ||
        !url.searchParams.get('pre_auth_code') || callback.origin !== window.location.origin ||
        callback.username || callback.password || callback.pathname !== '/wechat/open/authorizeCheck' ||
        !callback.searchParams.get('state')) throw new Error('授权地址配置不匹配')
    window.location.assign(url.href)
  } catch (error) {
    failure(error, '无法发起扫码授权，请核对开放平台组件、授权回调域名和登录状态。')
  } finally {
    busy.value = false
  }
}
onMounted(read)
</script>

<template>
  <div class="page-head">
    <div>
      <h1>公众号授权</h1>
      <p>{{ profile.brand }} · 公众号身份由平台登记</p>
    </div>
    <el-button :loading="busy" :icon="RefreshCw" @click="read">重新读取</el-button>
  </div>
  <el-alert v-if="warning" type="warning" :title="warning" :closable="false" />
  <section v-if="binding" class="panel official-binding">
    <h2>{{ binding.mode === 'component' ? '开放平台代授权' : '直连公众号' }}</h2>
    <dl>
      <dt>应用 AppID</dt><dd>{{ binding.appid || '待平台登记' }}</dd>
      <dt>公众号原始 ID</dt><dd>{{ binding.original_id || account?.user_name || '待平台登记' }}</dd>
      <template v-if="binding.mode === 'component'">
        <dt>微信权限集 ID</dt>
          <dd>{{ scopes ? scopes.join('、') || '暂无有效权限记录' : '未取得授权记录' }}</dd>
        <dt>授权资料</dt><dd>{{ account ? '已从微信读取' : busy ? '查询中' : '待核实' }}</dd>
        <template v-if="account">
          <dt>公众号名称</dt><dd>{{ account.nick_name || '微信未返回' }}</dd>
          <dt>主体名称</dt><dd>{{ account.principal_name || '微信未返回' }}</dd>
        </template>
      </template>
      <template v-else>
        <dt>应用密钥</dt><dd>{{ configured(binding['app-secret-configured']) }}</dd>
        <dt>消息验签令牌</dt><dd>{{ configured(binding['message-token-configured']) }}</dd>
        <dt>消息加解密密钥</dt><dd>{{ configured(binding['encoding-key-configured']) }}</dd>
        <dt>后台凭据修订</dt><dd>{{ binding.revision }}</dd>
      </template>
    </dl>
    <p v-if="!secure">请通过 HTTPS 管理公众号授权。</p>
    <template v-else-if="binding.mode === 'component'">
      <p v-if="!binding.appid">请先由平台登记本企业公众号 AppID。</p>
      <template v-else>
        <p>取消授权请在微信公众平台的第三方授权管理中操作，收到微信撤权通知后，此处将清除权限。换绑时先撤销旧账号，再由平台登记新账号并重新扫码。</p>
        <p>请在微信官方页面扫码并确认。完成授权后返回本页，点击“重新读取”核对公众号资料。</p>
        <el-button type="primary" :loading="busy" @click="authorize">
          {{ account ? '重新发起微信授权' : '前往微信扫码授权' }}
        </el-button>
      </template>
    </template>
    <template v-else>
      <p v-if="!binding.rotation_enabled">更新凭据前，请由平台登记 AppID、公众号原始 ID 和凭据保护密钥。</p>
      <p v-else>请在绑定页更新本企业公众号凭据。更新完成后，返回本页重新读取状态。</p>
      <a href="/Admin/EnterpriseSet/bindPublicNumber" target="_blank" rel="noopener noreferrer">打开公众号绑定页</a>
    </template>
  </section>
</template>

<style scoped>
.official-binding { padding: 24px; margin-top: 16px; }
h2 { font-size: 18px; margin: 0; }
dl { display: grid; grid-template-columns: minmax(7rem, 10rem) 1fr; gap: 16px; margin: 24px 0; }
dd { margin: 0; overflow-wrap: anywhere; }
dt, p { color: #586873; line-height: 1.6; }
a { color: #11664e; font-weight: 600; }
</style>
