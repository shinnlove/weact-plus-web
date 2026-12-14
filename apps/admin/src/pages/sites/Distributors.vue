<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { MerchantApi, Profile } from '@weact/api'
import { downloadCsv } from '@weact/ui/csv'
import Picture from './Picture.vue'
import {
  clone,
  newDist,
  putDist,
  useSites,
  visibleNames,
  sorted,
  assignProduct,
  type DistNav,
} from './siteModel'
const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const { data, ready, error, busy, reload, save, products, image, productError, refreshProducts } =
  useSites(api, profile)
const tabs = ['分销申请', '分销商名册', '分销导航', '分销商品']
const tab = ref(0),
  term = ref(''),
  status = ref(''),
  chosen = ref<string[]>([]),
  selected = ref<string[]>([])
const channelId = ref(''),
  mode = ref('bound'),
  category = ref('')
const channel = computed(() => data.value.channels.find((c) => c.id === channelId.value))
const detailAccount = ref('')
const detail = computed(() => data.value.shops.find((s) => s.account === detailAccount.value))
const contact = (account: string) => data.value.requests.find((r) => r.account === account)
const shopName = (account: string) => data.value.shops.find((s) => s.account === account)?.shop
const title = (state: { approved: string; cancelled: string }) =>
  state.approved ? '已授权' : state.cancelled ? '已取消' : '待审核'
const matches = (...fields: (string | undefined)[]) =>
  fields.join(' ').toLowerCase().includes(term.value.trim().toLowerCase())
const applicants = computed(() =>
  data.value.requests.filter(
    (a) =>
      (!status.value || status.value === title(a)) &&
      matches(a.name, a.phone, a.account, a.nick, a.email),
  ),
)
const roster = computed(() =>
  data.value.shops.filter((s) =>
    matches(s.shop, s.account, contact(s.account)?.name, contact(s.account)?.phone),
  ),
)
const channels = computed(() => sorted(data.value.channels).filter((c) => matches(c.name, c.english)))
const categories = computed(() => [...new Set(products.value.map((p) => p.category))])
const stock = computed(() =>
  products.value.filter(
    (p) =>
      (mode.value === 'bound'
        ? channel.value?.products.includes(p.id)
        : !data.value.channels.some((c) => c.products.includes(p.id))) &&
      matches(p.name, p.code) &&
      (!category.value || category.value === p.category),
  ),
)
watch([term, status, tab], () => {
  chosen.value = []
  selected.value = []
})
watch(
  tab,
  () => {
    term.value = ''
    category.value = ''
    status.value = ''
  },
  { flush: 'sync' },
)
watch(
  () => data.value.channels,
  (rows) => {
    if (!rows.some((c) => c.id === channelId.value)) channelId.value = rows[0]?.id ?? ''
  },
  { immediate: true },
)
const draft = ref(newDist()),
  show = ref(false)
