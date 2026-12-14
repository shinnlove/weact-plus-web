<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { BadgeCheck, RefreshCw, ScanLine, Search, Ticket } from '@lucide/vue'
import { ElMessageBox } from 'element-plus'
import type { BranchCouponRow, MerchantApi, Profile } from '@weact/api'
import { failureText } from '@weact/ui/OrderList'

const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const allowed = computed(
  () => props.profile.scope === 'subbranch' && props.profile.permissions.includes('coupon:redeem'),
)
const code = ref('')
const pin = ref('')
const price = ref<0 | 1>()
const description = ref('')
const saving = ref(false)
const error = ref('')
const receipt = ref('')
const masked = computed(() => {
  const value = code.value.trim()
  return !value ? '待填写' : value.length > 4 ? '•••• ' + value.slice(-4) : '••••'
})
const priceLabel = computed(() => (price.value === 1 ? '正价' : price.value === 0 ? '折扣价' : '待选择'))
const records = ref<BranchCouponRow[]>([])
const page = ref(1)
const size = 20
const total = ref(0)
const keyword = ref('')
const applied = ref('')
const loading = ref(false)
const failure = ref('')
const time = (seconds: number | null) =>
  seconds == null ? '—' : new Date(seconds * 1000).toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' })

async function load(target = 1, query = keyword.value.trim()) {
  if (!allowed.value || loading.value) return
  loading.value = true
  failure.value = ''
  try {
    const result = await props.api.branchCoupons.list(target, size, query)
    page.value = target
    total.value = result.total
    records.value = result.rows
    applied.value = query
  } catch (reason) {
    records.value = []
    total.value = 0
    failure.value = failureText(reason)
  } finally {
    loading.value = false
  }
}

onMounted(() => load())

function clear() {
  code.value = pin.value = description.value = error.value = receipt.value = ''
  price.value = undefined
}
async function reset() {
  if (saving.value) return
  if (code.value || pin.value || description.value || price.value !== undefined) {
    try {
      await ElMessageBox.confirm('清空已填写的券号、密码、商品价格和购买简述？', '重置核销信息', {
        confirmButtonText: '确认重置',
        cancelButtonText: '继续填写',
      })
    } catch {
      return
    }
  }
  clear()
}

