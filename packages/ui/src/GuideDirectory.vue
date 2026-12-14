<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  Download,
  RefreshCw,
  Search,
  ShoppingBag,
  UserRoundCheck,
  UserRoundPlus,
  UsersRound,
  Wallet,
} from '@lucide/vue'
import type { Guide, MerchantApi, Profile, Store } from '@weact/api'
import { downloadCsv } from './csv'
import { failureText, orderCurrency as money, orderTime } from './OrderList'
import GuideEditor from './GuideEditor.vue'
import GuideDetail from './GuideDetail.vue'

type Shop = Pick<Store, 'id' | 'name'>
const { api, profile, load, title, description } = defineProps<{
  api: MerchantApi
  profile: Profile
  load: () => Promise<{ rows: Guide[]; stores: Shop[] }>
  title: string
  description: string
}>()
const branch = computed(() => profile.scope === 'subbranch')
const canRead = computed(() => profile.permissions.includes('guide:read'))
const canWrite = computed(() => canRead.value && profile.permissions.includes('guide:write'))
const rows = ref<Guide[]>([])
const stores = ref<Shop[]>([])
const loading = ref(false)
const error = ref('')
const savingId = ref('')
const busy = computed(() => loading.value || !!savingId.value)
const editor = ref<{ guide?: Guide }>()
const detailId = ref('')
const detail = computed(() => rows.value.find((g) => g.id === detailId.value))
const page = ref(1)
const size = 10
const keyword = ref('')
const storeId = ref('')
const status = ref('')
const level = ref('')
const phone = (row: Guide) => row.phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2')
const available = (row: Guide) => !branch.value || row.storeId === profile.storeId
const filtered = computed(() => {
  const query = keyword.value.trim().toLowerCase()
  return rows.value.filter((g) => {
    if (storeId.value && g.storeId !== storeId.value) return false
    if (status.value && g.active !== (status.value === 'active')) return false
    if (level.value && g.level !== level.value) return false
    return [g.number, g.name, g.nickname, g.phone, phone(g), g.role].some((s) =>
      s.toLowerCase().includes(query),
    )
  })
})
const shown = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
const amount = (key: 'sales' | 'commission') =>
  money(filtered.value.reduce((sum, g) => sum + Math.round(g[key] * 100), 0) / 100)
