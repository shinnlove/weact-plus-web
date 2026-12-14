<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RefreshCw, Search, Inbox, MessagesSquare, CheckCheck } from '@lucide/vue'
import {
  supportCategories,
  supportStatuses,
  type MerchantApi,
  type Profile,
  type SupportThread,
  type SavedReply,
} from '@weact/api'
import { failureText, orderTime } from '@weact/ui/OrderList'
import SupportConversation from './SupportConversation.vue'
import Feedback from './official/Feedback.vue'
import SupportReplies from './SupportReplies.vue'

const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const demo = __WEACT_BACKEND__ !== 'api'
const canRead = profile.scope === 'admin' && profile.permissions.includes('support:read')
const threads = ref<SupportThread[]>([])
const snippets = ref<SavedReply[]>([])
const active = ref<SupportThread>()
const loading = ref(false)
const failure = ref('')
const tab = ref('threads')
const term = ref('')
const store = ref('')
const category = ref('')
const status = ref('')
const urgent = ref(false)
const page = ref(1)
const size = 8
const stores = computed(() => Array.from(new Map(threads.value.map((t) => [t.storeId, t.storeName]))))
const metrics = computed(() =>
  [
    { key: 'pending', label: '待回复', icon: Inbox },
    { key: 'replied', label: '已回复', icon: MessagesSquare },
    { key: 'resolved', label: '已解决', icon: CheckCheck },
  ].map((m) => ({ ...m, count: threads.value.filter((t) => t.status === m.key).length })),
)
const priority = (t: SupportThread) => (t.status === 'pending' ? (t.urgent ? 0 : 1) : 2)
const filtered = computed(() => {
  const q = term.value.trim().toLowerCase()
  return threads.value
    .filter(
      (t) =>
        (!store.value || store.value === t.storeId) &&
        (!category.value || category.value === t.category) &&
        (!status.value || status.value === t.status) &&
        (!urgent.value || t.urgent) &&
        (!q ||
          [t.id, t.customer, t.title, ...t.messages.map((m) => m.content)].some((v) =>
            v.toLowerCase().includes(q),
          )),
    )
    .sort(
      (a, b) =>
        priority(a) - priority(b) ||
        (a.status === 'pending'
          ? a.createdAt.localeCompare(b.createdAt)
          : b.updatedAt.localeCompare(a.updatedAt)),
    )
})
const shown = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
watch([term, category, store, status, urgent], () => (page.value = 1))
watch(
  filtered,
  (list) => (page.value = Math.min(page.value, Math.max(1, Math.ceil(list.length / size)))),
)
function selectStatus(key: string) {
  status.value = tab.value === 'threads' && status.value === key ? '' : key
  tab.value = 'threads'
}
function clear() {
  term.value = store.value = category.value = status.value = ''
  urgent.value = false
}
function changeThread(row: SupportThread) {
  threads.value = threads.value.map((t) => (t.id === row.id ? row : t))
  active.value = row
}
async function load() {
  if (!canRead || loading.value) return
  loading.value = true
  failure.value = ''
  try {
    const [list, replies] = await Promise.all([api.support(), api.savedReplies()])
    threads.value = list
    snippets.value = replies
  } catch (e) {
    failure.value = failureText(e)
  } finally {
    loading.value = false
  }
}
if (demo) onMounted(load)
</script>
<template>
  <el-result v-if="!canRead" icon="warning" title="暂无客服查看权限" />
  <section v-else>
    <header class="page-head">
      <div>
        <h1>在线客服</h1>
        <p>
          {{ profile.brand }} · 云总店统一处理线上与各分店的站内咨询{{
            profile.permissions.includes('support:reply') ? '' : ' · 会话只读'
          }}
        </p>
      </div>
      <el-button v-if="demo" :icon="RefreshCw" :loading="loading" @click="load">刷新</el-button>
    </header>
    <Feedback :api="api" :profile="profile" />
    <h3 v-if="demo" style="margin-bottom: 12px">演示扩展 · 分店咨询与快捷回复</h3>
    <el-alert v-if="failure" type="error" :title="failure" :closable="false" show-icon
      ><el-button @click="load">重新加载</el-button></el-alert
    >
    <template v-else-if="demo">
      <div class="stats">
        <button
          type="button"
          v-for="m in metrics"
          :key="m.key"
          class="panel"
          :aria-pressed="tab === 'threads' && status === m.key"
          @click="selectStatus(m.key)"
        >
          <span
            >{{ m.label }}<b>{{ m.count }}</b></span
          ><i><component :is="m.icon" :size="21" /></i>
        </button>
      </div>
      <section class="panel desk" v-loading="loading">
        <el-tabs v-model="tab">
          <el-tab-pane label="咨询会话" name="threads" />
          <el-tab-pane label="快捷回复" name="replies" />
        </el-tabs>
        <template v-if="tab === 'threads'">
          <div class="filters">
            <el-input
              v-model="term"
              aria-label="搜索咨询"
              clearable
              :prefix-icon="Search"
              placeholder="咨询编号、顾客、标题或对话内容"
            />
            <el-select v-model="store" clearable aria-label="咨询门店" placeholder="全部门店">
              <el-option v-for="[id, name] in stores" :key="id" :label="name" :value="id"
            /></el-select>
            <el-select v-model="category" clearable aria-label="咨询分类" placeholder="全部分类">
              <el-option v-for="c in supportCategories" :key="c" :label="c" :value="c"
            /></el-select>
            <el-select v-model="status" clearable aria-label="处理状态" placeholder="全部状态">
              <el-option v-for="(s, key) in supportStatuses" :key="key" :label="s" :value="key"
            /></el-select>
            <el-checkbox v-model="urgent">仅紧急</el-checkbox><el-button @click="clear">重置</el-button>
          </div>
          <el-table :data="shown" row-key="id" empty-text="暂无符合条件的咨询">
            <el-table-column label="咨询主题与最新消息" min-width="250"
              ><template #default="{ row }">
                <div class="thread">
                  <el-tag v-if="row.urgent" type="danger" size="small">紧急</el-tag
                  ><b>{{ row.title }}</b>
                </div>
                <small>{{ row.messages.at(-1).content }}</small>
              </template></el-table-column
            >
            <el-table-column label="顾客 / 来源" min-width="128"
              ><template #default="{ row }"
                >{{ row.customer }}<small>{{ row.storeName }}</small></template
              ></el-table-column
            >
            <el-table-column label="分类" prop="category" width="110" />
            <el-table-column label="消息" width="80"
              ><template #default="{ row }">{{ row.messages.length }} 条</template></el-table-column
            >
            <el-table-column label="处理状态" width="102"
              ><template #default="{ row }">
                <el-tag
                  :type="
                    row.status === 'pending'
                      ? 'warning'
                      : row.status === 'replied'
                        ? 'primary'
                        : 'success'
                  "
                  >{{ supportStatuses[row.status as SupportThread['status']] }}</el-tag
                ></template
              ></el-table-column
            >
            <el-table-column label="最近更新" width="164"
              ><template #default="{ row }">{{ orderTime(row.updatedAt) }}</template></el-table-column
            >
            <el-table-column label="操作" fixed="right" width="106"
              ><template #default="{ row }"
                ><el-button link type="primary" @click="active = row">查看会话</el-button></template
              ></el-table-column
            >
          </el-table>
          <footer>
            <span>共 {{ filtered.length }} 条咨询 · 紧急待回复优先</span
            ><el-pagination
              v-model:current-page="page"
              layout="prev,pager,next"
              :total="filtered.length"
              :page-size="size"
              :pager-count="5"
            />
          </footer>
        </template>
        <SupportReplies
          v-else
          :api="api"
          :editable="profile.permissions.includes('support:templates')"
          :replies="snippets"
          @change="snippets = $event"
        />
      </section>
    </template>
    <SupportConversation
      v-if="active"
      :row="active"
      :api="api"
      :writable="profile.permissions.includes('support:reply')"
      :replies="snippets"
      @change="changeThread"
      @close="active = undefined"
    />
  </section>