async function redeem() {
  if (saving.value || loading.value || !allowed.value) return
  error.value = ''
  if (!code.value.trim() || code.value.length > 32) return (error.value = '请填写券号，最多 32 个字符')
  if (!pin.value.trim() || pin.value.length > 32) return (error.value = '请填写核销密码，最多 32 个字符')
  if (price.value === undefined) return (error.value = '请选择商品价格')
  if (!description.value.trim() || description.value.length > 255)
    return (error.value = '请填写购买简述，最多 255 个字符')
  const form = {
    csn: code.value.trim(),
    cps: pin.value.trim(),
    pri: price.value,
    usf: description.value.trim(),
  }
  saving.value = true
  try {
    try {
      await ElMessageBox.confirm(
        props.profile.storeName +
          ' · 券号 ' +
          masked.value +
          ' · ' +
          priceLabel.value +
          '。请核对购买简述，确认后该券不能再次使用。',
        '确认核销优惠券',
        { confirmButtonText: '确认核销', cancelButtonText: '返回核对', type: 'warning' },
      )
    } catch {
      return
    }
    const result = await props.api.branchCoupons.use(form)
    clear()
    receipt.value = result.msg || '优惠券使用成功'
    keyword.value = ''
    await load()
  } catch (reason) {
    pin.value = ''
    const status = (reason as { status?: number })?.status
    error.value =
      status === 404
        ? '未查到匹配的优惠券，请核对券号和密码。'
        : status && status < 500
          ? failureText(reason)
          : '核销结果未确认，请先刷新记录核对，避免重复提交。'
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <el-result v-if="!allowed" icon="warning" title="暂无优惠券核销权限" />
  <section v-else class="counter">
    <header class="page-head">
      <div>
        <h1>优惠券核销</h1>
        <p>{{ profile.storeName }} · 仅登记本店线下消费</p>
      </div>
      <el-button :icon="RefreshCw" :loading="loading" :disabled="saving" @click="load(page, applied)"
        >刷新</el-button
      >
    </header>

    <div v-if="receipt" class="panel success" role="status">
      <BadgeCheck :size="34" />
      <div>
        <h2>{{ receipt }}</h2>
        <p>已登记本次使用，可在下方核对本店记录。</p>
      </div>
      <el-button type="primary" @click="clear">继续核销</el-button>
    </div>
    <el-form v-else class="entry" label-position="top" :disabled="saving" @submit.prevent="redeem">
      <section class="panel">
        <h2><ScanLine :size="19" />录入优惠券</h2>
        <div class="fields">
          <el-form-item label="券号" for="ticket-code" required>
            <el-input
              id="ticket-code"
              v-model="code"
              placeholder="请输入券号，最多 32 个字符"
              autocomplete="off"
            />
          </el-form-item>
          <el-form-item label="核销密码" for="ticket-pin" required>
            <el-input
              id="ticket-pin"
              v-model="pin"
              type="password"
              placeholder="请输入持券人出示的密码"
              autocomplete="new-password"
            />
          </el-form-item>
        </div>
        <el-form-item label="商品价格" required>
          <el-radio-group v-model="price" aria-label="商品价格">
            <el-radio-button :value="1">正价</el-radio-button>
            <el-radio-button :value="0">折扣价</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="购买简述" for="ticket-remark" required>
          <el-input
            id="ticket-remark"
            v-model="description"
            type="textarea"
            :rows="3"
            :maxlength="255"
            show-word-limit
            placeholder="简要填写本次购买的商品，请勿填写券号和密码"
          />
        </el-form-item>
      </section>
      <section class="panel summary">
        <h2><Ticket :size="19" />核对本次消费</h2>
        <dl>
          <div>
            <dt>用券店铺</dt>
            <dd>{{ profile.storeName }}</dd>
          </div>
          <div>
            <dt>经办人</dt>
            <dd>{{ profile.name }} · {{ profile.username }}</dd>
          </div>
          <div>
            <dt>券号</dt>
            <dd>{{ masked }}</dd>
          </div>
          <div>
            <dt>商品价格</dt>
            <dd>{{ priceLabel }}</dd>
          </div>
        </dl>
        <p>经办人取自登录账号。核销只登记优惠券使用情况，收款和库存由门店另行处理。</p>
        <el-alert v-if="error" :title="error" type="error" show-icon @close="error = ''" />
        <div class="actions">
          <el-button @click="reset">重置</el-button>
          <el-button type="primary" native-type="submit" :loading="saving" :disabled="loading"
            >核销优惠券</el-button
          >
        </div>
      </section>
    </el-form>

    <section class="panel" aria-label="核销记录">
      <header class="records-head">
        <h2>
          核销记录 <small v-if="!failure">共 {{ total }} 笔</small>
        </h2>
        <form class="search" @submit.prevent="load()">
          <el-input
            v-model="keyword"
            aria-label="搜索核销记录"
            placeholder="输入优惠券名称"
            :prefix-icon="Search"
            :disabled="loading || saving"
            clearable
            @clear="load(1, '')"
          />
          <el-button native-type="submit" :disabled="loading || saving">查询</el-button>
        </form>
      </header>
      <el-alert v-if="failure" type="error" :title="failure" :closable="false" show-icon />
      <el-table
        v-else
        v-loading="loading"
        :data="records"
        row-key="customercoupon_id"
        :empty-text="applied ? '未查到该券名的核销记录' : '本店暂无核销记录'"
      >
        <el-table-column label="优惠券名称" prop="coupon_name" min-width="124" />
        <el-table-column label="用户编号" prop="customer_id" min-width="124" />
        <el-table-column label="获券时间" min-width="164">
          <template #default="{ row }">{{ time(row.get_time) }}</template>
        </el-table-column>
        <el-table-column label="用券时间" min-width="164">
          <template #default="{ row }">{{ time(row.used_time) }}</template>
        </el-table-column>
        <el-table-column label="经办人" min-width="110">
          <template #default="{ row }">{{ row.used_remark || '—' }}</template>
        </el-table-column>
        <el-table-column label="购买简述" min-width="164">
          <template #default="{ row }"
            ><span class="description">{{ row.used_for || '—' }}</span></template
          >
        </el-table-column>
      </el-table>
      <el-pagination
        v-if="total > size"
        :current-page="page"
        :page-size="size"
        :total="total"
        layout="prev, pager, next"
        :pager-count="5"
        :disabled="loading || saving"
        @current-change="load($event, applied)"
      />
    </section>
  </section>
</template>
<style scoped>
.counter {
  container-type: inline-size;
}
.entry {
  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(310px, 1fr);
  gap: 18px;
  margin-bottom: 18px;
}
.panel {
  padding: 20px 22px;
}
h2,
.records-head,
.search,
.success,
.actions,
dl div {
  display: flex;
  align-items: center;
  gap: 10px;
}
h2 {
  font-size: 16px;
  font-weight: 650;
}
h2 svg,
.success > svg {
  color: var(--accent);
}
p,
small {
  color: #64748b;
  font-weight: normal;
  font-size: 13px;
  line-height: 1.6;
}
p {
  margin-top: 7px;
}
.fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  margin-top: 18px;
}
.el-form-item:last-child {
  margin-bottom: 0;
}
.summary {
  display: flex;
  flex-direction: column;
}
dl {
  margin: 14px 0 6px;
  font-size: 14px;
}
dl div,
.records-head {
  justify-content: space-between;
}
dl div {
  padding: 8px 0;
  border-bottom: 1px dashed #d8e1eb;
}
dt {
  color: #53637a;
  flex-shrink: 0;
}
dd {
  margin: 0;
  text-align: right;
  overflow-wrap: anywhere;
}
.actions {
  padding-top: 18px;
  margin-top: auto;
}
.actions .el-button--primary {
  flex: 1;
  margin: 0;
}
.el-alert,
.el-pagination {
  margin-top: 12px;
}
.el-pagination {
  justify-content: flex-end;
}
.success,
.records-head {
  margin-bottom: 18px;
  flex-wrap: wrap;
}
.success .el-button {
  margin-left: auto;
}
.description {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
@container (max-width: 790px) {
  .entry {
    grid-template-columns: minmax(0, 1fr);
  }
  .panel {
    padding: 16px;
  }
}
@container (max-width: 470px) {
  .fields {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
  }
  .search {
    width: 100%;
  }
}
</style>
