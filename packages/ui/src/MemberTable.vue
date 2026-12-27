<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  RefreshCw,
  Search,
  SlidersHorizontal,
  UsersRound,
  Store,
  Smartphone,
  BadgeCheck,
} from '@lucide/vue'
import { ElMessage } from 'element-plus'
import type { MerchantApi, Profile } from '@weact/api'
import { orderTime, failureText } from './OrderList'

import {
  memberDirectory,
  memberSearchFields,
  type MemberRow as Row,
  type MemberSearch,
} from './memberDirectory'
import { pageSize } from './directoryOffice'
const {
  api,
  profile,
  busy = false,
} = defineProps<{ api: MerchantApi; profile: Profile; busy?: boolean }>()
const admin = computed(() => profile.scope === 'admin')
const directory = memberDirectory(api, profile)
const { accounts } = directory
const allowed = computed(() => directory.read)
const total = ref(0)
const choices = ref<[string, string][]>([])
const ranks = ref<[number, string][]>([])
const field = ref('customer_name')
let applied: MemberSearch | undefined
const loading = ref(false)
const error = ref('')
const members = ref<Row[]>([])
const detail = ref<Row>()
const term = ref('')
const store = ref('')
const source = ref('')
const status = ref('')
const level = ref<number>()
const gender = ref('')
const joined = ref<string[] | null>(null)
const birthday = ref<string[] | null>(null)
const advanced = ref(false)
const page = ref(1)

type SortKey = 'name' | 'cardNumber' | 'points' | 'createdAt'
const sort = ref<{ prop: SortKey; order: 'ascending' | 'descending' | null }>()
function sortRows(change: { prop: SortKey; order: 'ascending' | 'descending' | null }) {
  sort.value = change
  page.value = 1
}
const stores = computed(() =>
  accounts ? choices.value : Array.from(new Map(members.value.map((m) => [m.storeId, m.storeName]))),
)
const levels = computed(() =>
  accounts
    ? ranks.value
    : Array.from(new Map(members.value.map((m) => [m.level, m.levelName]))).sort(([a], [b]) => a - b),
)
const metrics = computed(() => {
  const rows = members.value
  if (accounts)
    return [
      { title: '符合条件的会员', count: total.value, icon: UsersRound },
      { title: '本页可登录', count: rows.filter((m) => m.enabled).length, icon: BadgeCheck },
      {
        title: '本页登记实体卡',
        count: rows.filter((m) => m.cardNumber && m.cardNumber !== '-1').length,
        icon: Smartphone,
      },
      { title: '本页归属门店', count: new Set(rows.map((m) => m.storeId)).size, icon: Store },
    ]
  const online = rows.filter((m) => m.source === 'online').length
  return [
    { title: '登记会员', count: rows.length, icon: UsersRound },
    { title: '商城入会', count: online, icon: Smartphone },
    { title: '线下登记', count: rows.length - online, icon: Store },
    { title: '已启用', count: rows.filter((m) => m.enabled).length, icon: BadgeCheck },
  ]
})
function sourceText(row: Row) {
  if (!accounts) return row.source === 'online' ? '商城入会' : '线下登记'
  return row.source === 'online' ? '微信会员' : row.source === 'offline' ? '实体卡会员' : '—'
}
const statusText = (row: Row) =>
  accounts ? (row.enabled ? '正常' : '已暂停') : row.enabled ? '已启用' : '已停用'
const inRange = (date: string, range: string[] | null) =>
  !range?.length || (date >= range[0] && date <= range[1])
