<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRight, Building2, Store } from '@lucide/vue'
import type { Profile } from '@weact/api'
import { entry } from './liveOffice'
const props = defineProps<{ profile: Profile }>()
const admin = computed(() => props.profile.scope === 'admin')
const items = computed(() => props.profile.menus.filter((m) => m.path && m.path !== '/dashboard'))
</script>
<template>
  <section class="office">
    <header>
      <div>
        <small>{{ admin ? '品牌总部' : '分店工作台' }} · {{ profile.brand }}</small>
        <h1>{{ admin ? '云总店' : profile.storeName }}</h1>
      </div>
      <component :is="admin ? Building2 : Store" :size="38" />
    </header>
    <h2>可用功能</h2>
    <div class="entries">
      <a v-for="item in items" :key="item.key" :href="entry(profile.scope, item.path!)">
        {{ item.title }}<ArrowRight :size="17" />
      </a>
    </div>
    <p v-if="!items.length">当前账号没有可用功能，请联系企业管理员核对服务授权。</p>
  </section>
</template>
<style scoped>
.office {
  max-width: 1120px;
  margin: auto;
}
.office header,
.entries a {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.office header {
  background: #11493f;
  color: white;
  border-radius: 14px;
  padding: 26px 30px;
}
.office small {
  color: #c6e6db;
}
.office h1 {
  font-size: 28px;
  margin: 9px 0 0;
}
.office h2 {
  font-size: 17px;
  margin: 26px 0 14px;
}
.entries {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(235px, 100%), 1fr));
  gap: 14px;
}
.entries a {
  padding: 22px;
  border: 1px solid #dfe8e6;
  border-radius: 10px;
  color: #183c35;
  font-weight: 600;
  background: white;
  text-decoration: none;
}
.entries a:hover {
  color: #05725d;
  border-color: #479b89;
}
.entries svg {
  color: #45877b;
}
</style>
