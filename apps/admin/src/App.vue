<script setup lang="ts">
import type { ConsoleSession } from '@weact/ui/session'
import Login from '@weact/ui/Login.vue'
import Registration from './Registration.vue'
import Frame from '@weact/ui/Frame.vue'
defineProps<{ session: ConsoleSession }>()
</script>
<template>
  <Frame v-if="session.store.profile" :session="session" title="云总店后台" section="品牌运营" />
  <Login
    v-else
    :session="session"
    role="品牌运营"
    title="云总店后台"
    description="管理品牌商品，向各地门店分拨云总库库存。"
    ><Registration :accounts="session.accounts"
  /></Login>
</template>