const filtered = computed(() => {
  if (accounts) return members.value
  const query = term.value.trim().toLowerCase()
  return members.value.filter((m) => {
    if (store.value && store.value !== m.storeId) return false
    if (level.value && level.value !== m.level) return false
    if (source.value && source.value !== m.source) return false
    if (status.value && (status.value === 'active') !== m.enabled) return false
    if (joined.value?.length && !inRange(orderTime(m.createdAt).slice(0, 10), joined.value)) return false
    const search = [m.id, m.name, m.phone, m.cardNumber]
    if (admin.value && 'nickname' in m) {
      if (gender.value && gender.value !== m.gender) return false
      if (!inRange(m.birthday, birthday.value)) return false
      search.push(m.nickname, m.email, m.address)
    }
    return !query || search.some((s) => s.toLowerCase().includes(query))
  })
})
const sorted = computed(() => {
  if (!sort.value?.order) return filtered.value
  const { prop, order } = sort.value
  const direction = order === 'ascending' ? 1 : -1
  return filtered.value
    .slice()
    .sort(
      (a, b) =>
        direction *
        (prop === 'points'
          ? (a.points ?? 0) - (b.points ?? 0)
          : a[prop].localeCompare(b[prop], 'zh-CN')),
    )
})
const shown = computed(() =>
  accounts ? members.value : sorted.value.slice((page.value - 1) * pageSize, page.value * pageSize),
)
watch([term, store, source, level, status, joined, birthday, gender], () => {
  if (!accounts) page.value = 1
})
watch(filtered, (rows) => {
  if (!accounts) page.value = Math.min(page.value, Math.max(1, Math.ceil(rows.length / pageSize)))
})
function clear() {
  term.value = store.value = source.value = gender.value = status.value = ''
  joined.value = birthday.value = null
  level.value = undefined
  field.value = 'customer_name'
  page.value = 1
}
function resetSearch() {
  clear()
  if (accounts) void reload(true)
}
function criteria(): MemberSearch {
  return {
    field: field.value,
    term: term.value,
    store: store.value,
    source: source.value,
    level: level.value,
    gender: gender.value,
    joined: joined.value,
    birthday: birthday.value,
  }
}
async function reload(reset = false, next = reset ? 1 : page.value, search = false) {
  if (!allowed.value || loading.value) return
  if (reset) clear()
  error.value = ''
  loading.value = true
  detail.value = undefined
  try {
    const q = search || !applied || reset ? criteria() : applied
    let data = await directory.list(next, q)
    if (accounts && next > 1 && !data.rows.length) {
      next = Math.max(1, Math.ceil(data.total / pageSize))
      data = await directory.list(next, q)
    }
    applied = q
    members.value = data.rows
    page.value = next
    total.value = data.total
    if (accounts && (!choices.value.length || search || reset || next === 1)) {
      const [shops, program] = await Promise.allSettled([directory.stores(), directory.program()])
      if (shops.status === 'fulfilled')
        choices.value = [
          ['cloud', '直属总店'],
          ...shops.value.map<[string, string]>((b) => [b.id, b.name]),
        ]
      if (program.status === 'fulfilled')
        ranks.value = program.value.tiers.map<[number, string]>((t) => [t.level, t.name])
      if (shops.status === 'rejected' || program.status === 'rejected')
        ElMessage.warning('部分筛选选项未读取，请刷新后重试')
    }
  } catch (e) {
    members.value = []
    error.value = failureText(e)
  } finally {
    loading.value = false
  }
}
async function open(row: Row) {
  if (loading.value || busy) return
  if (!admin.value) {
    if (row.storeId === profile.storeId) detail.value = row
    return
  }
  loading.value = true
  try {
    const found = await directory.get(row.id)
    if (found.id !== row.id) throw new Error('会员信息已变更，请刷新后重试')
    detail.value = found
    members.value = members.value.map((m) => (m.id === row.id ? found : m))
  } catch (e) {
    ElMessage.error(failureText(e))
  } finally {
    loading.value = false
  }
}
onMounted(() => reload())
defineExpose({ reload })
</script>