const rateLabels = ['一级分销商', '二级分销商', '三级分销商', '店铺 / 电商部']
function edit(row?: DistNav) {
  draft.value = row ? clone(row) : newDist()
  error.value = ''
  show.value = true
}
function viewProducts(id: string) {
  channelId.value = id
  mode.value = 'bound'
  tab.value = 3
}
async function persist() {
  const item = clone(draft.value)
  if (await save((db) => putDist(db, item))) {
    show.value = false
    ElMessage.success('已保存分销导航')
  }
}
async function confirm(text: string) {
  return ElMessageBox.confirm(text, '确认操作', {
    confirmButtonText: '确定',
    cancelButtonText: '取消',
    type: 'warning',
  })
    .then(() => true)
    .catch(() => false)
}
async function remove(ids: string[]) {
  if (
    !ids.length ||
    !(await confirm('删除选中的 ' + ids.length + ' 个目录？目录中的商品将解除分销关联，原商品保留。'))
  )
    return
  if (
    await save((db) => {
      if (ids.length > 100 || ids.some((id) => !db.channels.find((c) => c.id === id)))
        throw Error('请选择 1 至 100 个有效目录')
      db.channels = db.channels.filter((c) => !ids.includes(c.id))
    })
  ) {
    selected.value = []
    ElMessage.success('已删除目录')
  }
}
async function audit(grant: boolean) {
  const ids = [...chosen.value]
  if (
    !ids.length ||
    !(await confirm(
      (grant ? '通过' : '取消') + '选中 ' + ids.length + ' 条申请的授权？只更新演示记录。',
    ))
  )
    return
  if (
    await save((db) => {
      const today = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })
      for (const account of ids) {
        const row = db.requests.find((a) => a.account === account)
        if (!row || Boolean(row.approved) === grant)
          throw Error(grant ? '请只选择未授权申请。' : '请只选择已授权申请。')
        row.approved = grant ? today : ''
        row.cancelled = grant ? '' : today
      }
    })
  ) {
    chosen.value = []
    ElMessage.success('申请状态已更新')
  }
}
function exportRows() {
  const rows = applicants.value.filter((r) => !chosen.value.length || chosen.value.includes(r.account))
  downloadCsv('分销申请.csv', [
    ['账号', '姓名', '昵称', '电话', '邮箱', '地址', '性别', '申请时间', '状态', '授权时间', '取消时间'],
    ...rows.map((r) => [
      r.account,
      r.name,
      r.nick,
      r.phone,
      r.email,
      r.address,
      r.sex,
      r.applied,
      title(r),
      r.approved,
      r.cancelled,
    ]),
  ])
}
async function bind(id: string) {
  const cid = channelId.value,
    assign = mode.value !== 'bound'
  if (!assign && !(await confirm('确定把商品从当前分销目录移除？'))) return
  if (
    await save((db) => {
      if (!products.value.some((p) => p.id === id)) throw Error('商品不存在，请刷新。')
      assignProduct(db, cid, id, assign)
    })
  )
    ElMessage.success(assign ? '已加入分销目录' : '已解除分销关联')
}
</script>
<template>
  <section class="we-site">
    <header class="page-head">
      <div class="title">
        <h1>分销管理</h1>
        <p>云总店 · 分销申请、门店关系与商品目录</p>
      </div>
      <el-button :loading="busy" @click="reload">刷新</el-button>
    </header>
    <p role="alert" class="site-warn" v-if="error && !show">{{ error }}</p>
    <div v-if="ready" class="site-card">
      <div class="site-tabs">
        <button v-for="(t, i) in tabs" :key="t" :aria-pressed="tab === i" @click="tab = i">
          {{ t }}
        </button>
      </div>
      <div v-if="tab === 0">
        <div class="site-tools">
          <div class="site-line">
            <el-input v-model="term" placeholder="姓名、账号、昵称、手机或邮箱" clearable /><select
              v-model="status"
              aria-label="审核状态"
            >
              <option value="">全部申请</option>
              <option>待审核</option>
              <option>已授权</option>
              <option>已取消</option>
            </select>
          </div>
          <div class="site-line">
            <el-button :disabled="!applicants.length" @click="exportRows">导出 CSV</el-button
            ><el-button :disabled="busy || !chosen.length" @click="audit(false)">取消授权</el-button
            ><el-button type="primary" :disabled="busy || !chosen.length" @click="audit(true)"
              >通过授权</el-button
            >
          </div>
        </div>
        <p class="site-muted">
          共 {{ applicants.length }} 条 · 已选
          {{ chosen.length }} 条。审核仅在本地模拟状态变化，不开通账号或结算。
        </p>
        <label class="site-chunk" v-for="row in applicants" :key="row.account">
          <input type="checkbox" v-model="chosen" :value="row.account" :aria-label="'选择' + row.name" />
          <div class="site-main">
            <b>{{ row.name }}</b> · {{ row.nick }}
            <div class="site-muted">{{ row.account }} · {{ row.sex }} · {{ row.address }}</div>
          </div>
          <div class="site-main">
            {{ row.phone }}
            <div class="site-muted">{{ row.email }}</div>
          </div>
          <div class="site-main">
            申请于 {{ row.applied }}
            <div class="site-muted">
              {{
                row.approved
                  ? '授权于 ' + row.approved
                  : row.cancelled
                    ? '取消于 ' + row.cancelled
                    : '等待审核'
              }}
            </div>
          </div>
          <el-tag :type="row.approved ? 'success' : row.cancelled ? 'info' : 'warning'">{{
            title(row)
          }}</el-tag>
        </label>
        <div v-if="!applicants.length" class="site-empty">没有匹配的分销申请</div>
      </div>
      <div v-else-if="tab === 1">
        <div class="site-tools">
          <el-input v-model="term" placeholder="店名、店主、账号或电话" clearable /><span
            class="site-muted"
            >{{ roster.length }} 家分销店</span
          >
        </div>
        <div class="site-chunk" v-for="s in roster" :key="s.account">
          <img :src="image(s.picture)" alt="" class="site-thumb" />
          <div class="site-main">
            <b>{{ s.shop }}</b>
            <div class="site-muted">{{ s.notice }}</div>
          </div>
          <div class="site-main">
            {{ contact(s.account)?.name }} · {{ s.account }}
            <div class="site-muted">{{ contact(s.account)?.phone }}</div>
          </div>
          <div class="site-main">
            {{ s.chain }} 组 · {{ s.level }} 级
            <div class="site-muted">上级 {{ shopName(s.superior) || '无' }}</div>
          </div>
          <el-button @click="detailAccount = s.account">分销关系</el-button>
        </div>
        <div v-if="!roster.length" class="site-empty">没有匹配的分销商</div>
      </div>
      <div v-else-if="tab === 2">
        <div class="site-tools">
          <el-input placeholder="搜索分销导航" v-model="term" clearable />
          <div class="site-line">
            <el-button :disabled="busy || !selected.length" @click="remove(selected)">批量删除</el-button
            ><el-button type="primary" @click="edit()">新增分销导航</el-button>
          </div>
        </div>
        <div class="site-chunk" v-for="c in channels" :key="c.id">
          <input type="checkbox" v-model="selected" :value="c.id" :aria-label="'选择' + c.name" /><img
            class="site-thumb"
            :src="image(c.image)"
            alt=""
          />
          <div class="site-main">
            <b>{{ c.name }}</b> {{ c.english }}
            <div class="site-muted">
              排序 {{ c.position }} · {{ visibleNames[c.visibility] || 'SN 验证可见' }} ·
              {{ c.open ? '开放代理' : '关闭代理' }}
            </div>
          </div>
          <div class="site-main">
            {{ c.rates.map((r) => r + '%').join(' · ') }}
            <div class="site-muted">一级 / 二级 / 三级 / 店铺</div>
          </div>
          <div class="site-line">
            <el-button link type="primary" @click="viewProducts(c.id)"
              >商品 ({{ c.products.length }})</el-button
            ><el-button link type="primary" @click="edit(c)">编辑</el-button
            ><el-button link type="danger" @click="remove([c.id])">删除</el-button>
          </div>
        </div>
        <div v-if="!channels.length" class="site-empty">没有匹配的分销目录</div>
      </div>
      <div v-else>
        <div v-if="!channel" class="site-empty">请先在分销导航中添加目录</div>
        <template v-else>
          <div class="site-tools">
            <div class="site-line">
              <select v-model="channelId" aria-label="分销目录">
                <option v-for="c in sorted(data.channels)" :key="c.id" :value="c.id">
                  {{ c.name }}
                </option>
              </select>
              <select v-model="category" aria-label="商品分类">
                <option value="">全部品类</option>
                <option v-for="c in categories" :key="c">{{ c }}</option>
              </select>
              <el-input v-model="term" placeholder="商品名称或货号" clearable />
            </div>
            <div class="site-line">
              <el-button :type="mode === 'bound' ? 'primary' : 'default'" @click="mode = 'bound'"
                >已绑定商品</el-button
              ><el-button :type="mode !== 'bound' ? 'primary' : 'default'" @click="mode = 'unbound'"
                >选择未绑定商品</el-button
              >
            </div>
          </div>
          <p v-if="productError" role="alert">
            {{ productError }}<el-button @click="refreshProducts">重试</el-button>
          </p>
          <div v-for="p in stock" :key="p.id" class="site-chunk">
            <img :src="p.image" alt="" class="site-thumb" />
            <div class="site-main">
              <b>{{ p.name }}</b>
              <div class="site-muted">{{ p.code }} · {{ p.category }}</div>
            </div>
            <details class="site-main">
              <summary>库存明细 · {{ p.skus.reduce((a, s) => a + s.stock, 0) }} 件</summary>
              <div v-for="sku in p.skus" :key="sku.id" class="site-muted">
                {{ sku.color }} / {{ sku.size }} · {{ sku.stock }} 件
              </div>
            </details>
            <el-button
              :disabled="busy"
              :type="mode === 'bound' ? 'default' : 'primary'"
              @click="bind(p.id)"
              >{{ mode === 'bound' ? '移出目录' : '绑定商品' }}</el-button
            >
          </div>
          <div v-if="!stock.length && !productError" class="site-empty">当前条件下没有商品</div>
        </template>
      </div>
    </div>
    <el-dialog
      v-model="show"
      width="min(600px,95vw)"
      :close-on-click-modal="false"
      :title="draft.id ? '编辑分销导航' : '新增分销导航'"
    >
      <div class="site-two">
        <label class="site-field"
          >中文名<el-input v-model="draft.name" maxlength="100" aria-label="分销导航中文名"
        /></label>
        <label class="site-field">英文名<el-input v-model="draft.english" maxlength="100" /></label>
      </div>
      <Picture :products="products" label="导航图标" v-model="draft.image" />
      <div class="site-two">
        <label class="site-field" v-for="(label, i) in rateLabels" :key="label"
          >{{ label }} (%)<el-input-number
            :aria-label="label + '费率'"
            v-model="draft.rates[i]"
            :min="0"
            :precision="2"
            controls-position="right"
        /></label>
      </div>
      <p class="site-muted">
        合计 {{ draft.rates.reduce((sum, v) => sum + (v || 0), 0).toFixed(2) }}% / 上限 70% ·
        本演示仅配置费率
      </p>
      <div class="site-two">
        <label class="site-field"
          >排序<el-input-number v-model="draft.position" :min="0" :precision="0"
        /></label>
        <label class="site-field"
          >可见范围<select aria-label="可见范围" v-model="draft.visibility">
            <option :value="-2" disabled>请选择</option>
            <option v-for="(n, i) in visibleNames" :key="n" :value="i">{{ n }}</option>
            <option :value="-1">SN 验证可见</option>
          </select></label
        >
        <label v-if="draft.visibility === -1" class="site-field"
          >SN 码<el-input v-model="draft.sn" maxlength="8" placeholder="1 至 8 位字母数字"
        /></label>
      </div>
      <el-switch v-model="draft.open" active-text="开放代理" />
      <p v-if="error" class="site-warn" role="alert">{{ error }}</p>
      <template #footer
        ><div class="site-line">
          <el-button @click="show = false">取消</el-button
          ><el-button type="primary" :loading="busy" @click="persist">保存分销导航</el-button>
        </div></template
      >
    </el-dialog>
    <el-dialog
      :model-value="!!detail"
      title="分销关系"
      width="min(500px,95vw)"
      @close="detailAccount = ''"
    >
      <div v-if="detail">
        <h3>{{ detail.shop }} · {{ detail.level }} 级</h3>
        <p>
          {{ contact(detailAccount)?.name }} · {{ contact(detailAccount)?.phone }} ·
          {{ contact(detailAccount)?.address }}
        </p>
        <p>{{ detail.notice }}</p>
        <div class="site-box">
          上级
          <el-button
            v-if="detail.superior"
            link
            type="primary"
            @click="detailAccount = detail.superior"
            >{{ shopName(detail.superior) }}</el-button><span v-else>无</span>
        </div>
        <div class="site-box">
          下级
          <el-button
            v-for="s in data.shops.filter((r) => r.superior === detailAccount)"
            :key="s.account"
            link
            type="primary"
            @click="detailAccount = s.account"
            >{{ s.shop }}</el-button><span v-if="!data.shops.some((r) => r.superior === detailAccount)"
            >无</span
          >
        </div>
      </div>
    </el-dialog>
  </section>
</template>
<style scoped>
summary {
  cursor: pointer;
  color: var(--accent);
}
label.site-chunk {
  cursor: pointer;
}
input[type='checkbox'] {
  accent-color: var(--accent);
  width: 16px;
  height: 16px;
}
</style>
