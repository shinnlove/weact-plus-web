<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { BadgeCheck, HandCoins, LockKeyhole, Plus, RefreshCw, Search, Ticket } from '@lucide/vue'
import type { CouponCampaign, CouponRecord, MerchantApi, Profile } from '@weact/api'
import CouponRecords from '@weact/ui/CouponRecords.vue'
import { failureText, orderTime } from '@weact/ui/OrderList'
import EnterCoupon from './community/EnterCoupon.vue'
import CouponEditor from './CouponEditor.vue'
import CouponClaims from './CouponClaims.vue'

import { couponSource, type CouponProduct, type CouponStore } from './couponSource'
function claimLink(id: string) {
  const path = '/wemall/#/coupons?campaign=' + encodeURIComponent(id)
  return location.protocol.startsWith('http') ? new URL(path, location.href).href : path
}
async function copyLink(id: string) {
  try {
    await navigator.clipboard.writeText(claimLink(id))
    ElMessage.success('已复制演示领券链接')
  } catch {
    ElMessage.warning('浏览器未授权复制，请选中链接手动复制')
  }
}
const personQuery = ref('')
const claimsFor = ref<string>()
const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const source = couponSource(props.profile, props.api)
const { demo, allowed } = source
const showNumber = (value: number) => (Number.isFinite(value) ? value.toLocaleString('zh-CN') : '—')
async function showDetail(row: CouponCampaign) {
  if (loading.value) return
  personQuery.value = ''
  if (demo) {
    detail.value = row
    return
  }
  loading.value = true
  try {
    await readDetail(row)
  } catch (e) {
    ElMessage.error(failureText(e))
  } finally {
    loading.value = false
  }
}
async function readDetail(row: CouponCampaign) {
  const result = await source.detail(row)
  stores.value = result.stores
  products.value = result.products
  detail.value = result.updated
  campaigns.value = campaigns.value.map((c) => (c.id === row.id ? result.updated : c))
}
async function start() {
  if (loading.value) return
  loading.value = true
  try {
    if (!demo) {
      const result = await source.choices()
      stores.value = result.stores
      products.value = result.products
    }
    editing.value = true
  } catch (e) {
    ElMessage.error(failureText(e))
  } finally {
    loading.value = false
  }
}
const campaigns = ref<CouponCampaign[]>([])
const records = ref<CouponRecord[]>([])
const stores = ref<CouponStore[]>([])
const products = ref<CouponProduct[]>([])
const loading = ref(false)
const stopping = ref('')
const error = ref('')
const entering = ref(false)
const editing = ref(false)
const detail = ref<CouponCampaign>()
const keyword = ref('')
const status = ref('')
const channel = ref('')
const page = ref(1)
const size = 8
const labels = {
  active: '发放中',
  upcoming: '未开始',
  stopped: '已停发',
  ended: '已过期',
  exhausted: '已领完',
}
const channels = { both: '线上线下', offline: '仅门店', online: '仅商城' }
const canStop = (c: CouponCampaign) => !!source.stop && ['active', 'upcoming'].includes(c.status)
const title = (c: CouponCampaign) =>
  c.kind === 'special' ? '特价 ¥' + c.value : c.kind === 'cash' ? '¥' + c.value : c.value + ' 折'
const minimum = (c: CouponCampaign) => (c.threshold ? '满 ' + c.threshold + ' 元' : '无门槛')
const channelLabel = (c: CouponCampaign) => channels[c.channel]
const statusLabel = (c: CouponCampaign) => labels[c.status]
const storeName = (id: string) => stores.value.find((store) => store.id === id)?.name ?? id
const productName = (id: string) => {
  const product = products.value.find((p) => p.id === id)
  return product ? product.name + ' · ' + product.code : id
}
const matching = computed(() => {
  const query = keyword.value.trim().toLowerCase()
  return campaigns.value.filter(
    (c) =>
      (!channel.value || c.channel === channel.value) &&
      (!status.value || c.status === status.value) &&
      [c.name, c.id].some((v) => v.toLowerCase().includes(query)),
  )
})
const visible = computed(() => matching.value.slice((page.value - 1) * size, page.value * size))
const details = computed(() => records.value.filter((row) => row.campaignId === detail.value?.id))
const sum = (key: 'claimed' | 'locked' | 'used') =>
  campaigns.value.reduce((total, c) => total + c[key], 0)
