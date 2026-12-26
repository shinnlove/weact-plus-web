<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { RefreshCw } from '@lucide/vue'
import { merchantSettings, type PaymentStatus, type Profile } from '@weact/api'

const props = defineProps<{ profile: Profile }>()
const api = merchantSettings({ token: () => '' })
const profiles = ref<PaymentStatus[]>([])
const selected = ref(0)
const current = computed(() => profiles.value[selected.value])
const channelNames = ['微信支付 APIv3', '支付宝 RSA2']
const modes = { ALIPAY: '应用公钥模式', ORDINARY: '直连商户', SERVICE: '特约商户', '': '尚未登记' }
const busy = ref(false)
const problem = ref('')
const secure = window.isSecureContext
const form = ref<HTMLFormElement>()

function reset() {
  form.value?.reset()
  problem.value = ''
}

function selectChannel(index: number) {
  reset()
  selected.value = index
}

function failure(error: unknown) {
  // 服务端错误只展示操作建议，禁止输出上传内容、浏览器请求或 SDK 详细错误。
  const status = (error as { status?: number })?.status
  problem.value =
    status === 403
      ? '当前账号没有支付配置权限。'
      : status === 401
        ? '登录已过期，请重新登录。'
        : status === 409
          ? '设置版本已变化，请重新读取后再操作。'
          : status === 400
            ? '请核对签约身份、文件格式、证书有效期和密钥。'
            : status === 503
              ? '签约资料或凭据保护服务不可用，请联系平台。'
              : '未能确认结果，请重新读取后核对。'
}

async function read() {
  if (busy.value || props.profile.scope !== 'admin') return
  reset()
  busy.value = true
  try {
    profiles.value = await api.read()
  } catch (error) {
    profiles.value = []
    failure(error)
  } finally {
    busy.value = false
  }
}

async function attachment(data: FormData, name: string) {
  const file = data.get(name)
  if (!(file instanceof File) || !file.size || file.size > 16384) throw { status: 400 }
  return file.text()
}

async function submit(kind: 'save' | 'switch') {
  const row = current.value
  if (busy.value || !secure || !row?.manageable || !form.value) return
  const element = form.value
  const snapshot = kind === 'save' ? new FormData(element) : null
  const message =
    kind === 'save'
      ? row.revision
        ? '更新本渠道的签名资料，保留当前收款开关。请确认已在渠道侧完成相应切换。'
        : '首次保存会接管当前配置并暂停新收款。核对后请再单独启用。'
      : row.enabled
        ? '暂停接收新付款，原交易仍按原签约主体处理。'
        : '允许新订单使用该渠道。请确认已在渠道核实所上传的资料。'
  busy.value = true
  problem.value = ''
  try {
    const confirmed = await ElMessageBox.confirm(message, channelNames[selected.value], {
      confirmButtonText: '确认',
      cancelButtonText: '取消',
      type: 'warning',
    })
      .then(() => true)
      .catch(() => false)
    if (!confirmed) return
    if (snapshot) {
      const data = snapshot
      const managed = row.mode !== 'SERVICE'
      profiles.value[selected.value] = await api.save(row, {
        appId: String(data.get('appId') || ''),
        merchantId: String(data.get('merchantId') || ''),
        privateKey: managed ? await attachment(data, 'privateKey') : undefined,
        certificate: managed ? await attachment(data, 'certificate') : undefined,
        apiV3Key: row.mode === 'ORDINARY' ? String(data.get('apiV3Key') || '') : undefined,
      })
    } else profiles.value[selected.value] = await api.change(row)
    ElMessage.success(kind === 'save' ? '已保存新版本' : '收款开关已更新')
  } catch (error) {
    failure(error)
  } finally {
    if (snapshot) element.reset()
    busy.value = false
  }
}
onMounted(read)
</script>

