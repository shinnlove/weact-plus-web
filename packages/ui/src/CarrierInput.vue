<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ChevronDown } from '@lucide/vue'
import type { CarrierSettings, MerchantApi } from '@weact/api'

const { api, preview, disabled } = defineProps<{
  api: MerchantApi
  preview?: CarrierSettings
  disabled?: boolean
}>()
const text = defineModel<string>({ required: true })
const loaded = ref<string[]>([])
const names = computed(() => preview?.names ?? loaded.value)
const failed = ref(false)

// 打开发货窗口时读取最新选项。请求返回后仍保留原单快照和已手动输入的名称。
onMounted(async () => {
  if (preview) return
  try {
    loaded.value = (await api.carriers()).names
  } catch {
    failed.value = true
  }
})
</script>
<template>
  <el-input v-model="text" placeholder="请输入快递公司" maxlength="30" :disabled="disabled" clearable>
    <template v-if="names.length" #append>
      <el-dropdown
        trigger="click"
        placement="bottom-end"
        :disabled="disabled"
        :max-height="245"
        @command="(name: string) => (text = name)"
      >
        <button class="choose" type="button" :disabled="disabled">
          常用快递<ChevronDown :size="14" />
        </button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item v-for="name in names" :key="name" :command="name">{{
              name
            }}</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </template>
  </el-input>
  <small v-if="failed" role="status">常用列表加载失败，可直接输入公司名称</small>
</template>
<style scoped>
.choose {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 0;
  padding: 5px 0;
  font: inherit;
  color: var(--el-color-primary);
  background: transparent;
  cursor: pointer;
}
.choose:disabled {
  cursor: default;
  opacity: 0.5;
}
small {
  color: #946219;
  line-height: 1.6;
  margin-top: 4px;
}
</style>
