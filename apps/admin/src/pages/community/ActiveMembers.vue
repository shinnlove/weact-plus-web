<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { orderTime } from '@weact/ui/OrderList'
import type { MemberRow } from '@weact/ui/memberDirectory'

type Active = { id: string; name: string; at: string }
const { members, load } = defineProps<{
  members: MemberRow[]
  load?: (page: number) => Promise<Active[]>
}>()
const page = ref(1)
const people = ref<Active[]>([])
const busy = ref(false)
const error = ref('')
async function read(next: number) {
  if (!load || busy.value) return
  busy.value = true
  error.value = ''
  try {
    people.value = await load(next)
    page.value = next
  } catch (e) {
    error.value = e instanceof Error ? e.message : '读取失败'
  } finally {
    busy.value = false
  }
}
onMounted(() => read(1))
const emit = defineEmits<{ close: [] }>()
const term = ref('')
const action = ref('')
const openedAt = Date.now()
// 固定演示账号关联虚构登录记录，不从下单、积分或最近编辑时间推测会员是否活跃。
const events =
  __WEACT_BACKEND__ === 'api'
    ? []
    : [
        { id: 'demo-customer', minutes: 0, type: '登录', device: '微信 H5', ip: '192.0.2.10' },
        { id: 'M1002', minutes: 8, type: '注销', device: '移动浏览器', ip: '192.0.2.11' },
        { id: 'M1002', minutes: 18, type: '登录', device: '移动浏览器', ip: '192.0.2.11' },
        { id: 'M1003', minutes: 34, type: '登录', device: '微信 H5', ip: '192.0.2.12' },
      ]
const today = orderTime(new Date(openedAt).toISOString()).slice(0, 10)
const rows = computed(() =>
  load
    ? people.value
        .filter((r) => [r.name, r.id].some((s) => s.includes(term.value.trim())))
        .map((r) => ({ ...r, time: r.at ? orderTime(r.at) : '—' }))
    : events.flatMap((e) => {
        const time = orderTime(new Date(openedAt - e.minutes * 60000).toISOString())
        const m = members.find((m) => m.id === e.id)
        if (!m || !time.startsWith(today) || (action.value && action.value !== e.type)) return []
        if (
          ![m.name, m.id, m.cardNumber, e.device, e.ip].some((v) =>
            v.toLowerCase().includes(term.value.trim().toLowerCase()),
          )
        )
          return []
        return [{ ...e, name: m.name, card: m.cardNumber, time }]
      }),
)
</script>
<template>
  <el-drawer title="今日活跃会员" :model-value="true" size="min(900px,100vw)" @close="emit('close')">
    <el-alert v-if="error" type="error" :title="error" />
    <p v-if="load">{{ today }}（北京） · 每位会员仅显示最近一次活跃时间。</p>
    <p v-else>
      {{ today }}（北京） · 当前会员筛选范围内 {{ new Set(rows.map((r) => r.id)).size }} 人，{{
        rows.length
      }}
      条登录或注销记录。
    </p>
    <div class="search">
      <el-input
        clearable
        v-model="term"
        aria-label="搜索活跃会员"
        :placeholder="load ? '本页会员编号或昵称' : '会员编号、姓名、卡号、设备或 IP'"
      />
      <el-select v-if="!load" clearable v-model="action" placeholder="全部操作" aria-label="活跃操作"
        ><el-option value="登录" /><el-option value="注销"
      /></el-select>
    </div>
    <el-table v-loading="busy" :data="rows" empty-text="没有符合条件的活跃记录">
      <el-table-column label="会员编号" prop="id" sortable min-width="145" />
      <el-table-column :label="load ? '会员昵称' : '会员姓名'" prop="name" sortable min-width="110" />
      <el-table-column v-if="!load" label="会员卡号" prop="card" min-width="124" />
      <el-table-column label="活跃时间" prop="time" sortable min-width="160" />
      <el-table-column v-if="!load" label="操作" prop="type" width="74" />
      <el-table-column v-if="!load" label="设备" prop="device" min-width="110" />
      <el-table-column v-if="!load" label="IP" prop="ip" min-width="110" />
    </el-table>
    <template v-if="load">
      <el-button :disabled="busy || page === 1" @click="read(page - 1)">上一页</el-button>
      <el-button :disabled="busy || people.length < 20" @click="read(page + 1)">下一页</el-button>
    </template>
    <p v-else>此处展示虚构的登录事件，未采集访问者的设备与网络信息。</p>
  </el-drawer>
</template>
<style scoped>
.search {
  display: grid;
  grid-template-columns: 1fr minmax(96px, 160px);
  gap: 12px;
  margin: 14px 0;
}
p {
  font-size: 13px;
  color: #66768c;
}
</style>
