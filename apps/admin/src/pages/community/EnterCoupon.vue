<script setup lang="ts">
import { ref } from 'vue'
import { ElMessageBox } from 'element-plus'
const emit = defineEmits<{ close: [] }>()
const empty = () => ({ number: '', password: '', card: '', price: '', staff: '', remark: '' })
const form = ref(empty())
const error = ref('')
const reviewed = ref(false)
async function reset() {
  try {
    await ElMessageBox.confirm('确定清空本次录入内容？', '重置录入', {
      confirmButtonText: '清空',
      cancelButtonText: '取消',
    })
  } catch {
    return
  }
  form.value = empty()
  error.value = ''
  reviewed.value = false
}
async function verify() {
  const { number, password, card, price, staff } = form.value
  reviewed.value = false
  error.value = !number.trim()
    ? '请填写优惠券编号'
    : !password
      ? '请填写验证密码'
      : !card.trim()
        ? '请填写会员卡号'
        : !price
          ? '请选择商品价格'
          : !staff.trim()
            ? '请填写录入人'
            : ''
  if (error.value) return
  try {
    await ElMessageBox.confirm('请确认本次录入。只检查必填项，完成后清除验证密码。', '核对优惠券信息', {
      confirmButtonText: '确认核对',
      cancelButtonText: '返回',
    })
  } catch {
    return
  }
  form.value.password = ''
  reviewed.value = true
}
</script>
<template>
  <el-drawer :model-value="true" title="录入优惠券" size="min(520px, 100vw)" @close="emit('close')">
    <el-alert
      type="info"
      show-icon
      :closable="false"
      title="原录入页仅校验表单，未找到写入记录的实现。请用虚构数据演示，实际验券请在分店后台操作。"
    />
    <el-form
      label-position="top"
      autocomplete="off"
      style="margin-top: 20px"
      @submit.prevent="verify"
      @input="reviewed = false"
    >
      <el-form-item label="优惠券编号" required
        ><el-input aria-label="优惠券编号" v-model.trim="form.number"
      /></el-form-item>
      <el-form-item label="验证密码" required
        ><el-input
          aria-label="验证密码"
          v-model="form.password"
          type="password"
          autocomplete="new-password"
      /></el-form-item>
      <el-form-item label="会员卡号" required
        ><el-input aria-label="会员卡号" v-model.trim="form.card"
      /></el-form-item>
      <el-form-item label="商品价格" required
        ><el-radio-group v-model="form.price"
          ><el-radio-button value="1">正价</el-radio-button
          ><el-radio-button value="0">折扣价</el-radio-button></el-radio-group
        ></el-form-item
      >
      <el-form-item label="录入人" required
        ><el-input aria-label="录入人" v-model.trim="form.staff"
      /></el-form-item>
      <el-form-item label="备注"
        ><el-input aria-label="备注" v-model="form.remark" type="textarea"
      /></el-form-item>
      <el-alert v-if="error" :title="error" type="error" :closable="false" />
      <el-alert
        v-if="reviewed"
        title="已核对必填项。未验证券密码、未核销或入账。"
        :closable="false"
        type="info"
      />
    </el-form>
    <template #footer>
      <el-button @click="reset">重置</el-button>
      <el-button type="primary" @click="verify">核对录入信息</el-button>
    </template>
  </el-drawer>
</template>