<template>
  <div class="page-head">
    <div>
      <h1>支付签约设置</h1>
      <p>{{ profile.brand }} · 仅管理本企业的签约凭据和新收款开关。</p>
    </div>
    <el-button :loading="busy" :icon="RefreshCw" @click="read">重新读取</el-button>
  </div>
  <el-alert v-if="problem" type="error" :title="problem" :closable="false" role="alert" />
  <div class="settings" v-if="current">
    <nav aria-label="支付渠道">
      <button
        v-for="(row, i) in profiles"
        :key="row.channel"
        :disabled="busy"
        :aria-pressed="selected === i"
        @click="selectChannel(i)"
      >
        <strong>{{ channelNames[i] }}</strong>
        <span>{{
          row.blocked
            ? '需平台复核'
            : row.revision
              ? row.enabled
                ? '收款中'
                : '已暂停'
              : row.registered
                ? '沿用部署配置'
                : '尚未登记'
        }}</span>
      </button>
    </nav>
    <section>
      <div class="row">
        <h2>{{ modes[current.mode] }}</h2>
        <el-tag v-if="current.revision && !current.blocked" :type="current.enabled ? 'success' : 'info'">
          {{ current.enabled ? '允许新收款' : '已暂停新收款' }}
        </el-tag>
      </div>
      <p v-if="current.registered">应用 {{ current.application }}　收款账号 {{ current.merchant }}</p>
      <p v-if="current.revision">
        修订 {{ current.revision }}　{{ current.updated?.replace('T', ' ') }}
      </p>
      <p v-else-if="current.registered">当前沿用部署配置，首次保存后需要单独启用新收款。</p>
      <el-alert
        v-if="current.blocked"
        type="error"
        title="当前版本无法核验。请由平台复核原签约身份与密钥，应用不会回退到部署配置。"
        :closable="false"
      />
      <el-alert
        v-else-if="!current.registered"
        type="info"
        title="请先由平台登记本企业签约主体与渠道验签资料。"
        :closable="false"
      />
      <el-alert
        v-else-if="!current.manageable"
        type="warning"
        title="平台尚未配置支付凭据保护密钥。"
        :closable="false"
      />
      <el-alert
        v-else-if="!secure"
        type="warning"
        title="请通过 HTTPS 管理支付凭据。"
        :closable="false"
      />
      <form v-else ref="form" :key="current.channel" autocomplete="off" @submit.prevent="submit('save')">
        <el-button
          v-if="current.revision"
          :disabled="busy"
          :type="current.enabled ? 'warning' : 'success'"
          native-type="button"
          @click="submit('switch')"
        >
          {{ current.enabled ? '暂停新收款' : '启用新收款' }}
        </el-button>
        <h3>{{ current.revision ? '替换签约资料' : '确认签约资料' }}</h3>
        <fieldset :disabled="busy">
          <label>应用 AppID<input name="appId" required maxlength="64" autocomplete="off" /></label>
          <label
            >{{
              current.mode === 'SERVICE'
                ? '特约商户号'
                : current.mode === 'ALIPAY'
                  ? '卖家 PID'
                  : '商户号'
            }}
            <input name="merchantId" required maxlength="32" pattern="[0-9]+" inputmode="numeric" />
          </label>
          <template v-if="current.mode !== 'SERVICE'">
            <label
              >商户私钥（PKCS#8）<input name="privateKey" type="file" accept=".pem,.txt,.key" required
            /></label>
            <label
              >{{ current.mode === 'ALIPAY' ? '应用公钥' : '商户 API 证书' }}（PEM）
              <input name="certificate" type="file" accept=".pem,.crt,.txt,.pub" required />
            </label>
            <label v-if="current.mode === 'ORDINARY'"
              >APIv3 密钥
              <input
                name="apiV3Key"
                type="password"
                autocomplete="new-password"
                required
                pattern="[A-Za-z0-9]{32}"
                maxlength="32"
              />
            </label>
          </template>
        </fieldset>
        <p v-if="current.mode === 'SERVICE'">
          服务商负责保管签名资料。请核对本企业的公众号及特约商户号。
        </p>
        <p v-else>
          每份文件最多 16 KB。仅校验本地格式和密钥配对，请在渠道核实签约状态。已保存的密钥不会回显。
        </p>
        <el-button type="primary" native-type="submit" :loading="busy">保存签约资料</el-button>
      </form>
    </section>
  </div>
</template>

<style scoped>
.settings {
  display: grid;
  grid-template-columns: 14rem 1fr;
  gap: 18px;
  margin-top: 20px;
  align-items: start;
}
nav,
section {
  background: white;
  border: 1px solid #e2e8e6;
  border-radius: 10px;
  padding: 14px;
  min-width: 0;
}
section {
  padding: 22px;
}
nav button {
  display: grid;
  width: 100%;
  gap: 6px;
  background: none;
  text-align: left;
  font: inherit;
  border: none;
  cursor: pointer;
  border-radius: 8px;
  padding: 14px;
}
nav button[aria-pressed='true'] {
  background: #ebf6f2;
  color: #12634e;
}
nav span,
p {
  color: #596a73;
  font-size: 13px;
  line-height: 1.7;
}
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
h2 {
  font-size: 18px;
  margin: 0;
}
h3 {
  font-size: 15px;
  margin: 20px 0 14px;
  padding-top: 18px;
  border-top: 1px solid #e4eae8;
}
fieldset {
  border: 0;
  padding: 0;
  margin: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  min-width: 0;
}
label {
  display: grid;
  gap: 7px;
  font-size: 14px;
  min-width: 0;
}
input {
  padding: 9px 10px;
  border-radius: 6px;
  border: 1px solid #ccd6d5;
  min-width: 0;
  max-width: 100%;
  font: inherit;
}
@media (max-width: 800px) {
  .settings,
  fieldset {
    grid-template-columns: 1fr;
  }
  nav {
    display: flex;
    padding: 6px;
  }
  nav button {
    padding: 10px;
  }
  section {
    padding: 15px;
  }
}
</style>
