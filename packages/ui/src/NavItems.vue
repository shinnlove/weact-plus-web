<script setup lang="ts">
import type { Menu } from '@weact/api'
import {
  Coffee,
  KeyRound,
  Store,
  Gift,
  Headset,
  MessageSquareText,
  LayoutDashboard,
  Package,
  ClipboardList,
  ShoppingBag,
  TicketPercent,
  UsersRound,
  UserRoundCheck,
  Layers,
  Store as Storefront,
  Radio,
  Megaphone,
  ReceiptText,
  Settings,
} from '@lucide/vue'
defineProps<{ items: Menu[]; child?: boolean }>()
const icons: Record<string, typeof Package> = {
  storefront: Storefront,
  wechat: Radio,
  marketing: Megaphone,
  finance: ReceiptText,
  settings: Settings,
  catering: Coffee,
  authority: KeyRound,
  branches: Store,
  dashboard: LayoutDashboard,
  products: Package,
  movements: ClipboardList,
  orders: ShoppingBag,
  coupons: TicketPercent,
  redemptions: Gift,
  support: Headset,
  reviews: MessageSquareText,
  members: UsersRound,
  guides: UserRoundCheck,
}
</script>
<template>
  <template v-for="m of items" :key="m.key">
    <el-sub-menu v-if="m.children?.length" :index="m.key">
      <template #title
        ><component :is="icons[m.icon || ''] || Layers" :size="19" />{{ m.title }}</template
      >
      <NavItems :items="m.children" child />
    </el-sub-menu>
    <el-menu-item v-else-if="m.path" :index="m.path">
      <component v-if="!child" :is="icons[m.icon || ''] || Layers" :size="19" />
      <i v-else class="nav-bullet" />{{ m.title }}
    </el-menu-item>
  </template>
</template>
