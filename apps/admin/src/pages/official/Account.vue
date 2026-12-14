<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { MerchantApi, Profile } from '@weact/api'
import { choosePicture, duplicate, stamp, useOfficial, validUrl } from './model'
const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const { data, save, busy, ready, error, reload } = useOfficial(props.api, props.profile)
const tabs = ['企业资料', '绑定公众号', '开放平台授权', '微信支付 V2', '微信支付 V3']
const tab = ref(0)
const fields = {
  wechat: '微信账号 *',
  wechatName: '公众号名称 *',
  name: '企业名称 *',
  site: '站点名称',
  phone: '联系电话',
  focus: '关注跳转网址',
  province: '省 *',
  city: '市 *',
  county: '区县 *',
  address: '详细地址 *',
  longitude: '经度',
  latitude: '纬度',
}
const pictures = { square: '方形标志', rect: '横版标志', qr: '公众号二维码' }
const credentials = {
  2: ['PaySignKey', 'Partner ID', 'Partner Key'],
  3: [
    'MCHID',
    'PaySignKey',
    'apiclient_cert.p12',
    'apiclient_cert.pem',
    'apiclient_key.pem',
    'rootca.pem',
  ],
}
const version = computed(() => (tab.value === 3 ? 2 : 3))
const sample = ref<string[]>([]),
  enabled = ref(false),
  secret = ref(false),
  confirmAuth = ref(false)
