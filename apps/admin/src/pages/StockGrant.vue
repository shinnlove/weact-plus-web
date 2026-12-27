<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { BranchListing, MerchantApi } from '@weact/api'
import { message } from '@weact/ui/useStock'
const props = defineProps<{
  api: MerchantApi
  product: { id: string; name: string }
  disabled: boolean
}>()
const emit = defineEmits<{ saved: [] }>()
const granting = ref(false),
  busy = ref(false)
const branches = ref<BranchListing[]>([])
const grants = ref<string[]>([])
let snapshot = ''
const selected = (rows: BranchListing[]) =>
  rows
    .filter((b) => b.distribution_enabled === 1)
    .map((b) => b.subbranch_id)
    .sort()
const changed = computed(() => JSON.stringify([...grants.value].sort()) !== snapshot)
async function open() {
  if (busy.value) return
  busy.value = true
  try {
    branches.value = (await props.api.distribution.read(props.product.id)).branches
    grants.value = selected(branches.value)
    snapshot = JSON.stringify(grants.value)
    granting.value = true
  } catch (error) {
    ElMessage.error(message(error))
  } finally {
    busy.value = false
  }
}
async function save() {
  if (busy.value || !changed.value) return
  busy.value = true
  try {
    const id = props.product.id
    const { branches } = await props.api.distribution.read(id)
    if (JSON.stringify(selected(branches)) !== snapshot) {
      granting.value = false
      throw Error('销售资格已由其他人调整，请重新打开')
    }
    await props.api.distribution.save([id], grants.value)
    granting.value = false
    ElMessage.success('销售资格已保存')
    emit('saved')
  } catch (error) {
    ElMessage.error(message(error))
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <el-button :disabled="disabled || busy" @click="open">销售授权</el-button>
  <el-dialog
    v-model="granting"
    title="销售授权"
    width="min(96%,540px)"
    :close-on-click-modal="false"
    :show-close="!busy"
    :close-on-press-escape="!busy"
  >
    <strong>{{ product.name }}</strong>
    <p>勾选门店获得整款销售资格。取消勾选即撤回资格并下架，原有库存将保留。</p>
    <el-checkbox-group v-model="grants">
      <el-checkbox
        v-for="b in branches"
        :key="b.subbranch_id"
        :value="b.subbranch_id"
        :disabled="busy || (b.closed_status === 1 && b.distribution_enabled !== 1)"
      >
        {{ b.subbranch_name }}（{{ b.closed_status ? '停业' : '营业' }} · 可用
        {{ b.current_storage }} 件）
      </el-checkbox>
    </el-checkbox-group>
    <template #footer>
      <el-button :disabled="busy" @click="granting = false">返回</el-button>
      <el-button type="primary" :loading="busy" :disabled="!changed || busy" @click="save"
        >保存授权</el-button
      >
    </template>
  </el-dialog>
</template>
<style scoped>
.el-checkbox-group {
  display: grid;
  max-height: 40vh;
  overflow: auto;
}
</style>
