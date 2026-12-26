<script setup lang="ts">
import { useRoute } from 'vue-router'
import type { Profile } from '@weact/api'
import LiveRefunds from './LiveRefunds.vue'
defineProps<{ profile: Profile }>()
const route = useRoute()
</script>
<template>
  <LiveRefunds
    :role="profile.scope === 'admin' ? 'MERCHANT' : 'BRANCH'"
    :order-id="String(route.query.oid || '')"
    :branch-id="profile.storeId"
    :tenant-id="profile.brand"
  />
</template>