const related = computed(() => filtered.value.reduce((sum, g) => sum + g.customers.length, 0))
const metrics = computed(() => [
  {
    label: '已启用导购',
    value: filtered.value.filter((g) => g.active).length + ' / ' + filtered.value.length,
    icon: UserRoundCheck,
  },
  {
    label: '关联顾客（去重）',
    value: new Set(filtered.value.flatMap((g) => g.customers.map((c) => c.customerId))).size,
    icon: UsersRound,
  },
  { label: '成交金额', value: amount('sales'), icon: ShoppingBag },
  { label: '预估提成', value: amount('commission'), icon: Wallet },
])
watch([keyword, storeId, status, level], () => (page.value = 1))
watch(
  filtered,
  (list) => (page.value = Math.max(1, Math.min(page.value, Math.ceil(list.length / size)))),
)
function clear() {
  keyword.value = storeId.value = status.value = level.value = ''
  page.value = 1
}
async function refresh() {
  if (!canRead.value || loading.value) return
  loading.value = true
  error.value = ''
  try {
    const data = await load()
    rows.value = data.rows.filter(available)
    stores.value = data.stores
    if (detailId.value && !detail.value) {
      detailId.value = ''
      ElMessage.warning('未找到当前导购，请重新选择')
    }
  } catch (e) {
    detailId.value = ''
    rows.value = []
    error.value = failureText(e)
  } finally {
    loading.value = false
  }
}
onMounted(refresh)
function show(row: Guide) {
  if (!busy.value && available(row)) detailId.value = row.id
}
function edit(guide?: Guide) {
  if (canWrite.value && !busy.value && (!guide || available(guide))) editor.value = { guide }
}
function saved(guide: Guide) {
  const added = !editor.value?.guide
  editor.value = undefined
  if (!available(guide)) return void refresh()
  if (added) {
    clear()
    if (!branch.value) storeId.value = guide.storeId
  }
  rows.value = added ? [guide, ...rows.value] : rows.value.map((g) => (g.id === guide.id ? guide : g))
  ElMessage.success(added ? '导购已添加' : '导购资料已更新')
}
async function toggle(row: Guide) {
  if (!canWrite.value || busy.value || !available(row)) return
  const action = row.active ? '停用' : '启用'
  const hint = row.active
    ? '停用后顾客将解除与该导购的关联，历史订单和业绩保留。'
    : '启用后本店顾客可重新选择该导购，之前解除的关联不会自动恢复。'
  savingId.value = row.id
  try {
    try {
      await ElMessageBox.confirm(
        row.storeName + ' · ' + row.name + '（' + row.number + '）。' + hint,
        action + '导购',
        {
          confirmButtonText: '确认' + action,
          cancelButtonText: '取消',
          type: row.active ? 'warning' : 'info',
        },
      )
    } catch {
      return
    }
    const saved = await api.setGuideActive(row.id, { version: row.version, active: !row.active })
    if (!available(saved) || saved.id !== row.id) throw new Error('门店导购信息已变更，请重新核对')
    rows.value = rows.value.map((g) => (g.id === saved.id ? saved : g))
    ElMessage.success('已' + action + '导购')
  } catch (e) {
    ElMessage.error(failureText(e))
    await refresh()
  } finally {
    savingId.value = ''
  }
}
function exportGuides() {
  if (!filtered.value.length || busy.value) return
  downloadCsv(title + '.csv', [
    [
      '门店',
      '工号',
      '姓名',
      '昵称',
      '等级',
      '类型',
      '手机（脱敏）',
      '加入时间',
      '状态',
      '关联顾客数',
      '完成订单数',
      '成交金额（元）',
      '预估提成（元）',
    ],
    ...filtered.value.map((g) => [
      g.storeName,
      g.number,
      g.name,
      g.nickname,
      g.level,
      g.role,
      phone(g),
      orderTime(g.createdAt),
      g.active ? '启用' : '停用',
      g.customers.length,
      g.completedCount,
      g.sales,
      g.commission,
    ]),
  ])
}
function exportCustomers(list: Guide[]) {
  if (busy.value) return
  const links = list
    .filter(available)
    .flatMap((g) =>
      g.customers.map((c) => [
        g.storeName,
        g.number,
        g.name,
        g.level,
        c.customerId,
        c.name,
        orderTime(c.selectedAt),
      ]),
    )
  if (links.length)
    downloadCsv(title + '-关联顾客.csv', [
      ['门店', '导购工号', '导购姓名', '导购等级', '顾客编号', '顾客姓名', '选择导购时间'],
      ...links,
    ])
}
</script>
<template>
  <el-result v-if="!canRead" icon="warning" title="暂无导购查看权限" />
  <section v-else class="directory">
    <header class="page-head">
      <div>
        <h1>{{ title }}</h1>
        <p>{{ description }}</p>
      </div>
      <div class="actions">
        <el-button :icon="RefreshCw" :loading="loading" :disabled="busy" @click="refresh"
          >刷新</el-button
        >
        <el-button :icon="Download" :disabled="busy || !filtered.length" @click="exportGuides"
          >导出导购</el-button
        >
        <el-button :icon="Download" :disabled="busy || !related" @click="exportCustomers(filtered)"
          >导出关联顾客</el-button
        >
        <el-button
          v-if="canWrite"
          type="primary"
          :icon="UserRoundPlus"
          :disabled="busy || !!error || !stores.length"
          @click="edit()"
          >新增导购</el-button
        >
      </div>
    </header>
    <el-alert v-if="error" type="error" show-icon :title="error" :closable="false" />
    <div v-else v-loading="loading" class="panel">
      <div class="filters">
        <el-input
          v-model="keyword"
          :prefix-icon="Search"
          clearable
          aria-label="搜索导购"
          placeholder="姓名、昵称、工号、手机或类型"
        />
        <el-select
          v-if="!branch"
          v-model="storeId"
          aria-label="所属门店"
          clearable
          placeholder="全部门店"
        >
          <el-option v-for="s in stores" :key="s.id" :value="s.id" :label="s.name" />
        </el-select>
        <el-select v-model="level" aria-label="导购等级" clearable placeholder="全部等级">
          <el-option v-for="item in ['普通', '中级', '高级']" :key="item" :value="item" :label="item" />
        </el-select>
        <el-select v-model="status" aria-label="导购状态" clearable placeholder="全部状态">
          <el-option label="已启用" value="active" />
          <el-option label="已停用" value="inactive" />
        </el-select>
        <el-button @click="clear">重置</el-button>
      </div>
      <div class="metrics">
        <div v-for="item in metrics" :key="item.label" class="metric">
          <span><component :is="item.icon" :size="19" /></span>
          <div>
            {{ item.label }}<strong>{{ item.value }}</strong>
          </div>
        </div>
      </div>
      <el-table :data="shown" row-key="id" empty-text="暂无符合条件的导购">
        <el-table-column label="导购 / 工号" min-width="147">
          <template #default="{ row }">
            <button class="person" type="button" @click="show(row)">
              <img
                v-if="row.avatar"
                class="avatar"
                style="object-fit: cover"
                :src="row.avatar"
                alt=""
              /><span v-else class="avatar" :class="{ muted: !row.active }" aria-hidden="true">{{
                Array.from(row.name)[0]
              }}</span>
              <span
                ><b>{{ row.name }}</b
                ><small>{{ row.number }}</small></span
              >
            </button>
          </template>
        </el-table-column>
        <el-table-column v-if="!branch" label="所属门店" prop="storeName" min-width="110" />
        <el-table-column label="类型 / 等级" min-width="107">
          <template #default="{ row }"
            >{{ row.role }}<small>{{ row.level }}</small></template
          >
        </el-table-column>
        <el-table-column label="联系手机" min-width="120">
          <template #default="{ row }">{{ phone(row) }}</template>
        </el-table-column>
        <el-table-column label="顾客" min-width="68" align="center">
          <template #default="{ row }">{{ row.customers.length }} 人</template>
        </el-table-column>
        <el-table-column label="成交金额" min-width="112" align="right">
          <template #default="{ row }"
            >{{ money(row.sales) }}<small>{{ row.completedCount }} 笔</small></template
          >
        </el-table-column>
        <el-table-column label="预估提成" min-width="102" align="right">
          <template #default="{ row }">{{ money(row.commission) }}</template>
        </el-table-column>
        <el-table-column label="状态" min-width="85" align="center">
          <template #default="{ row }"
            ><el-tag :type="row.active ? 'success' : 'info'">{{
              row.active ? '已启用' : '已停用'
            }}</el-tag></template
          >
        </el-table-column>
        <el-table-column label="操作" fixed="right" :width="canWrite ? 156 : 70">
          <template #default="{ row }">
            <el-button link type="primary" :disabled="busy" @click="show(row)">详情</el-button>
            <template v-if="canWrite">
              <el-button link type="primary" :disabled="busy" @click="edit(row)">编辑</el-button>
              <el-button
                link
                :type="row.active ? 'danger' : 'primary'"
                :loading="savingId === row.id"
                :disabled="busy"
                @click="toggle(row)"
                >{{ row.active ? '停用' : '启用' }}</el-button
              >
            </template>
          </template>
        </el-table-column>
      </el-table>
      <div class="footer">
        <span>共 {{ filtered.length }} 位导购 · 业绩仅统计已完成订单，导出范围与筛选结果一致。</span>
        <el-pagination
          v-if="filtered.length > size"
          v-model:current-page="page"
          :total="filtered.length"
          :page-size="size"
          layout="prev, pager, next"
          :pager-count="5"
        />
      </div>
    </div>
    <GuideEditor
      v-if="editor && canWrite"
      :api="api"
      :guide="editor.guide"
      :stores="stores"
      :branch="branch"
      :store-id="branch ? profile.storeId : storeId"
      @close="editor = undefined"
      @saved="saved"
    />
    <GuideDetail
      v-if="detail"
      :guide="detail"
      :phone="phone(detail)"
      :loading="loading"
      @close="detailId = ''"
      @refresh="refresh"
      @export="exportCustomers([detail])"
    />
  </section>