const metrics = computed(() => [
  {
    label: '发放中活动',
    value: campaigns.value.filter((c) => c.status === 'active').length,
    icon: Ticket,
  },
  { label: '累计领取', value: sum('claimed'), icon: HandCoins },
  { label: '待付款锁定', value: sum('locked'), icon: LockKeyhole },
  { label: '累计核销', value: sum('used'), icon: BadgeCheck },
])
watch([keyword, status, channel], () => (page.value = 1))
watch(
  matching,
  (rows) => (page.value = Math.min(page.value, Math.max(1, Math.ceil(rows.length / size)))),
)
function clear() {
  keyword.value = status.value = channel.value = ''
  page.value = 1
}
async function load() {
  if (!allowed || loading.value) return
  loading.value = true
  error.value = ''
  try {
    const result = await source.load()
    campaigns.value = result.list
    records.value = result.records
    stores.value = result.stores
    products.value = result.products
    if (detail.value) {
      detail.value = result.list.find((c) => c.id === detail.value?.id)
      if (detail.value && !demo) await readDetail(detail.value)
    }
  } catch (e) {
    error.value = failureText(e)
    detail.value = undefined
  } finally {
    loading.value = false
  }
}
onMounted(load)
function saved() {
  editing.value = false
  clear()
  load()
}
async function remove(c: CouponCampaign) {
  if (!source.remove || loading.value || stopping.value) return
  stopping.value = c.id
  try {
    const { total } = await source.claims('coupon_name', '', 1, c.id)
    const input = await ElMessageBox.prompt(
      '“' +
        c.name +
        '”已有 ' +
        total +
        ' 条领取记录。删除后活动将下架，已领取的券可能无法使用，后台无法恢复。请输入活动编号 ' +
        c.id +
        ' 确认删除。',
      '删除优惠券模板',
      {
        type: 'warning',
        inputPlaceholder: '活动编号',
        inputValidator: (value: string) => value?.trim() === c.id || '请准确输入上方活动编号',
        confirmButtonText: '确认删除模板',
        cancelButtonText: '取消',
        confirmButtonClass: 'el-button--danger',
        closeOnClickModal: false,
      },
    ).catch(() => undefined)
    if (!input) return
    try {
      await source.remove(c.id, input.value)
      ElMessage.success('优惠券模板已删除')
    } finally {
      await load()
    }
  } catch (e) {
    ElMessage.error(failureText(e))
  } finally {
    stopping.value = ''
  }
}
async function stop(c: CouponCampaign) {
  if (loading.value || stopping.value || !canStop(c)) return
  stopping.value = c.id
  try {
    try {
      await ElMessageBox.confirm(
        '停发“' + c.name + '”后不能恢复领取。顾客已领取的优惠券仍可在有效期内使用。',
        '停止发放',
        { confirmButtonText: '确认停发', cancelButtonText: '取消', type: 'warning' },
      )
    } catch {
      return
    }
    if (!source.stop) return
    await source.stop(c.id)
    ElMessage.success('已停止发放')
    await load()
  } catch (e) {
    ElMessage.error(failureText(e))
    await load()
  } finally {
    stopping.value = ''
  }
}
</script>
<template>
  <el-result v-if="!allowed" icon="warning" title="暂无优惠券管理权限" />
  <section v-else class="campaigns">
    <header class="page-head">
      <div>
        <h1>优惠券管理</h1>
        <p>{{ profile.brand }} · 商城领券、线上抵扣与门店核销</p>
      </div>
      <div>
        <el-button v-if="demo" @click="entering = true">录入优惠券</el-button>
        <el-button v-else :disabled="!!stopping" @click="claimsFor = ''">全部领券记录</el-button>
        <el-button :icon="RefreshCw" :loading="loading" :disabled="!!stopping" @click="load"
          >刷新</el-button
        >
        <el-button
          :icon="Plus"
          type="primary"
          :disabled="loading || !!error || !!stopping"
          @click="start"
          >新建优惠券</el-button
        >
      </div>
    </header>
    <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon />
    <div v-else v-loading="loading">
      <div class="panel metrics">
        <div v-for="m in metrics" :key="m.label" class="metric">
          <span class="icon"><component :is="m.icon" :size="21" /></span>
          <div>
            {{ m.label }}<strong>{{ showNumber(m.value) }}</strong>
          </div>
        </div>
      </div>
      <div class="panel list">
        <div class="filters">
          <el-input
            v-model="keyword"
            aria-label="搜索优惠券"
            clearable
            :prefix-icon="Search"
            placeholder="优惠券名称或活动编号"
          />
          <el-select v-model="status" clearable placeholder="全部状态" aria-label="发放状态">
            <el-option v-for="(label, key) in labels" :key="key" :value="key" :label="label" />
          </el-select>
          <el-select v-model="channel" clearable placeholder="全部渠道" aria-label="使用渠道">
            <el-option v-for="(label, key) in channels" :key="key" :value="key" :label="label" />
          </el-select>
          <el-button @click="clear">重置</el-button>
        </div>
        <el-table :data="visible" row-key="id" empty-text="没有符合条件的优惠券">
          <el-table-column label="优惠券 / 活动编号" min-width="238">
            <template #default="{ row }">
              <div class="entry">
                <div class="ticket">
                  <strong>{{ title(row) }}</strong><span>{{ minimum(row) }}</span>
                </div>
                <div>
                  <b>{{ row.name }}</b><small>{{ row.id }}</small>
                </div>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="使用范围" min-width="136">
            <template #default="{ row }"
              >{{ channelLabel(row) }}
              <small v-if="!demo && !row.recipients">查看详情核对适用范围</small>
              <small v-else
                >{{ row.storeIds.length ? row.storeIds.length + ' 家门店' : '全部门店' }} ·
                {{ row.productIds.length ? row.productIds.length + ' 款' : '全品类' }}</small
              >
            </template>
          </el-table-column>
          <el-table-column label="有效期（北京）" min-width="150">
            <template #default="{ row }"
              ><span v-if="row.daysAfterClaim">领取后 {{ row.daysAfterClaim }} 天</span
              ><span v-else class="date">{{ orderTime(row.startsAt) }}</span
              ><small v-if="!row.daysAfterClaim">{{ orderTime(row.endsAt) }}</small></template
            >
          </el-table-column>
          <el-table-column label="领取 / 总量" min-width="125">
            <template #default="{ row }"
              >{{ showNumber(row.claimed) }} / {{ row.limit || '不限' }}
              <el-progress
                v-if="row.limit && Number.isFinite(row.claimed)"
                :percentage="Math.min(100, (row.claimed * 100) / row.limit)"
                :stroke-width="4"
                :show-text="false"
              />
            </template>
          </el-table-column>
          <el-table-column label="已核销" min-width="88">
            <template #default="{ row }"
              >{{ showNumber(row.used) }} 张<small v-if="demo">锁定 {{ row.locked }} 张</small></template
            >
          </el-table-column>
          <el-table-column label="状态" min-width="88">
            <template #default="{ row }"
              ><el-tag
                :type="
                  row.status === 'active' ? 'success' : row.status === 'upcoming' ? 'primary' : 'info'
                "
                >{{ statusLabel(row) }}</el-tag
              ></template
            >
          </el-table-column>
          <el-table-column label="操作" :width="demo ? 116 : 146" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" :disabled="!!stopping" @click="showDetail(row)"
                >详情</el-button
              >
              <el-button
                v-if="source.remove"
                link
                type="danger"
                :loading="row.id === stopping"
                :disabled="!!stopping || loading"
                @click="remove(row)"
                >删除模板</el-button
              >
              <el-button
                v-if="canStop(row)"
                link
                type="danger"
                :loading="row.id === stopping"
                :disabled="!!stopping"
                @click="stop(row)"
                >停发</el-button
              >
            </template>
          </el-table-column>
        </el-table>
        <div class="bottom">
          <span>共 {{ matching.length }} 个活动</span>
          <el-pagination
            v-if="matching.length > size"
            v-model:current-page="page"
            layout="prev, pager, next"
            :page-size="size"
            :total="matching.length"
            :pager-count="5"
          />
        </div>
      </div>
    </div>
    <CouponClaims
      v-if="!demo && claimsFor !== undefined"
      :source="source"
      :campaigns="campaigns"
      :coupon-id="claimsFor"
      @close="claimsFor = undefined"
    />
    <EnterCoupon v-if="entering" @close="entering = false" />
    <CouponEditor
      v-if="editing"
      :source="source"
      :stores="stores"
      :products="products"
      @close="editing = false"
      @saved="saved"
    />
    <el-drawer
      :model-value="!!detail"
      title="优惠券详情"
      size="min(920px, 100vw)"
      @close="detail = undefined"
    >
      <template v-if="detail">
        <div class="entry">
          <div class="ticket">
            <strong>{{ title(detail) }}</strong><span>{{ minimum(detail) }}</span>
          </div>
          <div>
            <b>{{ detail.name }} · {{ statusLabel(detail) }}</b>
            <small
              >{{ detail.id }}　已领 {{ detail.claimed }} / {{ detail.limit || '不限' }} 张　<template
                v-if="demo"
                >锁定 {{ detail.locked }} 张　</template
              >核销 {{ detail.used }} 张</small
            >
          </div>
          <el-button :icon="RefreshCw" :loading="loading" @click="load">刷新</el-button>
        </div>
        <dl>
          <template v-if="demo && detail.status === 'active'">
            <dt>领券链接</dt>
            <dd>
              <el-input aria-label="演示领券链接" readonly :model-value="claimLink(detail.id)"
                ><template #append
                  ><el-button @click="copyLink(detail.id)">复制链接</el-button></template
                ></el-input
              ><small>仅供同一浏览器中的 WeMall 演示使用，离线汇总页请在商城领券中心查看。</small>
            </dd>
          </template>
          <dt>有效期</dt>
          <dd v-if="detail.daysAfterClaim">领取后 {{ detail.daysAfterClaim }} 天</dd>
          <dd v-else>{{ orderTime(detail.startsAt) }} 至 {{ orderTime(detail.endsAt) }}（北京时间）</dd>
          <dt>使用条件</dt>
          <dd>
            {{ channelLabel(detail) }} · {{ detail.originalOnly ? '仅正价' : '不限正价' }} ·
            {{ detail.ownStoreOnly ? '仅限领券门店' : '适用门店通用' }} · 每人
            {{ detail.perClaim || 1 }} 张<template v-if="demo">
              · 限领人数 {{ detail.maxRecipients || '不限' }}</template
            >
          </dd>
          <dt>适用门店</dt>
          <dd>{{ detail.storeIds.map(storeName).join('、') || '全部门店' }}</dd>
          <dt>适用商品</dt>
          <dd>{{ detail.productIds.map(productName).join('、') || '全部商品' }}</dd>
          <template v-if="detail.cover"
            ><dt>封面</dt>
            <dd><img :src="detail.cover" width="192" alt="优惠券封面" /></dd
          ></template>
          <template v-if="detail.advertise"
            ><dt>宣传语</dt>
            <dd>{{ detail.advertise }}</dd></template
          >
          <template v-if="detail.instruction"
            ><dt>使用说明</dt>
            <dd style="white-space: pre-wrap">{{ detail.instruction }}</dd></template
          >
          <template v-if="detail.internalRemark"
            ><dt>内部备注</dt>
            <dd>{{ detail.internalRemark }}</dd></template
          >
        </dl>
        <section v-if="detail.recipients" style="margin-bottom: 24px">
          <div class="entry">
            <h3>领券明细 · {{ detail.recipients.length }} {{ demo ? '人' : '笔' }}</h3>
            <el-button v-if="!demo" link type="primary" @click="claimsFor = detail?.id"
              >查询领券与核销记录</el-button
            >
            <el-input
              v-model="personQuery"
              clearable
              style="max-width: 220px"
              placeholder="查找会员编号或门店"
            />
          </div>
          <el-table
            max-height="300"
            :data="
              detail.recipients.filter((r) =>
                [r.name ?? '', r.customerId, storeName(r.storeId)].some((t) =>
                  t.includes(personQuery.trim()),
                ),
              )
            "
            empty-text="暂无符合条件的领券记录"
          >
            <el-table-column prop="name" label="会员姓名" min-width="105" /><el-table-column
              prop="customerId"
              label="会员编号"
              min-width="140"
            />
            <el-table-column :label="demo ? '领取门店' : '核销门店'" min-width="120"
              ><template #default="{ row }">{{ storeName(row.storeId) }}</template></el-table-column
            >
            <el-table-column label="领取时间" min-width="160"
              ><template #default="{ row }">{{ orderTime(row.claimedAt) }}</template></el-table-column
            >
            <el-table-column prop="count" width="80" label="领券数" /><el-table-column
              prop="used"
              width="80"
              label="已使用"
            />
          </el-table>
        </section>
        <CouponRecords v-if="demo" :rows="details" :stores="stores" />
        <el-alert
          v-else
          type="info"
          title="领券表记录使用状态，单笔核销金额与操作员请到对应分店查看。"
          :closable="false"
        />
      </template>
    </el-drawer>
  </section>
