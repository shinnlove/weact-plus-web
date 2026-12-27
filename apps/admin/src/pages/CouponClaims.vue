<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Search } from '@lucide/vue'
import type { CouponCampaign } from '@weact/api'
import { failureText } from '@weact/ui/OrderList'
import { claimFields, type ClaimField, type Claim, type CouponSource } from './couponSource'

const props = defineProps<{ source: CouponSource; couponId: string; campaigns: CouponCampaign[] }>()
defineEmits<{ close: [] }>()
const filter = ref<ClaimField>('coupon_name')
const term = ref('')
const campaign = ref(props.couponId)
const page = ref(1)
const total = ref(0)
const rows = ref<Claim[]>([])
const loading = ref(false)
const error = ref('')
let query = { field: filter.value, term: '', campaign: props.couponId }
async function load(target: number) {
  if (loading.value) return
  loading.value = true
  error.value = ''
  try {
    const result = await props.source.claims(query.field, query.term, target, query.campaign)
    rows.value = result.rows
    total.value = result.total
    page.value = target
  } catch (e) {
    error.value = failureText(e)
    rows.value = []
    total.value = 0
  } finally {
    loading.value = false
  }
}
function search() {
  if (loading.value) return
  query = { field: filter.value, term: term.value, campaign: campaign.value || '' }
  void load(1)
}
function clear() {
  filter.value = 'coupon_name'
  term.value = campaign.value = ''
  search()
}
onMounted(search)
</script>
<template>
  <el-drawer
    title="领券与核销记录"
    append-to-body
    :model-value="true"
    size="min(1100px, 100vw)"
    @close="$emit('close')"
  >
    <el-form :disabled="loading" class="filters" @submit.prevent="search">
      <el-select
        v-model="campaign"
        placeholder="全部优惠券"
        aria-label="限定优惠券"
        clearable
        filterable
      >
        <el-option v-for="c in campaigns" :key="c.id" :value="c.id" :label="c.name + ' · ' + c.id" />
      </el-select>
      <el-select v-model="filter" aria-label="领券检索字段">
        <el-option v-for="(label, key) in claimFields" :key="key" :value="key" :label="label" />
      </el-select>
      <el-input
        v-model="term"
        :prefix-icon="Search"
        clearable
        aria-label="领券关键词"
        :placeholder="'请输入' + claimFields[filter]"
      />
      <el-button type="primary" native-type="submit">查询</el-button>
      <el-button @click="clear">重置</el-button>
    </el-form>
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <el-table
      v-else
      v-loading="loading"
      :data="rows"
      row-key="customercoupon_id"
      empty-text="暂无符合条件的领券记录"
    >
      <el-table-column label="优惠券 / 券号" min-width="174">
        <template #default="{ row }"
          >{{ row.coupon_name }}<small>{{ row.coupon_sncode || '—' }}</small></template
        >
      </el-table-column>
      <el-table-column label="会员 / 账号" min-width="150">
        <template #default="{ row }"
          >{{ row.customer_name || row.customer_id }}<small>{{ row.account || '—' }}</small></template
        >
      </el-table-column>
      <el-table-column prop="get_time" label="领取时间" min-width="162" />
      <el-table-column label="用券状态" width="98">
        <template #default="{ row }"
          ><el-tag :type="row.is_used === 1 ? 'success' : 'info'">{{
            row.is_used === 1 ? '已使用' : row.is_used === 0 ? '未使用' : '待核对'
          }}</el-tag></template
        >
      </el-table-column>
      <el-table-column label="核销时间 / 门店" min-width="162">
        <template #default="{ row }"
          >{{ row.used_time || '—' }}<small>{{ row.used_subbranch || '' }}</small></template
        >
      </el-table-column>
      <el-table-column label="用途 / 核销备注" min-width="168">
        <template #default="{ row }"
          >{{ row.used_for || '—' }}<small>{{ row.used_remark || row.remark }}</small></template
        >
      </el-table-column>
    </el-table>
    <div class="bottom">
      <span>共 {{ total }} 条记录</span>
      <el-pagination
        v-if="total > 10"
        :disabled="loading"
        :current-page="page"
        @current-change="load"
        :page-size="10"
        :total="total"
        :pager-count="5"
        layout="prev, pager, next"
      />
    </div>
  </el-drawer>
</template>
<style scoped>
.filters,
.bottom {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 18px;
}
.filters .el-select {
  width: 180px;
}
.filters .el-input {
  flex: 1;
  min-width: 180px;
}
.filters .el-button {
  margin-left: 0;
}
.bottom {
  margin-top: 16px;
  justify-content: space-between;
  color: #64748b;
  font-size: 13px;
}
small {
  display: block;
  color: #64748b;
  overflow-wrap: anywhere;
}
</style>