</template>
<style scoped>
.directory {
  container-type: inline-size;
}
.panel {
  padding: 20px 22px;
}
.actions,
.filters,
.footer,
.person,
.metric {
  display: flex;
  align-items: center;
  gap: 12px;
}
.actions,
.filters,
.footer {
  flex-wrap: wrap;
}
.actions .el-button {
  margin: 0;
}
.filters .el-input {
  flex: 1 1 246px;
  max-width: 360px;
}
.filters .el-select {
  width: 138px;
}
.metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin: 18px 0;
  padding: 17px 14px;
  background: #f7f9fc;
  border-radius: 9px;
}
.metric,
.footer {
  font-size: 13px;
  color: #64748b;
}
.metric > span,
.avatar {
  display: grid;
  place-items: center;
  flex: none;
  width: 38px;
  height: 38px;
  border-radius: 10px;
  color: var(--accent);
  background: var(--soft);
}
.metric:nth-child(3) > span {
  color: #087960;
  background: #dff5ef;
}
.metric:nth-child(4) > span {
  color: #96601e;
  background: #fff0d9;
}
.metric strong {
  display: block;
  font-size: 20px;
  color: #19263b;
  margin-top: 4px;
  overflow-wrap: anywhere;
}
.person {
  border: 0;
  background: transparent;
  padding: 4px 0;
  text-align: left;
  color: inherit;
  font: inherit;
  overflow-wrap: anywhere;
  word-break: normal;
}
.person:hover b {
  color: var(--accent);
}
.avatar {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  font-weight: 650;
}
.avatar.muted {
  background: #f2f4f7;
  color: #64748b;
}
small {
  display: block;
  color: #64748b;
  font-size: 12px;
}
.footer {
  justify-content: space-between;
  margin-top: 16px;
  line-height: 1.6;
}
@container (max-width:860px) {
  .metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .filters .el-input {
    flex-basis: 100%;
    max-width: none;
  }
  .filters .el-select {
    flex: 1 1 110px;
  }
}
@container (max-width:540px) {
  .panel {
    padding: 15px 12px;
  }
  .metrics {
    padding: 12px 8px;
    gap: 14px 8px;
  }
  .metric {
    gap: 6px;
    font-size: 12px;
  }
  .metric strong {
    font-size: 17px;
  }
  .metric > span {
    display: none;
  }
  .actions {
    gap: 8px;
  }
  .actions .el-button {
    padding: 0 10px;
    font-size: 13px;
  }
}
</style>
