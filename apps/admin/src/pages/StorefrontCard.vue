<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { qrData } from '@weact/ui/qr'
import { storefrontLink } from './storefrontLink'
const props = defineProps<{ eid: string; sid: string; gid?: string; name: string }>()
const sample = __WEACT_BACKEND__ !== 'api'
function open(event: MouseEvent) {
  if (__WEACT_BACKEND__ !== 'offline') return
  event.preventDefault()
  window.parent.postMessage({ weactPreview: 'mall' }, '*')
}
const link = ref(''),
  preview = ref(''),
  error = ref('')
const emit = defineEmits<{ close: [] }>()
async function render() {
  try {
    const origin = sample
      ? __WEACT_BACKEND__ === 'offline'
        ? 'https://wemall.weact.test'
        : location.origin
      : import.meta.env.VITE_WEMALL_ORIGIN || location.origin.replace('://admin.', '://wemall.')
    if (!sample && origin === location.origin && !import.meta.env.VITE_WEMALL_ORIGIN)
      throw Error('请配置商城访问地址后再生成二维码')
    link.value = storefrontLink(origin, props.eid, props.sid, props.gid)
    if (sample && __WEACT_BACKEND__ !== 'offline') link.value = link.value.replace('/shop/', '/wemall/')
    preview.value = await qrData(link.value)
  } catch (e) {
    error.value = e instanceof Error ? e.message : '名片生成失败'
  }
}
onMounted(render)
</script>
<template>
  <el-dialog
    :model-value="true"
    :title="gid ? '导购名片' : '门店二维码'"
    width="min(400px,90vw)"
    @close="emit('close')"
  >
    <div class="qr-card">
      <strong>{{ name }}</strong>
      <p v-if="error" role="alert">{{ error }}</p>
      <template v-if="preview">
        <img :src="preview" :alt="name + '二维码'" />
        <p v-if="sample">示例二维码，仅供预览。点击下方入口打开演示商城。</p>
        <p v-else>
          {{
            gid
              ? '顾客扫码后确认选择。在职状态和所属门店以扫码时为准。'
              : '登录后打开门店详情，停业后无法进入。'
          }}
        </p>
        <a @click="open" :href="link" target="_blank" rel="noopener noreferrer">打开商城入口</a>
        <a :href="preview" :download="name + '.png'">下载二维码</a>
      </template>
    </div>
  </el-dialog>
</template>
<style scoped>
.qr-card {
  text-align: center;
}
strong {
  font-size: 19px;
}
img {
  display: block;
  margin: 8px auto;
  width: 240px;
  max-width: 100%;
}
p {
  line-height: 1.8;
  color: var(--el-text-color-secondary);
}
a {
  display: inline-block;
  padding: 10px;
  color: var(--el-color-primary);
}
</style>
