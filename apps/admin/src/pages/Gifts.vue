<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Gift, Plus, RefreshCw, Search } from '@lucide/vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { GiftBoard, GiftCampaign, GiftRecord, MerchantApi, Profile, VerifiedGift } from '@weact/api'
import { failureText, orderTime } from '@weact/ui/OrderList'
import { previewCover } from './cover'
const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const route = useRoute()
const allowed =
  profile.scope === 'admin' && ['member:read', 'gift:read'].every((p) => profile.permissions.includes(p))
const writable = allowed && profile.permissions.includes('gift:manage')
const board = ref<GiftBoard>({ activities: [], claims: [] })
const loading = ref(false),
  saving = ref(false),
  creating = ref(false),
  reading = ref(false)
const error = ref(''),
  formError = ref(''),
  tab = ref('activities'),
  search = ref(''),
  activity = ref(''),
  filter = ref(''),
  page = ref(1)
const pending = computed(() => board.value.claims.filter((c) => !c.issuedAt).length)
const available = computed(() => board.value.activities.filter((g) => g.active && g.total > g.claimed))
const count = computed(() => available.value.reduce((n, g) => n + g.total - g.claimed, 0))
const size = 10
const keyword = computed(() => search.value.trim().toLowerCase())
type GiftSortKey = 'points' | 'total' | 'claimed'
const sort = ref<{ prop: GiftSortKey; order: string | null }>()
function sortChanged(event: { prop: GiftSortKey; order: string | null }) {
  sort.value = event
  page.value = 1
}
const activities = computed(() => {
  const rows = board.value.activities.filter(
    (g) =>
      (!filter.value || status(g) === filter.value) &&
      [g.name, g.id, g.description].some((v) => v.toLowerCase().includes(keyword.value)),
  )
  const by = sort.value
  if (by?.order) rows.sort((a, b) => (a[by.prop] - b[by.prop]) * (by.order === 'ascending' ? 1 : -1))
  return rows
})
const records = computed(() =>
  board.value.claims.filter(
    (c) =>
      (!activity.value || activity.value === c.giftId) &&
      (!filter.value || (c.issuedAt ? '已发放' : '待发放') === filter.value) &&
      [c.memberName, c.cardNumber, c.id, c.name, c.maskedPhone].some((v) =>
        v.toLowerCase().includes(keyword.value),
      ),
  ),
)
const total = computed(() =>
  tab.value === 'activities' ? activities.value.length : records.value.length,
)
watch([search, activity, filter, tab], () => {
  page.value = 1
})
watch(tab, () => {
  sort.value = undefined
})
function status(g: GiftCampaign) {
  return !g.active ? '已停止' : g.claimed >= g.total ? '已领完' : '进行中'
}
function reset() {
  search.value = activity.value = filter.value = ''
  page.value = 1
}
function view(id: string) {
  reset()
  sort.value = undefined
  tab.value = 'claims'
  activity.value = id
}
let revision = 0
async function load() {
  if (!allowed) return
  const rev = ++revision
  error.value = ''
  loading.value = true
  try {
    const data = await api.gifts()
    if (rev === revision) board.value = data
  } catch (e) {
    if (rev === revision) error.value = failureText(e)
  } finally {
    if (rev === revision) loading.value = false
  }
}
watch(
  () => route.query.id,
  (id) => {
    if (typeof id === 'string' && id) {
      view('')
      search.value = id
    }
    void load()
  },
  { immediate: true },
)
function blank() {
  return { name: '', description: '', image: '', points: '', total: '', requestId: crypto.randomUUID() }
}
const form = ref(blank())
function openCreate() {
  form.value = blank()
  formError.value = ''
  creating.value = true
}
async function upload(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  reading.value = true
  formError.value = ''
  try {
    form.value.image = await previewCover(file)
  } catch (e) {
    formError.value = failureText(e)
  } finally {
    input.value = ''
    reading.value = false
  }
}
async function create() {
  if (saving.value || reading.value) return
  const d = form.value
  if (!d.name.trim()) return (formError.value = '请填写礼品名称')
  if (![d.points, d.total].every((v) => /^[1-9]\d{0,5}$/.test(v)))
    return (formError.value = '所需积分和兑换数量须为 1 至 999999 的整数')
  saving.value = true
  try {
    await api.createGift({ ...d, points: Number(d.points), total: Number(d.total) })
    creating.value = false
    tab.value = 'activities'
    reset()
    ElMessage.success('礼品活动已发布')
    await load()
  } catch (e) {
    formError.value = failureText(e)
  } finally {
    saving.value = false
  }
}
async function stop(gift: GiftCampaign) {
  try {
    await ElMessageBox.confirm(
      '停止后将不再接受兑换，已兑换的凭证仍可核验发放。此操作不可撤销。',
      '停止「' + gift.name + '」',
      { confirmButtonText: '确认停止', cancelButtonText: '返回' },
    )
  } catch {
    return
  }
  saving.value = true
  try {
    await api.stopGift(gift.id, gift.version)
    ElMessage.success('活动已停止')
  } catch (e) {
    ElMessage.error(failureText(e))
  } finally {
    saving.value = false
    await load()
  }
}
const inspecting = ref(false),
  current = ref<GiftRecord>(),
  verified = ref<VerifiedGift>(),
  code = ref('')