const info = ref(duplicate(data.value.info))
function reset() {
  const s = data.value
  info.value = duplicate(s.info)
  secret.value = s.binding.configured
  enabled.value = s.pay.version === version.value
  sample.value = s.pay[version.value === 2 ? 'v2' : 'v3'] ? [...credentials[version.value]] : []
}
watch([data, tab], reset)
async function saveInfo() {
  const d = duplicate(info.value)
  if (
    ![d.name, d.wechat, d.wechatName, d.province, d.city, d.county, d.address].every((value) =>
      value.trim(),
    )
  )
    return ElMessage.warning('请填写账号、公众号、企业名称以及完整地址')
  if (d.phone && !/^[\d ()+-]{7,18}$/.test(d.phone)) return ElMessage.warning('请输入正确的联系电话')
  if (d.focus && !validUrl(d.focus)) return ElMessage.warning('关注跳转网址须以 http 或 https 开头')
  if (
    !(await ElMessageBox.confirm('保存修改后的企业资料？', '确认保存', {
      confirmButtonText: '保存',
      cancelButtonText: '取消',
    })
      .then(() => true)
      .catch(() => false))
  )
    return
  if (
    await save((s) => {
      s.info = d
    })
  )
    ElMessage.success('企业资料已保存')
}
async function bind() {
  if (!secret.value) return ElMessage.warning('请选择模拟 AppSecret')
  if (
    await save((s) => {
      s.binding.configured = true
    })
  )
    ElMessage.success('模拟公众号已绑定')
}
async function authorize() {
  if (
    await save((s) => {
      s.authTime = stamp()
    })
  ) {
    confirmAuth.value = false
    ElMessage.success('模拟授权成功')
  }
}
async function savePay() {
  const v = version.value,
    list = credentials[v],
    open = enabled.value
  if (list.some((key) => !sample.value.includes(key))) return ElMessage.warning('请先选择全部模拟凭据')
  if (
    open &&
    data.value.pay.version &&
    data.value.pay.version !== v &&
    !(await ElMessageBox.confirm(
      '启用 V' + v + ' 将关闭 V' + data.value.pay.version + '，确认切换？',
      '切换模拟支付版本',
      { confirmButtonText: '确认切换', cancelButtonText: '取消' },
    )
      .then(() => true)
      .catch(() => false))
  )
    return
  if (
    await save((s) => {
      s.pay[v === 2 ? 'v2' : 'v3'] = stamp()
      if (open) s.pay.version = v
      else if (s.pay.version === v) s.pay.version = 0
    })
  )
    ElMessage.success('模拟支付设置已保存')
}
</script>
<template>
  <section class="oa">
    <div class="page-head">
      <div>
        <h1>企业与公众号设置</h1>
        <small>仅使用虚构资料。演示不会连接微信、发起支付或读取真实凭据。</small>
      </div>
      <el-button @click="reload()" :disabled="busy">重新读取</el-button>
    </div>
    <p v-if="error" role="alert" class="oa-error">{{ error }}</p>
    <template v-if="ready">
      <nav class="oa-launch">
        <button
          v-for="(label, i) in tabs"
          :key="i"
          :disabled="busy"
          :class="{ active: tab === i }"
          @click="tab = i"
        >
          {{ label }}
        </button>
      </nav>
      <div class="oa-split">
        <aside class="oa-panel">
          <div class="oa-cover">
            <img v-if="data.info.rect" :src="data.info.rect" alt="横版标志" /><strong>{{
              data.info.name
            }}</strong>
          </div>
          <h2 style="margin: 15px 0">{{ data.info.wechatName }}</h2>
          <div class="oa-bar">
            公众号绑定<el-tag :type="data.binding.configured ? 'success' : 'info'">{{
              data.binding.configured ? '已模拟绑定' : '未绑定'
            }}</el-tag>
          </div>
          <div class="oa-bar">
            开放平台<el-tag :type="data.authTime ? 'success' : 'info'">{{
              data.authTime ? '已模拟授权' : '未授权'
            }}</el-tag>
          </div>
          <div class="oa-bar">
            微信支付<el-tag :type="data.pay.version ? 'success' : 'info'">{{
              data.pay.version ? '模拟启用 V' + data.pay.version : '未启用'
            }}</el-tag>
          </div>
        </aside>
        <main class="oa-panel">
          <div class="oa-bar">
            <h2>{{ tabs[tab] }}</h2>
            <el-button v-if="tab !== 2" link @click="reset">重置本页</el-button>
          </div>
          <template v-if="tab === 0">
            <div class="oa-twocol">
              <label v-for="(label, key) in fields" :key="key" class="oa-field"
                >{{ label }}<input v-model.trim="info[key]"
              /></label>
              <label class="oa-field"
                >行业<select v-model="info.industry">
                  <option v-for="name in ['其他', '服装', '家政', '旅游', '文化', '科技']" :key="name">
                    {{ name }}
                  </option>
                </select></label
              >
            </div>
            <div class="oa-shade">
              <div v-for="(label, key) in pictures" :key="key" class="oa-bar">
                <img v-if="info[key]" :src="info[key]" :alt="label" class="logo" />
                <label class="oa-field"
                  >{{ label
                  }}<input
                    type="file"
                    accept="image/png,image/jpeg,image/gif"
                    @change="choosePicture($event, (value) => (info[key] = value))"
                /></label>
                <el-button v-if="info[key]" link type="danger" @click="info[key] = ''">移除</el-button>
              </div>
              <small>仅在当前浏览器预览和保存。请使用虚构 JPG、GIF 或 PNG 图片，单张最多 200 KB。</small>
            </div>
            <div class="oa-buttons">
              <el-button type="primary" :loading="busy" @click="saveInfo">保存企业资料</el-button>
            </div>
          </template>
          <template v-else-if="tab === 1">
            <p class="oa-tip">服务地址和 Token 需由服务端生成。此处仅模拟绑定过程。</p>
            <label class="oa-field"
              >公众号原始 ID<input readonly :value="data.binding.original"
            /></label>
            <label class="oa-field">AppID<input readonly :value="data.binding.appId" /></label>
            <label><input type="checkbox" v-model="secret" /> 使用模拟 AppSecret</label>
            <div class="oa-buttons">
              <el-button type="primary" :loading="busy" @click="bind">保存模拟绑定</el-button>
            </div>
          </template>
          <template v-else-if="tab === 2">
            <p>将模拟公众号「{{ data.info.wechatName }}」授权给微动平台。</p>
            <p class="oa-tip">
              {{ data.authTime ? '上次模拟授权时间 ' + data.authTime : '尚未完成授权' }}
            </p>
            <div class="oa-buttons">
              <el-button type="primary" @click="confirmAuth = true">{{
                data.authTime ? '重新模拟授权' : '开始模拟授权'
              }}</el-button>
            </div>
          </template>
          <template v-else>
            <div class="oa-bar">
              <small>保存时间 {{ data.pay[version === 2 ? 'v2' : 'v3'] || '尚未保存' }}</small>
              <el-button link type="primary" @click="sample = [...credentials[version]]"
                >载入模拟凭据</el-button
              >
            </div>
            <div class="oa-shade">
              <label v-for="item in credentials[version]" :key="item" class="oa-bar"
                ><span><input type="checkbox" v-model="sample" :value="item" /> {{ item }}</span
                ><small>{{ sample.includes(item) ? '已选用示例' : '待选择' }}</small></label
              >
            </div>
            <p class="oa-tip">
              模拟凭据仅记录配置状态。支付授权目录、请求和回调地址、维权与告警通知由真实服务提供，本演示不生成对外地址。
            </p>
            <label
              ><input type="checkbox" v-model="enabled" /> 立即启用微信支付 V{{ version }}（模拟）</label
            >
            <div class="oa-buttons">
              <el-button type="primary" :loading="busy" @click="savePay">保存支付设置</el-button>
            </div>
          </template>
        </main>
      </div>
    </template>
    <el-dialog title="模拟开放平台确认" v-model="confirmAuth" width="420px">
      <p>确认以当前企业身份完成模拟授权？本操作不会跳转至微信或获取访问令牌。</p>
      <template #footer
        ><el-button @click="confirmAuth = false">取消</el-button
        ><el-button type="primary" :loading="busy" @click="authorize">确认模拟授权</el-button></template
      >
    </el-dialog>
  </section>
</template>
<style scoped>
.logo {
  max-width: 150px;
  max-height: 70px;
  object-fit: contain;
}
.oa-shade label {
  cursor: pointer;
}
.oa-shade input[type='file'] {
  max-width: 100%;
}
</style>
