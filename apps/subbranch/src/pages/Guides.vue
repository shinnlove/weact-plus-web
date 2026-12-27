<script setup lang="ts">
import type { MerchantApi, Profile } from '@weact/api'
import GuideDirectory from '@weact/ui/GuideDirectory.vue'

const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
</script>
<template>
  <GuideDirectory
    v-if="profile.scope === 'subbranch'"
    :api="api"
    :profile="profile"
    title="本店导购"
    :description="profile.storeName + ' · 管理本店在岗人员和顾客的专属导购关系'"
  />
</template>
