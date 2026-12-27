<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RefreshCw, Search } from '@lucide/vue'
import type { OrderStatus } from '@weact/api'
import { orderCurrency, orderTime, statusText, statusTone } from './OrderList'

import type { GuideRow, StaffSale } from './guideDirectory'
const { guide, phone, loading, sales } = defineProps<{
  guide: GuideRow
  phone: string
  loading: boolean
  sales: StaffSale[]
}>()
const emit = defineEmits<{ close: []; refresh: []; export: [] }>()
const query = ref('')
const page = ref(1)
const matches = computed(() =>
  ('customers' in guide ? guide.customers : []).filter((c) =>
    [c.name, c.customerId].some((v) => v.toLowerCase().includes(query.value.trim().toLowerCase())),
  ),
)
const visible = computed(() => matches.value.slice((page.value - 1) * 5, page.value * 5))
watch([query, () => guide.id], () => (page.value = 1))
watch(matches, (list) => (page.value = Math.max(1, Math.min(page.value, Math.ceil(list.length / 5)))))
</script>
<template>
  <el-drawer :model-value="true" title="导购详情" size="min(790px, 100vw)" @close="emit('close')">
    <div class="identity-row">
      <img
        v-if="'avatar' in guide && guide.avatar"
        :src="guide.avatar"
        style="width: 64px; height: 64px; border-radius: 50%; object-fit: cover"
        alt="导购头像"
      />
      <div>
        <h2>
          {{ guide.name }} <span v-if="guide.nickname">（{{ guide.nickname }}）</span>
          <el-tag v-if="'active' in guide" :type="guide.active ? 'success' : 'info'">{{
            guide.active ? '已启用' : '已停用'
          }}</el-tag>
        </h2>
        <p>
          {{ guide.storeName }} · {{ guide.number }}
          <template v-if="'account' in guide">
            · {{ guide.account }} · {{ guide.levelCode }} 级</template
          >
          <template v-else> · {{ guide.level }} · {{ guide.role }}</template>
        </p>
        <p>
          {{ phone }}
          <template v-if="guide.createdAt"> · {{ orderTime(guide.createdAt) }} 加入</template>
        </p>
      </div>
      <el-button :icon="RefreshCw" :loading="loading" @click="emit('refresh')">刷新详情</el-button>
    </div>
    <template v-if="'customers' in guide">
      <p v-if="guide.introduction" class="intro">{{ guide.introduction }}</p>
      <div class="totals">
        <div>
          完成订单<strong>{{ guide.completedCount }} 笔</strong>
        </div>
        <div>
          成交金额<strong>{{ orderCurrency(guide.sales) }}</strong>
        </div>
        <div>
          预估提成<strong>{{ orderCurrency(guide.commission) }}</strong>
        </div>
      </div>
      <p>业绩只计已完成订单，退款审核中和已退款的订单不计入。提成按下单时的规则估算。</p>
      <h3>最近三笔订单</h3>
      <el-table :data="guide.recentOrders" row-key="number" empty-text="暂无关联订单">
        <el-table-column label="订单编号 / 下单时间" min-width="170">
          <template #default="{ row }"
            >{{ row.number }}<small>{{ orderTime(row.createdAt) }}</small></template
          >
        </el-table-column>
        <el-table-column prop="customer" label="顾客" min-width="86" />
        <el-table-column label="状态" min-width="110">
          <template #default="{ row }">
            <el-tag :type="statusTone[row.status as OrderStatus]">{{
              statusText[row.status as OrderStatus]
            }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="实付金额" align="right" min-width="118">
          <template #default="{ row }">{{ orderCurrency(row.paidAmount) }}</template>
        </el-table-column>
        <el-table-column label="计入提成" align="right" min-width="105">
          <template #default="{ row }">{{
            row.status === 'completed' ? orderCurrency(row.commission) : '—'
          }}</template>
        </el-table-column>
      </el-table>
      <div class="tools">
        <h3>关联顾客（{{ guide.customers.length }}）</h3>
        <el-input
          v-model="query"
          :prefix-icon="Search"
          clearable
          aria-label="搜索关联顾客"
          placeholder="顾客姓名或编号"
        />
        <el-button :disabled="!guide.customers.length || loading" @click="emit('export')"
          >导出全部关联顾客</el-button
        >
      </div>
      <el-table
        :data="visible"
        row-key="customerId"
        :empty-text="query ? '未找到匹配顾客' : '暂无关联顾客'"
      >
        <el-table-column prop="name" label="顾客姓名" min-width="100" />
        <el-table-column prop="customerId" label="顾客编号" min-width="144" />
        <el-table-column label="选择导购时间" min-width="160">
          <template #default="{ row }">{{ orderTime(row.selectedAt) }}</template>
        </el-table-column>
      </el-table>
      <el-pagination
        v-if="matches.length > 5"
        v-model:current-page="page"
        :total="matches.length"
        :page-size="5"
        layout="prev, pager, next"
        :pager-count="5"
      />
    </template>
    <template v-else>
      <h3>最近三笔订单</h3>
      <el-table :data="sales" empty-text="暂无关联订单">
        <el-table-column label="订单编号 / 下单时间" min-width="170">
          <template #default="{ row }"
            >{{ row.number
            }}<small>{{ row.createdAt ? orderTime(row.createdAt) : '—' }}</small></template
          >
        </el-table-column>
        <el-table-column label="门店" prop="storeName" min-width="112" />
        <el-table-column label="原实付" min-width="92">
          <template #default="{ row }">{{
            row.amount != null ? orderCurrency(row.amount) : '未付款'
          }}</template>
        </el-table-column>
      </el-table>
    </template>
  </el-drawer>
</template>
<style scoped>
.identity-row,
.tools {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
h2 {
  font-size: 19px;
  overflow-wrap: anywhere;
}
h2 span {
  font-size: 14px;
  font-weight: 400;
  vertical-align: middle;
}
h2 .el-tag {
  margin-left: 6px;
}
h3 {
  font-size: 16px;
  margin: 24px 0 12px;
}
p,
small,
.totals {
  font-size: 13px;
  color: #64748b;
  line-height: 1.65;
}
p,
small {
  margin-top: 5px;
  display: block;
  overflow-wrap: anywhere;
}
.intro {
  margin-top: 12px;
  color: #425168;
}
.totals {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 12px;
  background: var(--soft);
  padding: 14px 18px;
  border-radius: 10px;
  margin: 18px 0 9px;
}
.totals strong {
  display: block;
  font-size: 19px;
  color: var(--accent);
  overflow-wrap: anywhere;
}
.tools {
  margin: 24px 0 12px;
}
.tools h3 {
  margin: 0 auto 0 0;
}
.tools .el-input {
  width: 185px;
}
.el-pagination {
  justify-content: flex-end;
  margin-top: 12px;
}
</style>
