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
    description="服装门店管理库存和区域调拨，餐饮门店维护本店菜单、接单、上餐与结账。"
  />
</template>
