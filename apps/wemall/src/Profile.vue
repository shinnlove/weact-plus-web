<script setup lang="ts">
import { ref, watch } from 'vue'
import { showToast } from 'vant'
import type { ProfileUpdate } from '@weact/api'
import { api, demo } from './shop'
import { useMember } from './useMember'
import { errorText } from './format'
import PageHeader from './PageHeader.vue'
import Notice from './Notice.vue'

const { center, loading, failure, reload } = useMember()
const draft = ref<ProfileUpdate>()
const pending = ref(false)
const error = ref('')
const stale = ref(false)
watch(center, (data) => {
  if (!data) return
  const { name, nickname, gender, phone, birthday, email, address, version } = data.member
  draft.value = { name, nickname, gender, phone, birthday, email, address, version }
  error.value = ''
  stale.value = false
})
async function save() {
  if (!draft.value || pending.value || !center.value?.member.enabled) return
  if (!draft.value.name.trim()) {
    error.value = '请填写姓名'
    return
  }
  if (!/^1[3-9]\d{9}$/.test(draft.value.phone)) {
    error.value = '请填写 11 位手机号码'
    return
  }
  pending.value = true
  error.value = ''
  try {
    center.value = await api.updateProfile(draft.value)
    showToast('个人资料已保存')
  } catch (e) {
    error.value = errorText(e)
    stale.value = (e as { status?: number }).status === 409
  } finally {
    pending.value = false
  }
}
</script>
<template>
  <main class="screen narrow">
    <PageHeader title="个人资料" fallback="/me" />
    <Notice
      v-if="failure || !draft || !center"
      :busy="loading || !failure"
      title="个人资料加载失败"
      :hint="failure"
    >
      <button class="button outline" @click="reload">重新加载</button>
    </Notice>
    <form v-else class="panel account-form" @submit.prevent="save">
      <p v-if="!center.member.enabled" class="failure">会员已停用，资料仅可查看。</p>
      <p v-else-if="demo" class="muted">演示资料与云总店同步，请勿填写真实个人信息。</p>
      <fieldset class="account-form" :disabled="pending || loading || !center.member.enabled">
        <label class="field"
          >姓名<input v-model.trim="draft.name" maxlength="30" autocomplete="name" required
        /></label>
        <label class="field"
          >昵称<input v-model.trim="draft.nickname" maxlength="30" autocomplete="nickname"
        /></label>
        <label class="field"
          >手机号码<input
            v-model.trim="draft.phone"
            type="tel"
            autocomplete="tel"
            maxlength="11"
            required
        /></label>
        <div class="pair">
          <label class="field"
            >性别<select v-model="draft.gender">
              <option>保密</option>
              <option>女</option>
              <option>男</option>
            </select></label
          >
          <label class="field">生日<input v-model="draft.birthday" type="date" /></label>
        </div>
        <label class="field"
          >邮箱<input v-model.trim="draft.email" type="email" maxlength="100" autocomplete="email"
        /></label>
        <label class="field"
          >联系地址<textarea
            v-model.trim="draft.address"
            rows="2"
            maxlength="200"
            placeholder="选填，与收货地址分开管理"
          />
        </label>
      </fieldset>
      <div v-if="error" role="alert" class="failure">{{ error }}</div>
      <button v-if="stale" type="button" class="button outline" :disabled="loading" @click="reload">
        放弃修改，重新加载
      </button>
      <button type="submit" class="button" :disabled="pending || loading || !center.member.enabled">
        {{ pending ? '保存中…' : '保存资料' }}
      </button>
    </form>
  </main>
</template>
<style scoped>
fieldset {
  min-width: 0;
  border: none;
  padding: 0;
  margin: 0;
}
</style>
