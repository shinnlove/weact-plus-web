<script setup lang="ts">
import { ref } from 'vue'
import type { Account } from '@weact/api'
const props = defineProps<{ accounts: Account[] }>()
const labels = ['账号或手机号', '注册密码', '再次输入密码', '联系人', '联系号码', '密码找回邮箱']
const open = ref(false),
  form = ref<string[]>([]),
  error = ref(''),
  verified = ref(false)
function begin() {
  form.value = labels.map(() => '')
  open.value = true
  error.value = ''
  verified.value = false
}
function check() {
  error.value = ''
  verified.value = false
  const missing = form.value.findIndex((v) => !v.trim())
  if (missing !== -1) return (error.value = '请填写' + labels[missing])
  if (form.value[1].trim() !== form.value[2].trim()) return (error.value = '两次密码填写不一致')
  if (!/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(form.value[5].trim()))
    return (error.value = '输入的邮箱格式不正确')
  if (props.accounts.some((a) => a.username === form.value[0].trim()))
    return (error.value = '演示账号已经存在')
  verified.value = true
  form.value[1] = form.value[2] = ''
}
</script>
<template>
  <button class="signup" type="button" @click="begin">商家注册</button>
  <el-dialog
    append-to-body
    width="min(92vw,470px)"
    v-model="open"
    title="商家注册"
    destroy-on-close
    @closed="form = []"
  >
    <el-alert
      type="info"
      :closable="false"
      title="仅演示原注册表单校验。请用虚构资料，不保存密码或开通商家权限。"
    />
    <el-form
      v-if="!verified"
      label-position="top"
      @submit.prevent="check"
      style="margin-top: 18px"
      autocomplete="off"
    >
      <el-form-item v-for="(label, i) in labels" :key="label" :label="label"
        ><el-input
          v-model="form[i]"
          :aria-label="label"
          :type="i === 1 || i === 2 ? 'password' : 'text'"
          :autocomplete="i === 1 || i === 2 ? 'new-password' : 'off'"
      /></el-form-item>
      <p v-if="error" role="alert" style="color: #c53d36; margin-bottom: 12px">{{ error }}</p>
      <el-button native-type="submit" type="primary">校验注册资料</el-button>
    </el-form>
    <el-result v-else icon="success" title="资料校验通过" sub-title="原注册服务待核，未开通账号。"
      ><template #extra><el-button @click="open = false">返回登录</el-button></template></el-result
    >
  </el-dialog>
</template>
<style scoped>
.signup {
  background: none;
  color: var(--accent);
  border: 0;
  cursor: pointer;
  padding: 10px 0;
  font: inherit;
  font-size: 14px;
}
</style>
