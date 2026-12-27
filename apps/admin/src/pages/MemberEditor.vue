<script setup lang="ts">
import { reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { Store } from '@weact/api'
import type { MemberDirectory, MemberForm, MemberRecord, Program } from '@weact/ui/memberDirectory'
import { failureText } from '@weact/ui/OrderList'

const { directory, member, program, stores } = defineProps<{
  directory: MemberDirectory
  member?: MemberRecord
  program: Program
  stores: Store[]
}>()
const emit = defineEmits<{ close: []; saved: []; refresh: [] }>()
const login = reactive({ account: member?.account ?? '', password: '' })
const form = reactive<MemberForm>({
  name: member?.name ?? '',
  nickname: member?.nickname ?? '',
  phone: member?.phone ?? '',
  gender: member?.gender ?? '保密',
  birthday: member?.birthday ?? '',
  email: member?.email ?? '',
  address: member?.address ?? '',
  storeId: member?.storeId ?? 'cloud',
  cardNumber: member?.cardNumber ?? '',
  manualLevel: member?.manualLevel ?? (directory.accounts ? 0 : null),
})
const error = ref('')
const saving = ref(false)
const stale = ref(false)
const { accounts } = directory
async function save() {
  if (saving.value || stale.value) return
  const data = {
    ...form,
    name: form.name.trim(),
    nickname: form.nickname.trim(),
    phone: form.phone.trim(),
    email: form.email.trim(),
    address: form.address.trim(),
    cardNumber: form.cardNumber.trim(),
    birthday: form.birthday || '',
  }
  if (!data.name) error.value = '请填写会员姓名'
  else if (!accounts && !/^1[3-9]\d{9}$/.test(data.phone)) error.value = '请填写有效的 11 位手机号码'
  else if (!accounts && data.cardNumber && !/^[A-Za-z0-9-]{4,32}$/.test(data.cardNumber))
    error.value = '会员卡号须为 4 至 32 位字母、数字或连字符'
  else if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) error.value = '请填写有效的邮箱'
  else error.value = ''
  if (error.value) return
  saving.value = true
  try {
    await directory.save(data, login, member)
    login.password = ''
    ElMessage.success(member ? '已更新会员资料' : '会员档案已保存')
    emit('saved')
  } catch (err) {
    error.value = failureText(err)
    stale.value = /刷新|版本|已变更|已更新/.test(error.value)
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <el-drawer
    :model-value="true"
    :title="member ? '编辑会员' : '新增会员'"
    size="min(600px, 96vw)"
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    @close="emit('close')"
  >
    <el-form label-position="top" :disabled="saving || stale" @submit.prevent="save">
      <p v-if="!accounts" class="notice">演示数据仅存于当前浏览器，请使用虚构的会员信息。</p>
      <h3>基本信息</h3>
      <div class="pair">
        <el-form-item label="会员姓名" required
          ><el-input v-model="form.name" :maxlength="accounts ? 50 : 30" placeholder="请输入会员姓名"
        /></el-form-item>
        <el-form-item label="手机号" :required="!accounts"
          ><el-input
            v-model="form.phone"
            :maxlength="accounts ? 20 : 11"
            inputmode="tel"
            :placeholder="accounts ? '可选' : '请输入 11 位手机号'"
        /></el-form-item>
        <template v-if="accounts">
          <el-form-item label="登录账号" required>
            <el-input
              v-model.trim="login.account"
              :disabled="!!member"
              maxlength="50"
              autocomplete="off"
            />
          </el-form-item>
          <el-form-item v-if="!member" label="初始口令" required>
            <el-input
              v-model="login.password"
              type="password"
              autocomplete="new-password"
              placeholder="至少 8 个字符，最多 72 字节"
            />
          </el-form-item>
        </template>
        <el-form-item label="昵称"
          ><el-input v-model="form.nickname" :maxlength="accounts ? 50 : 30" placeholder="可选"
        /></el-form-item>
        <el-form-item label="性别"
          ><el-radio-group v-model="form.gender"
            ><el-radio-button v-for="g in ['女', '男', '保密']" :key="g" :value="g">{{
              g
            }}</el-radio-button></el-radio-group
          ></el-form-item
        >
        <el-form-item label="生日"
          ><el-date-picker
            v-model="form.birthday"
            type="date"
            value-format="YYYY-MM-DD"
            placeholder="选择出生日期"
            :disabled-date="(d: Date) => d.getTime() > Date.now()"
        /></el-form-item>
        <el-form-item label="邮箱"
          ><el-input v-model="form.email" maxlength="100" placeholder="name@example.com"
        /></el-form-item>
      </div>
      <el-form-item label="联系地址"
        ><el-input v-model="form.address" maxlength="200" placeholder="可选"
      /></el-form-item>
      <h3>会员归属</h3>
      <div class="pair">
        <el-form-item label="归属门店" required
          ><el-select v-model="form.storeId" aria-label="选择归属门店"
            ><el-option v-for="s in stores" :key="s.id" :label="s.name" :value="s.id" /></el-select
        ></el-form-item>
        <el-form-item label="会员等级" required>
          <el-select
            :model-value="form.manualLevel ?? 0"
            aria-label="选择会员等级"
            @update:model-value="form.manualLevel = accounts ? $event : $event || null"
          >
            <el-option v-if="!accounts" label="按积分自动定级" :value="0" />
            <el-option
              v-else-if="!program.tiers.some((t) => t.level === 0)"
              label="普通会员"
              :value="0"
            />
            <el-option
              v-for="t in program.tiers.filter((t) => !('removed' in t && t.removed))"
              :key="t.level"
              :label="accounts ? t.name : '指定 · ' + t.name"
              :value="t.level"
            />
          </el-select>
        </el-form-item>
      </div>
      <el-form-item label="会员卡号"
        ><el-input
          v-model="form.cardNumber"
          maxlength="32"
          :placeholder="
            accounts
              ? '原门店会员卡号，可选'
              : member
                ? '留空保留原卡号'
                : '可填原门店卡号，留空自动发卡'
          "
      /></el-form-item>
      <p v-if="!accounts" class="hint">
        手动指定等级后，积分变动不会改变等级。改回自动定级即可恢复按积分计算。
      </p>
    </el-form>
    <template #footer>
      <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" />
      <el-button :disabled="saving" @click="emit('close')">取消</el-button>
      <el-button v-if="stale" type="primary" @click="emit('refresh')">刷新列表</el-button>
      <el-button v-else type="primary" :loading="saving" @click="save">保存会员</el-button>
    </template>
  </el-drawer>
</template>
<style scoped>
h3 {
  font-size: 15px;
  margin-bottom: 16px;
}
.pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 16px;
}
.pair :deep(.el-date-editor) {
  width: 100%;
}
.notice {
  padding: 12px 16px;
  color: var(--shade);
  background: var(--soft);
  border-radius: 8px;
  margin-bottom: 18px;
}
.hint {
  font-size: 13px;
  line-height: 1.7;
  color: #65768e;
}
.el-alert {
  margin-bottom: 12px;
}
@media (max-width: 540px) {
  .pair {
    grid-template-columns: 1fr;
  }
}
</style>
