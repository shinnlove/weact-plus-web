<script setup lang="ts">
import type { ConsoleSession } from '@weact/ui/session'
import Login from '@weact/ui/Login.vue'
import Frame from '@weact/ui/Frame.vue'
defineProps<{ session: ConsoleSession }>()
</script>
<template>
  <Frame v-if="session.store.profile" :session="session" title="分店后台" section="门店运营" />
  <Login
    v-else
    :session="session"
    role="门店运营"
    title="分店后台"
    description="管理本店商品，跟进同区域门店的调拨进度。"
  />
</template>
