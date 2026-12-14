<script setup lang="ts">
import { ref } from 'vue'
import { ElMessageBox } from 'element-plus'
import { KeyRound } from '@lucide/vue'
import type { Profile, MerchantApi } from '@weact/api'
const emit = defineEmits<{ 'credentials-changed': [] }>()
const props = defineProps<{ profile: Profile; api: MerchantApi }>()
const form = ref(['', '', '']),
  error = ref(''),
  busy = ref(false)
const labels = ['原密码', '新密码', '确认新密码']
async function save() {
  if (busy.value || __WEACT_BACKEND__ === 'api') return
  const [old, pw, again] = form.value
  error.value = ''
  if (form.value.some((v) => !/^\w{4,16}$/.test(v)))
    return (error.value = '请输入 4 至 16 位字母、数字或下划线')
  if (pw !== again) return (error.value = '两次输入的新密码不一致')
  if (pw === old) return (error.value = '新密码与原密码一致')
  busy.value = true
  try {
    await ElMessageBox.confirm('修改后需要用新密码重新登录当前演示账号。', '确认修改密码', {
      confirmButtonText: '确认修改',
      cancelButtonText: '取消',
    })
    const { changePassword } = await import('@weact/mocks')
    await changePassword(localStorage, sessionStorage.getItem('weact:admin:token') || '', old, pw)
    sessionStorage.removeItem('weact:admin:token')
    emit('credentials-changed')
  } catch (e) {
    if (e instanceof Error) error.value = e.message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="page-head">
    <div>
      <h1>安全中心</h1>
      <p>{{ props.profile.brand }} · {{ props.profile.username }}</p>
    </div>
  </div>
  <section class="panel password">
    <KeyRound :size="25" />
    <h2>修改商家登录密码</h2>
    <p>
      仅限本地演示。请使用虚构密码，长度 4 至 16 位，允许字母、数字和下划线。修改后其他窗口需重新登录。
    </p>
    <el-form label-position="top" @submit.prevent="save"
      ><el-form-item v-for="(label, i) in labels" :key="label" :label="label"
        ><el-input
          v-model="form[i]"
          autocomplete="off"
          :aria-label="label"
          type="password"
          maxlength="16"
          show-password
      /></el-form-item>
      <p role="alert" v-if="error">{{ error }}</p>
      <el-button native-type="submit" type="primary" :loading="busy">修改密码</el-button></el-form
    >
  </section>
</template>
<style scoped>
.password {
  max-width: 600px;
  padding: 28px;
}
.password p {
  line-height: 1.7;
  color: #64748b;
  margin: 10px 0 18px;
}
.password [role='alert'] {
  color: var(--el-color-danger);
}
</style>