<template>
  <el-result v-if="!allowed" icon="warning" title="暂无会员查看权限" />
  <section v-else>
    <header class="page-head">
      <div>
        <h1>{{ admin ? '全部会员' : '本店会员' }}</h1>
        <p>
          {{
            admin
              ? profile.brand + ' · 统一管理商城与门店会员'
              : profile.storeName + ' · 仅展示归属本店的会员，个人信息已脱敏'
          }}
        </p>
      </div>
      <div class="controls">
        <el-button :icon="RefreshCw" :loading="loading" :disabled="busy" @click="reload()"
          >刷新</el-button
        >
        <slot name="tools" :rows="sorted" :disabled="busy || loading || !!error" />
      </div>
    </header>
    <el-alert v-if="error" type="error" :title="error" show-icon :closable="false">
      <el-button @click="reload()">重新加载</el-button>
    </el-alert>
    <template v-else>
      <div class="metrics">
        <div v-for="m in metrics" :key="m.title" class="panel stat">
          <div>
            <span>{{ m.title }}</span><b>{{ m.count }}</b>
          </div>
          <i><component :is="m.icon" :size="21" /></i>
        </div>
      </div>
      <section class="panel members" v-loading="loading || busy">
        <div class="filters">
          <el-select v-if="accounts" v-model="field" aria-label="搜索字段">
            <el-option
              v-for="(label, key) in memberSearchFields"
              :key="key"
              :label="label"
              :value="key"
            />
          </el-select>
          <el-input
            v-model="term"
            clearable
            :prefix-icon="Search"
            aria-label="搜索会员"
            @keyup.enter="accounts && reload(false, 1, true)"
            :placeholder="
              accounts
                ? '请输入' + memberSearchFields[field]
                : admin
                  ? '姓名、昵称、手机、卡号或编号'
                  : '姓名、号码尾号或会员编号'
            "
          />
          <el-select
            v-if="admin"
            v-model="store"
            clearable
            aria-label="筛选归属门店"
            placeholder="全部门店"
          >
            <el-option v-for="[id, name] of stores" :key="id" :label="name" :value="id" />
          </el-select>
          <el-select v-model="level" clearable aria-label="筛选会员等级" placeholder="全部等级">
            <el-option v-for="[id, name] of levels" :key="id" :label="name" :value="id" />
          </el-select>
          <el-select v-model="source" clearable aria-label="筛选会员来源" placeholder="全部来源">
            <el-option :label="accounts ? '微信会员' : '商城入会'" value="online" />
            <el-option :label="accounts ? '实体卡会员' : '线下登记'" value="offline" />
          </el-select>
          <el-button :icon="SlidersHorizontal" :aria-expanded="advanced" @click="advanced = !advanced">
            {{ advanced ? '收起筛选' : '更多筛选'
            }}{{
              !advanced && (status || joined?.length || birthday?.length || gender) ? ' · 已选' : ''
            }}
          </el-button>
          <el-button v-if="accounts" type="primary" :disabled="loading" @click="reload(false, 1, true)"
            >查询</el-button
          >
          <el-button @click="resetSearch">重置</el-button>
        </div>
        <div class="filters more" v-if="advanced">
          <el-select
            v-if="!accounts"
            v-model="status"
            clearable
            aria-label="筛选会员状态"
            placeholder="全部状态"
          >
            <el-option label="已启用" value="active" /><el-option label="已停用" value="disabled" />
          </el-select>
          <el-select
            v-if="admin"
            v-model="gender"
            clearable
            aria-label="筛选性别"
            placeholder="全部性别"
          >
            <el-option
              v-for="g in accounts ? ['女', '男'] : ['女', '男', '保密']"
              :key="g"
              :label="g"
              :value="g"
            />
          </el-select>
          <el-date-picker
            v-model="joined"
            value-format="YYYY-MM-DD"
            type="daterange"
            start-placeholder="入会起始日"
            end-placeholder="结束日"
            range-separator="至"
          />
          <el-date-picker
            v-if="admin"
            v-model="birthday"
            value-format="YYYY-MM-DD"
            type="daterange"
            start-placeholder="出生起始日"
            end-placeholder="结束日"
            range-separator="至"
          />
        </div>
        <el-table :data="shown" @sort-change="sortRows" row-key="id" empty-text="没有符合条件的会员">
          <el-table-column
            label="会员 / 手机号"
            :sortable="accounts ? false : 'custom'"
            prop="name"
            min-width="156"
          >
            <template #default="{ row }">
              <div class="member-identity">
                <b>{{ Array.from(row.name)[0] }}</b>
                <div>
                  <el-button type="primary" link @click="open(row)">{{ row.name }}</el-button><small>{{
                    row.phone
                  }}</small
                  ><small v-if="accounts">{{ row.account === '-1' ? '渠道账号' : row.account }}</small>
                </div>
              </div>
            </template>
          </el-table-column>
          <el-table-column
            label="卡号 / 入会来源"
            :sortable="accounts ? false : 'custom'"
            prop="cardNumber"
            min-width="148"
          >
            <template #default="{ row }"
              >{{ row.cardNumber }}<small>{{ sourceText(row) }}</small></template
            >
          </el-table-column>
          <el-table-column v-if="admin" label="归属门店" prop="storeName" min-width="114" />
          <el-table-column
            :label="accounts ? '等级' : '等级 / 积分'"
            prop="points"
            :sortable="accounts ? false : 'custom'"
            min-width="116"
          >
            <template #default="{ row }"
              ><strong class="level" :data-level="row.level">{{ row.levelName }}</strong
              ><small v-if="row.points != null">{{ row.points }} 分</small></template
            >
          </el-table-column>
          <el-table-column
            label="入会时间"
            prop="createdAt"
            :sortable="accounts ? false : 'custom'"
            min-width="146"
          >
            <template #default="{ row }">{{ row.createdAt ? orderTime(row.createdAt) : '—' }}</template>
          </el-table-column>
          <el-table-column :label="accounts ? '会员登录' : '状态'" width="96">
            <template #default="{ row }"
              ><el-tag size="small" :type="row.enabled ? 'success' : 'info'">{{
                statusText(row)
              }}</el-tag></template
            >
          </el-table-column>
          <el-table-column
            label="操作"
            fixed="right"
            :width="accounts ? 296 : $slots.actions ? 200 : 76"
          >
            <template #default="{ row }">
              <el-button link type="primary" @click="open(row)">详情</el-button>
              <slot v-if="admin" name="actions" :row="row" />
            </template>
          </el-table-column>
        </el-table>
        <footer>
          <span>共 {{ accounts ? total : filtered.length }} 位会员</span>
          <el-pagination
            :current-page="page"
            :disabled="loading || busy"
            @current-change="(n: number) => (accounts ? reload(false, n) : (page = n))"
            :total="accounts ? total : filtered.length"
            :page-size="pageSize"
            :pager-count="5"
            layout="prev, pager, next"
          />
        </footer>
      </section>
    </template>
    <el-drawer
      v-if="detail"
      title="会员详情"
      :model-value="true"
      size="min(490px, 96vw)"
      @close="detail = undefined"
    >
      <div class="summary">
        <div>
          <h2>{{ detail.name }}</h2>
          <small>{{ detail.cardNumber }} · {{ detail.levelName }}</small>
        </div>
        <b v-if="detail.points != null">{{ detail.points }} 分</b>
      </div>
      <dl>
        <dt>会员编号</dt>
        <dd>{{ detail.id }}</dd>
        <dt>入会来源</dt>
        <dd>{{ sourceText(detail) }}</dd>
        <dt>入会时间</dt>
        <dd>{{ detail.createdAt ? orderTime(detail.createdAt) : '—' }}</dd>
        <dt>归属门店</dt>
        <dd>{{ detail.storeName }}</dd>
        <dt>会员状态</dt>
        <dd>{{ statusText(detail) }}</dd>
        <dt>手机号码</dt>
        <dd>{{ detail.phone }}</dd>
        <template v-if="admin && 'nickname' in detail">
          <template v-if="accounts"
            ><dt>登录账号</dt>
            <dd>{{ detail.account === '-1' ? '渠道账号' : detail.account }}</dd></template
          >
          <template v-else
            ><dt>定级方式</dt>
            <dd>{{ detail.manualLevel ? '手动指定' : '按积分自动定级' }}</dd></template
          >
          <dt>昵称</dt>
          <dd>{{ detail.nickname || '未填写' }}</dd>
          <dt>性别</dt>
          <dd>{{ detail.gender }}</dd>
          <dt>生日</dt>
          <dd>{{ detail.birthday || '未填写' }}</dd>
          <dt>邮箱</dt>
          <dd>{{ detail.email || '未填写' }}</dd>
          <dt>联系地址</dt>
          <dd>{{ detail.address || '未填写' }}</dd>
        </template>
      </dl>
      <template #footer><el-button @click="detail = undefined">关闭</el-button></template>
    </el-drawer>
  </section>
