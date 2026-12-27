<script setup lang="ts">
import { ref } from 'vue'
import type { MerchantApi, Profile } from '@weact/api'
import GuideDirectory from '@weact/ui/GuideDirectory.vue'
import type { GuideRow } from '@weact/ui/guideDirectory'
import StorefrontCard from './StorefrontCard.vue'
const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const card = ref<GuideRow>()
</script>
<template>
  <GuideDirectory
    v-if="profile.scope === 'admin'"
    :api="api"
    :profile="profile"
    title="导购管理"
    :description="profile.brand + ' · 全部门店的导购档案、个人名片及成交订单'"
  >
    <template #card="{ row, busy }">
      <el-button
        v-if="!('active' in row) || row.active"
        link
        type="primary"
        :disabled="busy"
        @click="card = row"
        >导购名片</el-button
      >
    </template>
  </GuideDirectory>
  <StorefrontCard
    v-if="card"
    :eid="profile.brand"
    :sid="card.storeId"
    :gid="card.id"
    :name="card.storeName + ' · ' + card.name"
    @close="card = undefined"
  />
</template>