function closeInspection() {
  verified.value = undefined
  code.value = ''
}
function inspect(row: GiftRecord) {
  current.value = row
  verified.value = undefined
  code.value = formError.value = ''
  inspecting.value = true
}
async function submit() {
  const r = current.value
  if (!r || saving.value) return
  const data = { version: r.version, code: code.value.trim().toUpperCase() }
  if (!/^[A-F0-9]{10}$/.test(data.code)) return (formError.value = '请输入顾客出示的 10 位礼品兑换码')
  saving.value = true
  formError.value = ''
  try {
    if (!verified.value) verified.value = await api.checkGift(r.id, data)
    else {
      await api.issueGift(r.id, { ...data, confirmed: true })
      inspecting.value = false
      ElMessage.success('已登记发放')
      await load()
    }
  } catch (e) {
    verified.value = undefined
    formError.value = failureText(e)
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <el-result v-if="!allowed" icon="warning" title="暂无礼品活动权限" />
  <section v-else>
    <header class="page-head">
      <div>
        <h1>礼品活动</h1>
        <p>品牌积分兑换礼品，每份占用一个活动名额，不占用商品库存。{{ writable ? '' : '（只读）' }}</p>
      </div>
      <div>
        <el-button :icon="RefreshCw" :loading="loading" @click="load">刷新</el-button>
        <el-button v-if="writable" type="primary" :disabled="saving" :icon="Plus" @click="openCreate"
          >新建活动</el-button
        >
      </div>
    </header>
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <template v-else>
      <div class="metrics">
        <div class="panel">
          可兑换活动<b>{{ available.length }}</b>
        </div>
        <div class="panel">
          剩余可兑份数<b>{{ count }}</b>
        </div>
        <div class="panel">
          累计兑换<b>{{ board.claims.length }}</b>
        </div>
        <div class="panel">
          待发放<b>{{ pending }}</b>
        </div>
      </div>
      <section class="panel data" v-loading="loading">
        <el-tabs v-model="tab" @tab-click="reset">
          <el-tab-pane name="activities" :label="'活动列表 ' + board.activities.length" />
          <el-tab-pane name="claims" :label="'兑换记录 ' + board.claims.length" />
        </el-tabs>
        <div class="tools">
          <el-input
            v-model="search"
            clearable
            :prefix-icon="Search"
            aria-label="搜索礼品"
            :placeholder="tab === 'activities' ? '礼品名称、编号或描述' : '凭证号、姓名、卡号或礼品'"
          />
          <el-select
            v-if="tab === 'claims'"
            v-model="activity"
            clearable
            placeholder="全部活动"
            aria-label="筛选活动"
          >
            <el-option v-for="g in board.activities" :key="g.id" :label="g.name" :value="g.id" />
          </el-select>
          <el-select v-model="filter" clearable placeholder="全部状态" aria-label="筛选状态">
            <el-option
              v-for="k in tab === 'activities' ? ['进行中', '已领完', '已停止'] : ['待发放', '已发放']"
              :key="k"
              :value="k"
              :label="k"
            />
          </el-select>
          <el-button @click="reset">重置</el-button>
        </div>
        <el-table
          v-if="tab === 'activities'"
          row-key="id"
          @sort-change="sortChanged"
          :data="activities.slice((page - 1) * size, page * size)"
          empty-text="暂无符合条件的活动"
        >
          <el-table-column label="礼品 / 描述" min-width="295"
            ><template #default="{ row }">
              <div class="item">
                <img v-if="row.image" :src="row.image" :alt="row.name" /><span v-else
                  ><Gift :size="23"
                /></span>
                <div>
                  <b>{{ row.name }}</b><small>{{ row.description || row.id }}</small>
                </div>
              </div>
            </template></el-table-column
          >
          <el-table-column label="所需积分" prop="points" sortable="custom" min-width="104" />
          <el-table-column label="总份数" prop="total" sortable="custom" min-width="95" />
          <el-table-column label="已兑换" prop="claimed" sortable="custom" min-width="95" />
          <el-table-column label="剩余" min-width="75"
            ><template #default="{ row }">{{ row.total - row.claimed }}</template></el-table-column
          >
          <el-table-column label="状态" min-width="96"
            ><template #default="{ row }">
              <el-tag :type="status(row) === '进行中' ? 'success' : 'info'">{{ status(row) }}</el-tag>
            </template></el-table-column
          >
          <el-table-column label="操作" fixed="right" width="192"
            ><template #default="{ row }">
              <el-button type="primary" link @click="view(row.id)">兑换记录</el-button>
              <el-button
                v-if="writable && row.active"
                type="danger"
                link
                :disabled="saving"
                @click="stop(row)"
                >停止活动</el-button
              >
            </template></el-table-column
          >
        </el-table>
        <el-table
          v-else
          :data="records.slice((page - 1) * size, page * size)"
          row-key="id"
          empty-text="暂无符合条件的兑换记录"
        >
          <el-table-column label="凭证号 / 兑换时间" min-width="190"
            ><template #default="{ row }"
              >{{ row.id }}<small>{{ orderTime(row.claimedAt) }}</small></template
            ></el-table-column
          >
          <el-table-column label="会员 / 会员卡" min-width="145"
            ><template #default="{ row }"
              >{{ row.memberName }}<small>{{ row.cardNumber }}</small></template
            ></el-table-column
          >
          <el-table-column label="联系电话" prop="maskedPhone" min-width="125" />
          <el-table-column label="礼品 / 扣除积分" min-width="155"
            ><template #default="{ row }"
              ><b>{{ row.name }}</b
              ><small>{{ row.points }} 分</small></template
            ></el-table-column
          >
          <el-table-column label="发放状态" min-width="95"
            ><template #default="{ row }"
              ><el-tag :type="row.issuedAt ? 'success' : 'warning'">{{
                row.issuedAt ? '已发放' : '待发放'
              }}</el-tag></template
            ></el-table-column
          >
          <el-table-column label="发放人 / 时间" min-width="148"
            ><template #default="{ row }"
              >{{ row.operator || '—'
              }}<small v-if="row.issuedAt">{{ orderTime(row.issuedAt) }}</small></template
            ></el-table-column
          >
          <el-table-column v-if="writable" label="操作" fixed="right" width="115"
            ><template #default="{ row }"
              ><el-button v-if="!row.issuedAt" type="primary" link @click="inspect(row)"
                >核验发放</el-button
              ></template
            ></el-table-column
          >
        </el-table>
        <footer>
          <span>共 {{ total }} 条</span
          ><el-pagination
            v-model:current-page="page"
            :total="total"
            :page-size="size"
            layout="prev, pager, next"
          />
        </footer>
      </section>
    </template>
    <el-dialog
      v-model="creating"
      title="新建礼品活动"
      width="min(510px,94vw)"
      destroy-on-close
      :close-on-click-modal="false"
      :show-close="!saving && !reading"
      :close-on-press-escape="!saving && !reading"
    >
      <el-form label-position="top" :disabled="saving || reading">
        <el-form-item label="礼品名称"
          ><el-input v-model="form.name" maxlength="60" placeholder="例如：素川帆布手提袋"
        /></el-form-item>
        <div class="pair">
          <el-form-item label="所需积分"
            ><el-input v-model="form.points" inputmode="numeric" placeholder="每份所需积分"
          /></el-form-item>
          <el-form-item label="兑换数量"
            ><el-input v-model="form.total" inputmode="numeric" placeholder="可兑换总份数"
          /></el-form-item>
        </div>
        <el-form-item label="礼品描述"
          ><el-input
            v-model="form.description"
            type="textarea"
            :rows="3"
            maxlength="300"
            show-word-limit
            placeholder="选填，可说明领取方式及地点"
        /></el-form-item>
        <el-form-item label="礼品图片（选填）">
          <input
            type="file"
            aria-label="礼品图片"
            accept="image/png,image/jpeg,image/webp"
            :disabled="saving || reading"
            @change="upload"
          />
          <div v-if="form.image" class="image">
            <img :src="form.image" alt="礼品预览" /><el-button link @click="form.image = ''"
              >移除图片</el-button
            >
          </div>
        </el-form-item>
      </el-form>
      <el-alert v-if="formError" :title="formError" type="error" :closable="false" />
      <template #footer
        ><el-button :disabled="saving || reading" @click="creating = false">取消</el-button>
        <el-button type="primary" :loading="saving || reading" @click="create"
          >发布活动</el-button
        ></template
      >
    </el-dialog>
    <el-dialog
      v-model="inspecting"
      title="核验发放"
      width="min(470px,94vw)"
      :close-on-click-modal="false"
      :show-close="!saving"
      :close-on-press-escape="!saving"
      @closed="closeInspection"
    >
      <template v-if="current">
        <h3>{{ current.name }} · {{ current.points }} 分</h3>
        <p>{{ current.memberName }} · {{ current.id }}</p>
        <el-input
          v-model="code"
          aria-label="礼品兑换码"
          placeholder="顾客出示的 10 位礼品兑换码"
          :disabled="!!verified || saving"
          autocomplete="off"
        />
        <el-alert v-if="formError" :title="formError" type="error" :closable="false" />
        <div v-if="verified" class="confirm">
          <b>核验通过 · {{ verified.phone }}</b>
          <p>{{ verified.address || '未留地址，请与顾客核实领取方式' }}</p>
          <p>交付礼品后再确认发放。登记后兑换码立即失效。</p>
        </div>
      </template>
      <template #footer
        ><el-button :disabled="saving" @click="inspecting = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="submit">{{
          verified ? '确认发放' : '核验兑换码'
        }}</el-button></template
      >
    </el-dialog>
  </section>