</template>
<style scoped>
.campaigns {
  container-type: inline-size;
}
.panel {
  padding: 20px 22px;
}
.metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px 0;
  margin-bottom: 18px;
}
.metric,
.entry,
.bottom {
  display: flex;
  align-items: center;
  gap: 12px;
}
.metric,
.bottom,
dt {
  color: #64748b;
  font-size: 13px;
}
.metric + .metric {
  border-left: 1px solid #e5eaf2;
  padding-left: 12%;
}
.metric strong {
  display: block;
  color: #19263b;
  font-size: 24px;
  margin-top: 3px;
  overflow-wrap: anywhere;
}
.icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 42px;
  height: 42px;
  background: var(--soft);
  color: var(--accent);
  border-radius: 12px;
}
.metric:last-child .icon {
  background: #e2f6ef;
  color: #008064;
}
.filters {
  display: grid;
  grid-template-columns: minmax(200px, 340px) repeat(2, minmax(120px, 160px)) max-content;
  gap: 12px;
  margin-bottom: 18px;
}
.entry {
  padding: 5px 0;
  overflow-wrap: anywhere;
  word-break: normal;
}
.entry .el-button {
  margin-left: auto;
}
.ticket {
  display: grid;
  align-content: center;
  flex: none;
  text-align: center;
  color: var(--accent);
  background: var(--soft);
  width: 90px;
  min-height: 54px;
  padding: 4px;
  border-radius: 7px;
  mask:
    radial-gradient(5px at left center, transparent 95%, black) left / 51% 100% no-repeat,
    radial-gradient(5px at right center, transparent 95%, black) right / 51% 100% no-repeat;
}
.ticket strong {
  font-size: 16px;
  line-height: 1.4;
}
.ticket span,
small {
  font-size: 12px;
  line-height: 1.6;
}
small {
  display: block;
  color: #64748b;
  margin-top: 2px;
}
.date {
  font-size: 13px;
}
.el-progress {
  margin-top: 7px;
  max-width: 114px;
}
.bottom {
  justify-content: space-between;
  flex-wrap: wrap;
  margin-top: 18px;
}
dl {
  display: grid;
  grid-template-columns: 70px 1fr;
  gap: 10px;
  margin: 18px 0 26px;
  padding: 16px;
  background: #f6f8fb;
  border-radius: 9px;
  line-height: 1.7;
}
dd {
  margin: 0;
  overflow-wrap: anywhere;
}
@container (max-width: 770px) {
  .panel {
    padding: 15px 12px;
  }
  .metric {
    gap: 7px;
  }
  .metric + .metric {
    padding-left: 6%;
  }
  .metric strong {
    font-size: 20px;
  }
  .icon {
    width: 32px;
    height: 32px;
  }
}
@container (max-width: 620px) {
  .metrics,
  .filters {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .metric:nth-child(odd) {
    border: none;
    padding-left: 0;
  }
  .filters .el-input,
  .filters .el-button {
    grid-column: 1/-1;
  }
}
</style>
