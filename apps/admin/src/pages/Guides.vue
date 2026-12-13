<script setup lang="ts">
import type { MerchantApi, Profile } from '@weact/api'
import GuideDirectory from '@weact/ui/GuideDirectory.vue'

const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
async function load() {
  // 新店可能还没有导购，创建入口须按全部可管理门店取值。
  const [rows, stores] = await Promise.all([api.guides(), api.stores()])
  return { rows, stores }
}
</script>
<template>
  <GuideDirectory
    v-if="profile.scope === 'admin'"
    :api="api"
    :profile="profile"
    :load="load"
    title="导购管理"
    :description="profile.brand + ' · 全部门店的导购资料、顾客关系与销售业绩'"
  />
</template>