</template>
<style scoped>
.stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 16px;
}
.stats button,
footer,
.filters,
.thread {
  display: flex;
  align-items: center;
  gap: 10px;
}
.stats button,
footer {
  justify-content: space-between;
  color: #65768e;
}
.stats button {
  font: inherit;
  padding: 16px 20px;
  text-align: left;
  cursor: pointer;
}
.stats button[aria-pressed='true'],
.stats button:hover {
  border-color: var(--accent);
}
.stats b {
  display: block;
  color: #19263b;
  font-size: 25px;
  margin-top: 5px;
}
.stats i {
  background: var(--soft);
  color: var(--shade);
  display: grid;
  place-items: center;
  border-radius: 12px;
  width: 42px;
  height: 42px;
}
.stats button:first-child i {
  background: #fff3e2;
  color: #ad5f0a;
}
.stats button:last-child i {
  background: #e6f7f1;
  color: #067453;
}
.desk {
  padding: 0 20px;
}
.desk :deep(.el-tabs__header) {
  margin: 0;
}
.desk :deep(.el-tabs__item) {
  height: 52px;
}
.desk :deep(.el-table__cell) {
  padding: 14px 0;
}
.filters,
footer {
  flex-wrap: wrap;
  padding: 16px 0;
}
.filters .el-input {
  width: 270px;
}
.filters .el-select {
  width: 130px;
}
.thread b,
small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.thread b {
  font-weight: 600;
}
small {
  display: block;
  margin-top: 4px;
  color: #6d7d94;
  font-size: 13px;
}
@media (max-width: 760px) {
  .stats button {
    padding: 10px;
  }
  .stats i {
    display: none;
  }
  .stats {
    gap: 7px;
  }
  .filters .el-input {
    width: 100%;
  }
}
</style>
