<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  Download,
  RefreshCw,
  Search,
  Star,
  MessageSquareText,
  ShoppingBag,
  UsersRound,
  MessagesSquare,
} from '@lucide/vue'
import { ElMessage } from 'element-plus'
import type { MerchantApi, MerchantReview, Profile } from '@weact/api'
import { failureText, orderTime } from './OrderList'
import { downloadCsv } from './csv'

const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const admin = computed(() => profile.scope === 'admin')
const title = computed(() => (admin.value ? '评价管理' : '本店评价'))
const readable = computed(() => profile.permissions.includes('review:read'))
const writable = computed(() => readable.value && profile.permissions.includes('review:reply'))
const records = ref<MerchantReview[]>([])
const loading = ref(false)
const error = ref('')
const saving = ref(false)
const stale = ref(false)
const draft = ref('')
const replying = ref(false)
const detail = ref<MerchantReview>()
const formError = ref('')
const kind = ref('')
const store = ref('')
const stars = ref<number>()
const term = ref('')
const tab = ref<'all' | 'pending' | 'replied'>('all')
const period = ref<string[] | null>(null)
const page = ref(1)
const size = 8
const kindNames = { product: '商品', guide: '导购' }
const tabs = { all: '全部', pending: '待回复', replied: '已回复' }
const stores = computed(() => Array.from(new Map(records.value.map((r) => [r.storeId, r.storeName]))))
const author = (row: MerchantReview) => (row.anonymous ? '匿名顾客' : row.author)
const matches = computed(() => {
  const q = term.value.trim().toLowerCase()
  return records.value.filter((r) => {
    if (store.value && store.value !== r.storeId) return false
    if (kind.value && kind.value !== r.kind) return false
    if (stars.value && stars.value !== r.stars) return false
    if (period.value?.length) {
      const day = orderTime(r.createdAt).slice(0, 10)
      if (day < period.value[0] || day > period.value[1]) return false
    }
    return (
      !q ||
      [r.orderNumber, r.targetId, r.targetName, author(r), r.content, r.reply].some((s) =>
        s?.toLowerCase().includes(q),
      )
    )
  })
})
const counts = computed(() => {
  const all = matches.value.length
  const replied = matches.value.filter((r) => r.reply).length
  return { all, pending: all - replied, replied }
})
function average(kind: MerchantReview['kind']) {
  const subset = matches.value.filter((r) => r.kind === kind)
  return subset.length ? (subset.reduce((n, r) => n + r.stars, 0) / subset.length).toFixed(1) : '—'
}
const metrics = computed(() => [
  { title: '评价总数', value: counts.value.all, icon: MessageSquareText },
  { title: '商品均分', value: average('product'), icon: ShoppingBag },
  { title: '导购均分', value: average('guide'), icon: UsersRound },
  { title: '待回复', value: counts.value.pending, icon: MessagesSquare },
])
const filtered = computed(() =>
  matches.value.filter((r) => tab.value === 'all' || (tab.value === 'replied') === !!r.reply),
)
const shown = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
watch([term, tab, kind, store, stars, period], () => {
  page.value = 1
})
watch(filtered, (rows) => {
  page.value = Math.max(1, Math.min(page.value, Math.ceil(rows.length / size)))
})
function visible(r: MerchantReview) {
  return admin.value || (profile.scope === 'subbranch' && r.storeId === profile.storeId)
}
function clear() {
  term.value = kind.value = store.value = ''
  stars.value = undefined
  period.value = null
  tab.value = 'all'
  page.value = 1
}
async function load() {
  if (!readable.value || loading.value) return
  detail.value = undefined
  loading.value = true
  error.value = ''
  try {
    records.value = (await api.reviews()).filter(visible)
  } catch (e) {
    records.value = []
    error.value = failureText(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)
function open(row: MerchantReview, reply = false) {
  if (!visible(row) || loading.value || saving.value) return
  draft.value = formError.value = ''
  stale.value = false
  detail.value = row
  replying.value = reply && writable.value && !row.reply
}
async function send() {
  const row = detail.value
  if (
    !row ||
    !replying.value ||
    !visible(row) ||
    row.reply ||
    !writable.value ||
    saving.value ||
    stale.value
  )
    return
  const reply = draft.value.trim()
  if (!reply) {
    formError.value = '请填写回复内容'
    return
  }
  saving.value = true
  formError.value = ''
  try {
    const updated = await api.replyReview(row.id, { version: row.version, reply })
    if (!visible(updated) || updated.id !== row.id || updated.storeId !== row.storeId || !updated.reply)
      throw new Error('请刷新核对最新回复')
    records.value = records.value.map((r) => (r.id === row.id ? updated : r))
    detail.value = undefined
    ElMessage.success('回复已发布')
  } catch (e) {
    formError.value = failureText(e)
    stale.value = true
  } finally {
    saving.value = false
  }
}
function download() {
  if (!filtered.value.length) return
  downloadCsv(title.value + '.csv', [
    [
      '评价时间',
      '门店',
      '类型',
      '评价对象',
      '关联订单',
      '顾客',
      '星级',
      '评价内容',
      '商家回复',
      '回复时间',
    ],
    ...filtered.value.map((r) => [
      orderTime(r.createdAt),
      r.storeName,
      kindNames[r.kind],
      r.targetName,
      r.orderNumber,
      author(r),
      r.stars,
      r.content,
      r.reply || '',
      r.repliedAt ? orderTime(r.repliedAt) : '',
    ]),
  ])
}
</script>
<template>
  <el-result v-if="!readable" icon="warning" title="暂无评价查看权限" />
  <section v-else>
    <header class="page-head">
      <div>
        <h1>{{ title }}</h1>
        <p>
          {{ admin ? profile.brand : profile.storeName }} ·
          {{ admin ? '各店商品与导购服务评价' : '仅展示本店商品与导购服务评价'
          }}{{ writable ? '' : ' · 只读' }}
        </p>
      </div>
      <div>
        <el-button :icon="RefreshCw" :loading="loading" @click="load">刷新</el-button>
        <el-button
          :icon="Download"
          type="primary"
          :disabled="loading || !!error || !filtered.length"
          @click="download"
          >导出评价</el-button
        >
      </div>
    </header>
    <el-alert v-if="error" :title="error" type="error" show-icon :closable="false"
      ><el-button @click="load">重新加载</el-button></el-alert
    >
    <template v-else>
      <div class="metrics">
        <section v-for="metric in metrics" :key="metric.title" class="panel stat">
          <div>
            {{ metric.title }}<b>{{ metric.value }}</b>
          </div>
          <i><component :is="metric.icon" :size="21" /></i>
        </section>
      </div>
      <section class="panel reviews" v-loading="loading">
        <el-tabs v-model="tab">
          <el-tab-pane v-for="(label, key) in tabs" :key="key" :name="key">
            <template #label
              >{{ label }}<span class="count">{{ counts[key] }}</span></template
            >
          </el-tab-pane>
        </el-tabs>
        <div class="filters">
          <el-input
            v-model="term"
            :prefix-icon="Search"
            clearable
            placeholder="商品、导购、订单号或内容"
            aria-label="搜索评价"
          />
          <el-select v-model="kind" clearable placeholder="全部类型" aria-label="评价类型">
            <el-option v-for="(text, key) in kindNames" :key="key" :value="key" :label="text + '评价'" />
          </el-select>
          <el-select v-if="admin" v-model="store" clearable placeholder="全部门店" aria-label="评价门店">
            <el-option v-for="[id, name] of stores" :key="id" :label="name" :value="id" />
          </el-select>
          <el-select v-model="stars" clearable placeholder="全部星级" aria-label="评价星级">
            <el-option v-for="n in [5, 4, 3, 2, 1]" :key="n" :label="n + ' 星'" :value="n" />
          </el-select>
          <el-date-picker
            v-model="period"
            type="daterange"
            value-format="YYYY-MM-DD"
            start-placeholder="评价起始日"
            end-placeholder="结束日"
            range-separator="至"
          />
          <el-button @click="clear">重置</el-button>
        </div>
        <el-table
          :data="shown"
          row-key="id"
          :empty-text="records.length ? '没有符合条件的评价' : '暂无评价'"
        >
          <el-table-column label="评价对象" min-width="141">
            <template #default="{ row }">
              <b>{{ row.targetName }}</b>
              <small>{{ kindNames[(row as MerchantReview).kind] }} · {{ row.storeName }}</small>
            </template>
          </el-table-column>
          <el-table-column label="顾客 / 评价时间" min-width="148">
            <template #default="{ row }"
              >{{ author(row) }}<small>{{ orderTime(row.createdAt) }}</small></template
            >
          </el-table-column>
          <el-table-column label="星级 / 评价内容" min-width="223">
            <template #default="{ row }">
              <div class="rating" role="img" :aria-label="row.stars + ' 星'">
                <Star
                  v-for="i in 5"
                  :key="i"
                  :size="14"
                  :class="{ lit: i <= row.stars }"
                  fill="currentColor"
                />
              </div>
              <div class="content-text">{{ row.content }}</div>
            </template>
          </el-table-column>
          <el-table-column label="关联订单" prop="orderNumber" min-width="182" />
          <el-table-column label="回复状态" min-width="102">
            <template #default="{ row }"
              ><el-tag size="small" :type="row.reply ? 'success' : 'warning'">{{
                row.reply ? '已回复' : '待回复'
              }}</el-tag></template
            >
          </el-table-column>
          <el-table-column label="操作" fixed="right" :width="writable ? 118 : 78">
            <template #default="{ row }">
              <el-button link type="primary" @click="open(row)">详情</el-button>
              <el-button v-if="writable && !row.reply" type="primary" link @click="open(row, true)"
                >回复</el-button
              >
            </template>
          </el-table-column>
        </el-table>
        <footer>
          <span>共 {{ filtered.length }} 条评价</span>
          <el-pagination
            v-model:current-page="page"
            :page-size="size"
            :total="filtered.length"
            layout="prev, pager, next"
            :pager-count="5"
          />
        </footer>
      </section>
    </template>
    <el-dialog
      v-if="detail"
      :model-value="true"
      :title="replying ? '回复评价' : '评价详情'"
      width="545px"
      :close-on-click-modal="!replying"
      :close-on-press-escape="!saving"
      :show-close="!saving"
      @close="detail = undefined"
    >
      <div class="context">
        <b>{{ detail.targetName }} · {{ kindNames[detail.kind] }}评价</b>
        <span class="rating lit"><Star :size="15" fill="currentColor" />{{ detail.stars }} 星</span>
      </div>
      <small>{{ detail.storeName }}　{{ detail.orderNumber }}</small>
      <article>
        <b>{{ author(detail) }}</b>　{{ orderTime(detail.createdAt) }}
        <p>{{ detail.content }}</p>
      </article>
      <article v-if="detail.reply" class="merchant">
        <b>商家回复</b>　{{ detail.repliedAt ? orderTime(detail.repliedAt) : '' }}
        <p>{{ detail.reply }}</p>
      </article>
      <template v-else-if="replying">
        <label for="public-reply">公开回复</label>
        <el-input
          id="public-reply"
          v-model="draft"
          maxlength="300"
          type="textarea"
          :rows="4"
          :disabled="saving || stale"
          show-word-limit
          placeholder="请回应顾客的具体反馈"
        />
        <small>回复会在商城公开展示，仅可发布一次。请勿填写手机、订单号等个人信息。</small>
      </template>
      <el-alert v-if="formError" type="error" :title="formError" show-icon :closable="false" />
      <template #footer>
        <el-button :disabled="saving" @click="detail = undefined">{{
          replying ? '取消' : '关闭'
        }}</el-button>
        <el-button v-if="stale" type="primary" @click="load">刷新评价</el-button>
        <el-button v-else-if="replying" type="primary" :loading="saving" @click="send"
          >发布回复</el-button
        >
        <el-button v-else-if="writable && !detail.reply" type="primary" @click="replying = true"
          >回复</el-button
        >
      </template>
    </el-dialog>
  </section>
</template>
<style scoped>
.metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
  margin-bottom: 18px;
}
.stat,
.filters,
footer,
.context,
.rating {
  display: flex;
  align-items: center;
  gap: 10px;
}
.stat,
footer,
.context {
  justify-content: space-between;
}
.stat {
  padding: 16px 20px;
  color: #65768e;
}
.stat b {
  display: block;
  font-weight: 600;
  font-size: 25px;
  margin-top: 5px;
  color: #19263b;
}
.stat i {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 12px;
  background: var(--soft);
  color: var(--shade);
}
.reviews {
  padding: 0 20px;
}
.reviews :deep(.el-tabs__header) {
  margin: 0;
}
.reviews :deep(.el-tabs__item) {
  height: 51px;
}
.reviews :deep(.el-tabs__nav-wrap::after) {
  height: 1px;
}
.reviews :deep(.el-table__cell) {
  padding: 14px 0;
}
.count {
  font-size: 12px;
  margin-left: 7px;
}
.filters,
footer {
  flex-wrap: wrap;
  padding: 17px 0;
}
.filters > .el-input {
  width: 244px;
}
.filters > .el-select {
  width: 127px;
}
.filters :deep(.el-date-editor) {
  width: 240px;
  max-width: 100%;
  flex: none;
}
.rating {
  gap: 3px;
  margin-bottom: 5px;
  color: #d6dfec;
}
.lit {
  color: #de901b;
}
.content-text {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
footer,
small {
  font-size: 13px;
  color: #65768e;
}
small {
  display: block;
  font-size: 12px;
  line-height: 1.5;
  margin-top: 4px;
}
.context {
  font-size: 16px;
  overflow-wrap: anywhere;
}
.context .rating {
  white-space: nowrap;
  font-size: 14px;
}
article {
  padding: 16px;
  background: #f5f7fa;
  color: #546782;
  border-radius: 10px;
  margin: 16px 0;
}
article.merchant {
  background: var(--soft);
  color: var(--shade);
}
article p {
  margin-top: 8px;
  color: #19263b;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.65;
}
label {
  display: block;
  margin-bottom: 9px;
}
.el-alert {
  margin-top: 12px;
}
@media (max-width: 700px) {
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
  .reviews {
    padding: 0 10px;
  }
  .filters > .el-input {
    width: 100%;
  }
}
</style>
