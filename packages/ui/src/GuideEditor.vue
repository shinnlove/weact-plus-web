<script setup lang="ts">
import { reactive, ref } from 'vue'
import type { Guide, GuideDraft, MerchantApi, Store } from '@weact/api'
import { failureText, orderTime } from './OrderList'

import LocalPhoto from './LocalPhoto.vue'
const demo = __WEACT_BACKEND__ !== 'api'
const { api, guide, stores, storeId, branch } = defineProps<{
  api: MerchantApi
  guide?: Guide
  stores: Pick<Store, 'id' | 'name'>[]
  storeId: string
  branch: boolean
}>()
const emit = defineEmits<{ saved: [guide: Guide]; close: [] }>()
const draft = reactive<GuideDraft>({
  storeId: guide?.storeId ?? storeId,
  number: guide?.number ?? '',
  name: guide?.name ?? '',
  nickname: guide?.nickname ?? '',
  phone: guide?.phone ?? '',
  sex: guide?.sex ?? '未填写',
  birthday: guide?.birthday ?? '',
  role: guide?.role ?? '普通导购',
  level: guide?.level ?? '普通',
  ...(guide?.avatar && { avatar: guide.avatar }),
  introduction: guide?.introduction ?? '',
})
const busy = ref(false)
const error = ref('')
const today = () => orderTime(new Date().toISOString()).slice(0, 10)

function validation() {
  if (!draft.storeId || !stores.some((s) => s.id === draft.storeId)) return '请选择所属门店'
  if (!/^[a-zA-Z0-9_-]{1,20}$/.test(draft.number.trim()))
    return '工号限 1 至 20 位字母、数字、短横线或下划线'
  if (!draft.name.trim()) return '请填写导购姓名'
  if (!/^1[3-9]\d{9}$/.test(draft.phone.trim())) return '请填写正确的 11 位手机号码'
  if (draft.birthday && draft.birthday > today()) return '出生日期不能晚于今天'
  return ''
}
async function save() {
  if (busy.value) return
  error.value = validation()
  if (error.value) return
  busy.value = true
  try {
    const data: GuideDraft = {
      ...draft,
      number: draft.number.trim(),
      name: draft.name.trim(),
      nickname: draft.nickname.trim(),
      phone: draft.phone.trim(),
      birthday: draft.birthday || '',
      introduction: draft.introduction.trim(),
    }
    const saved = guide
      ? await api.updateGuide(guide.id, { ...data, version: guide.version })
      : await api.createGuide(data)
    if ((guide && saved.id !== guide.id) || saved.storeId !== data.storeId)
      throw new Error('导购资料已变化，请刷新后核对')
    emit('saved', saved)
  } catch (e) {
    error.value = failureText(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <el-dialog
    :model-value="true"
    :title="guide ? '编辑导购' : '新增导购'"
    width="580px"
    align-center
    :close-on-click-modal="false"
    :close-on-press-escape="!busy"
    :show-close="!busy"
    @close="emit('close')"
  >
    <el-form label-position="top" :disabled="busy" @submit.prevent="save">
      <div class="pair">
        <el-form-item label="所属门店" required>
          <el-select
            v-if="!branch && !guide"
            aria-label="所属门店"
            v-model="draft.storeId"
            placeholder="请选择门店"
            filterable
          >
            <el-option v-for="s in stores" :key="s.id" :value="s.id" :label="s.name" />
          </el-select>
          <el-input
            v-else
            :model-value="guide?.storeName ?? stores[0]?.name"
            aria-label="所属门店"
            disabled
          />
        </el-form-item>
        <el-form-item for="guide-number" label="导购工号" required>
          <el-input v-model="draft.number" id="guide-number" placeholder="品牌内唯一" :maxlength="20" />
        </el-form-item>
        <el-form-item for="guide-name" label="导购姓名" required>
          <el-input v-model="draft.name" id="guide-name" placeholder="输入姓名" :maxlength="20" />
        </el-form-item>
        <el-form-item for="guide-phone" label="联系手机" required>
          <el-input
            v-model="draft.phone"
            id="guide-phone"
            placeholder="11 位手机号"
            inputmode="tel"
            autocomplete="off"
          />
        </el-form-item>
        <el-form-item for="guide-nickname" label="昵称">
          <el-input v-model="draft.nickname" id="guide-nickname" placeholder="选填" :maxlength="20" />
        </el-form-item>
        <el-form-item label="导购等级" required>
          <el-select v-model="draft.level" aria-label="导购等级">
            <el-option
              v-for="option in ['普通', '中级', '高级']"
              :key="option"
              :label="option"
              :value="option"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="性别">
          <el-select v-model="draft.sex" aria-label="性别">
            <el-option
              v-for="option in ['未填写', '男', '女']"
              :key="option"
              :label="option"
              :value="option"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="出生日期">
          <el-date-picker
            v-model="draft.birthday"
            type="date"
            aria-label="出生日期"
            value-format="YYYY-MM-DD"
            placeholder="选填"
          />
        </el-form-item>
      </div>
      <el-form-item label="导购类型" required>
        <el-radio-group v-model="draft.role" aria-label="导购类型">
          <el-radio-button value="普通导购">普通导购</el-radio-button>
          <el-radio-button value="大堂经理">大堂经理</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <el-form-item v-if="demo" label="导购头像"
        ><LocalPhoto label="选择头像" v-model="draft.avatar"
      /></el-form-item>
      <el-form-item label="服务介绍" for="guide-intro">
        <el-input
          v-model="draft.introduction"
          id="guide-intro"
          type="textarea"
          :rows="2"
          :maxlength="120"
          show-word-limit
          placeholder="选填，向顾客介绍擅长的风格或搭配建议"
        />
      </el-form-item>
    </el-form>
    <p>
      {{
        guide
          ? '所属门店不可修改，历史订单保留下单时的导购姓名。'
          : '新增导购默认启用，顾客可在所属门店选择该导购。'
      }}
    </p>
    <el-alert v-if="error" :title="error" type="error" show-icon @close="error = ''" />
    <template #footer>
      <el-button :disabled="busy" @click="emit('close')">取消</el-button>
      <el-button type="primary" :loading="busy" @click="save">保存导购</el-button>
    </template>
  </el-dialog>
</template>
<style scoped>
.pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 18px;
}
.pair :deep(.el-date-editor) {
  width: 100%;
}
p {
  color: #65768e;
  font-size: 13px;
  line-height: 1.7;
}
.el-alert {
  margin-top: 12px;
}
@media (max-width: 480px) {
  .pair {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
