<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { Product } from '@weact/api'
import { qrData } from '@weact/ui/qr'
import { productArchive } from './productArchive'
const { product } = defineProps<{ product: Product }>()
const emit = defineEmits<{ close: [] }>()
const domain = 'https://demo.weact.invalid'
const links = [
  {
    name: '总店链接',
    url: product.categoryId
      ? domain +
        '/Home/ProductView/productShow?' +
        new URLSearchParams({ e_id: 'demo', nav_id: product.categoryId, product_id: product.id })
      : '',
  },
  {
    name: '线下商品快照',
    url: domain + '/WeMall/QRCode/product?' + new URLSearchParams({ pid: product.id }),
  },
]
const qr = ref('')
const archive = ref('')
onUnmounted(() => {
  if (archive.value) URL.revokeObjectURL(archive.value)
})
const error = ref('')
onMounted(async () => {
  try {
    qr.value = await qrData(
      domain + '/Home/ProductView/productShow?' + new URLSearchParams({ e_id: 'demo', pid: product.id }),
    )
    archive.value = URL.createObjectURL(productArchive(product.id, qr.value))
  } catch {
    error.value = '二维码生成失败，请重新打开'
  }
})
async function copy(input: HTMLInputElement) {
  input.select()
  try {
    await navigator.clipboard.writeText(input.value)
    ElMessage.success('已复制')
  } catch {
    ElMessage.info('链接已选中，请按 Ctrl 或 ⌘ + C 复制')
  }
}
</script>
<template>
  <el-dialog
    :model-value="true"
    title="商品链接与二维码"
    width="min(545px,94vw)"
    append-to-body
    @close="emit('close')"
  >
    <div class="top">
      <img v-if="qr" :src="qr" alt="总店商品二维码" />
      <div>
        <strong>{{ product.name }}</strong>
        <p>{{ product.code }}</p>
        <a v-if="qr" :href="qr" :download="product.code + '-总店商品.png'">下载二维码 PNG</a>
        <a v-if="archive" :href="archive" :download="product.code + '-商品二维码.zip'">下载 ZIP</a>
        <p v-if="error" role="alert">{{ error }}</p>
      </div>
    </div>
    <div v-for="link in links" :key="link.name">
      <label :for="'link-' + link.name">{{ link.name }}</label>
      <div v-if="link.url" class="line">
        <input :id="'link-' + link.name" readonly :value="link.url" /><el-button
          type="primary"
          plain
          @click="
            copy(($event.currentTarget as HTMLButtonElement).previousElementSibling as HTMLInputElement)
          "
          >复制</el-button
        >
      </div>
      <p v-else>请先在商品编辑页选择分类。</p>
    </div>
    <p>二维码指向总店商品页。演示使用虚构域名，仅供核对链接和下载，不会访问真实商城。</p>
  </el-dialog>
</template>
<style scoped>
.top,
.line {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 8px 0 18px;
}
img {
  width: 130px;
  height: 130px;
}
input {
  flex: 1;
  min-width: 0;
  padding: 8px 10px;
  color: var(--el-text-color-regular);
  border: 1px solid var(--el-border-color);
  border-radius: 5px;
}
p {
  font-size: 13px;
  color: var(--el-text-color-secondary);
  line-height: 1.7;
}
a {
  margin-right: 12px;
  color: var(--el-color-primary);
}
</style>
