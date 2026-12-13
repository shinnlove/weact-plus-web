<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import type { MerchantApi, Profile, Services } from '@weact/api'
const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const open = ref(false),
  loading = ref(false),
  failure = ref(''),
  info = ref<Services>()
const known: Record<string, string> = {
  subAuthorityView: '/authority',
  subbranches: '/branches',
  productView: '/products',
  orderView: '/orders',
  postageModeView: '/postage',
}
function target(action: string | null) {
  const route = action && Object.hasOwn(known, action) ? known[action] : undefined
  if (route && props.profile.menus.flatMap((m) => m.children ?? [m]).some((m) => m.path === route))
    return route
  return ''
}
async function show() {
  open.value = true
  loading.value = true
  failure.value = ''
  info.value = undefined
  try {
    info.value = await props.api.authority.services()
  } catch (e) {
    failure.value = (e as Error).message
  } finally {
    loading.value = false
  }
}
</script>
<template>
  <el-button link type="primary" @click="show">查看已授权服务</el-button>
  <el-dialog v-model="open" title="已授权服务" width="min(600px,94vw)" append-to-body>
    <p role="alert" v-if="failure">{{ failure }}</p>
    <p v-if="loading">正在查询…</p>
    <div v-if="info" class="services">
      <p>
        顾客 {{ info.allcuscount }} 人 · 今日新增 {{ info.todaycuscount }} 人 · 今日用券
        {{ info.couponcount }} 张
      </p>
      <div v-for="root in info.servicenavlist" :key="root.servicenav_id">
        <h3>{{ root.servicenav_name }}</h3>
        <section v-for="group in root.children" :key="group.servicenav_id">
          <span v-if="group.servicenav_name !== root.servicenav_name">{{ group.servicenav_name }}</span>
          <template v-for="leaf in group.children" :key="leaf.servicenav_id">
            <RouterLink v-if="target(leaf.action)" :to="target(leaf.action)" @click="open = false">{{
              leaf.servicenav_name
            }}</RouterLink>
            <span v-else>{{ leaf.servicenav_name }}</span></template
          >
        </section>
      </div>
      <p v-if="!info.servicenavlist.length">暂无可见服务</p>
    </div></el-dialog
  >
</template>
<style scoped>
.services {
  display: grid;
  gap: 12px;
}
.services h3 {
  margin: 0 0 10px;
  font-size: 15px;
}
.services section {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.services a {
  border: 1px solid #c6dbef;
  padding: 6px 12px;
  border-radius: 6px;
  color: #2763b4;
}
</style>