</template>
<style scoped>
.controls,
.filters,
.summary,
footer,
.stat,
.member-identity {
  display: flex;
  align-items: center;
  gap: 10px;
}
.controls,
.filters,
footer {
  flex-wrap: wrap;
}
.filters .el-button,
.controls .el-button {
  margin: 0;
}
.metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
  margin-bottom: 18px;
}
.stat,
.summary,
footer {
  justify-content: space-between;
}
.stat {
  padding: 16px 20px;
  color: #65768e;
}
.stat b {
  display: block;
  font-size: 25px;
  margin-top: 5px;
  color: #19263b;
  font-weight: 600;
}
.stat i,
.member-identity > b {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 12px;
  background: var(--soft);
  color: var(--shade);
}
.members {
  padding: 0 20px;
}
.filters,
footer {
  padding: 17px 0;
}
.filters.more {
  padding-top: 0;
}
.filters > .el-input {
  width: 258px;
}
.filters > .el-select {
  width: 137px;
}
.filters :deep(.el-date-editor) {
  flex: none;
  width: 250px;
  max-width: 100%;
}
.members :deep(.el-table__cell) {
  padding: 12px 0;
}
.members :deep(.el-table .cell) {
  padding-inline: 8px;
}
.member-identity > b {
  border-radius: 50%;
  flex: none;
  width: 34px;
  height: 34px;
}
.member-identity div {
  min-width: 0;
  overflow: hidden;
}
.member-identity .el-button {
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
  text-align: left;
}
.level {
  font-weight: 500;
  color: var(--shade);
}
.level[data-level='2'] {
  color: #167865;
}
.level[data-level='3'] {
  color: #956120;
}
footer,
small {
  font-size: 13px;
  color: #65768e;
}
small {
  display: block;
  line-height: 1.4;
  margin-top: 4px;
  font-size: 12px;
}
.summary {
  padding: 19px;
  background: var(--soft);
  color: var(--shade);
  border-radius: 12px;
  overflow-wrap: anywhere;
}
.summary h2 {
  font-size: 18px;
}
.summary b {
  font-size: 20px;
  white-space: nowrap;
}
dl {
  display: grid;
  grid-template-columns: 75px 1fr;
  gap: 16px;
  padding: 12px;
}
dt {
  color: #65768e;
}
dd {
  margin: 0;
  overflow-wrap: anywhere;
}
@media (max-width: 760px) {
  .metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  .stat {
    padding: 12px;
  }
  .stat i {
    width: 34px;
    height: 34px;
  }
  .members {
    padding: 0 10px;
  }
  .filters > .el-input {
    width: 100%;
  }
}
</style>
