<script setup lang="ts">
import type { MerchantApi, Profile } from '@weact/api'
import GuideDirectory from '@weact/ui/GuideDirectory.vue'

const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
async function load() {
  // 导购按本店隔离。分店的 stores() 是同区域可调拨门店，不能拿它生成导购范围。
  const rows = (await api.guides()).filter((g) => g.storeId === profile.storeId)
  return { rows, stores: [{ id: profile.storeId, name: profile.storeName }] }
}
</script>
<template>
  <GuideDirectory
    v-if="profile.scope === 'subbranch'"
    :api="api"
    :profile="profile"
    :load="load"
    title="本店导购"
    :description="profile.storeName + ' · 管理本店在岗人员和顾客的专属导购关系'"
  />
</template>