</template>
<style scoped>
.metrics {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 14px;
  margin-bottom: 18px;
}
.metrics .panel {
  padding: 18px 21px;
  color: #65758a;
  font-size: 14px;
}
.metrics b {
  display: block;
  margin-top: 6px;
  font-size: 25px;
  color: #20304a;
}
.metrics .panel:last-child b {
  color: var(--accent);
}
.data {
  padding: 4px 20px 16px;
}
.tools,
footer,
.item,
.image {
  display: flex;
  align-items: center;
  gap: 12px;
}
.tools {
  flex-wrap: wrap;
  margin-bottom: 16px;
}
.tools .el-input {
  width: 268px;
}
.tools .el-select {
  width: 172px;
}
footer {
  margin-top: 16px;
  justify-content: space-between;
  color: #68788e;
  font-size: 13px;
}
small {
  display: block;
  margin: 4px 0;
  color: #6a788e;
  font-size: 12px;
  line-height: 1.55;
}
.item {
  padding: 5px 0;
  overflow-wrap: anywhere;
}
img,
.item span {
  width: 50px;
  height: 55px;
  object-fit: cover;
  border-radius: 7px;
  flex: none;
}
.item span {
  display: grid;
  place-items: center;
  background: #f5ecdf;
  color: #946640;
}
.pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}
.image {
  margin-top: 9px;
}
.confirm {
  margin-top: 18px;
  padding: 16px;
  background: #f4f8fc;
  border-radius: 8px;
  overflow-wrap: anywhere;
}
p {
  margin: 10px 0;
  line-height: 1.6;
}
input {
  max-width: 100%;
}
@media (max-width: 780px) {
  .metrics {
    grid-template-columns: 1fr 1fr;
  }
  .data {
    padding: 2px 10px;
  }
}
</style>
