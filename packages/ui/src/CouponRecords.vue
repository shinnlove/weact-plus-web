<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Search } from '@lucide/vue'
import type { CouponRecord, Store } from '@weact/api'
import { orderCurrency, orderTime } from './OrderList'

const props = defineProps<{ rows: CouponRecord[]; stores?: Pick<Store, 'id' | 'name'>[] }>()
const keyword = ref('')
const channel = ref('')
const period = ref<string[] | null>(null)
const page = ref(1)
const size = 8
const store = (id: string) =>
  props.stores?.find((item) => item.id === id)?.name ?? (id === 'online' ? '线上云总店' : id)
const matches = computed(() => {
  const query = keyword.value.trim().toLowerCase()
  return props.rows.filter((row) => {
    if (channel.value && row.channel !== channel.value) return false
    if (period.value?.length === 2) {
      const day = orderTime(row.usedAt).slice(0, 10)
      if (day < period.value[0] || day > period.value[1]) return false
    }
    return [
      row.id,
      row.name,
      row.serialSuffix,
      row.customerId,
      row.operator,
      row.orderId,
      row.productName,
      row.remark,
      store(row.storeId),
    ].some((value) => value?.toLowerCase().includes(query))
  })
})
const visible = computed(() => matches.value.slice((page.value - 1) * size, page.value * size))
const total = computed(() =>
  matches.value.some((row) => row.amount === undefined)
    ? undefined
    : matches.value.reduce((sum, row) => sum + Math.round((row.amount ?? 0) * 100), 0) / 100,
)
watch([keyword, channel, period, () => props.rows], () => (page.value = 1))
function reset() {
  keyword.value = channel.value = ''
  period.value = null
}
</script>
<template>
  <section class="records" aria-label="核销记录">
    <div class="heading">
      <h2>核销记录</h2>
      <span
        >共 {{ matches.length }} 笔<template v-if="total !== undefined"
          >　累计抵扣 <b>{{ orderCurrency(total) }}</b></template
        ><template v-else>　部分记录未提供抵扣金额</template></span
      >
    </div>
    <div class="filters">
      <el-input
        v-model="keyword"
        aria-label="搜索核销记录"
        placeholder="券名、券号尾号、会员、单号或备注"
        :prefix-icon="Search"
        clearable
      />
      <el-select v-model="channel" aria-label="核销渠道" placeholder="全部渠道" clearable>
        <el-option label="门店核销" value="offline" />
        <el-option label="商城支付" value="online" />
      </el-select>
      <el-date-picker
        v-model="period"
        type="daterange"
        value-format="YYYY-MM-DD"
        start-placeholder="核销起始日"
        end-placeholder="结束日"
        range-separator="至"
      />
      <el-button @click="reset">重置</el-button>
    </div>
    <el-table
      :data="visible"
      row-key="id"
      :empty-text="rows.length ? '没有符合条件的核销记录' : '暂无核销记录'"
    >
      <el-table-column label="优惠券 / 券编号" min-width="168">
        <template #default="{ row }"
          >{{ row.name
          }}<small v-if="row.serialSuffix"
            >券号尾号 {{ row.serialSuffix }} · {{ row.customerId }}
            {{ row.pri === 1 ? '正价' : row.pri === 0 ? '折扣价' : '' }}</small
          ><small>{{ row.id }}</small></template
        >
      </el-table-column>
      <el-table-column label="渠道 / 经办人" min-width="110">
        <template #default="{ row }"
          >{{ row.channel === 'offline' ? '门店核销' : '商城支付'
          }}<small>{{ row.operator }}</small></template
        >
      </el-table-column>
      <el-table-column v-if="stores" label="核销门店" min-width="112">
        <template #default="{ row }">{{ store(row.storeId) }}</template>
      </el-table-column>
      <el-table-column label="抵扣金额" min-width="105" align="right">
        <template #default="{ row }"
          ><b>{{ row.amount === undefined ? '—' : orderCurrency(row.amount) }}</b></template
        >
      </el-table-column>
      <el-table-column label="核销时间" min-width="155">
        <template #default="{ row }">{{ orderTime(row.usedAt) }}</template>
      </el-table-column>
      <el-table-column label="商品 / 订单编号" min-width="134">
        <template #default="{ row }"
          >{{ row.productName ? row.productName + ' × ' + row.quantity : row.orderId || '—'
          }}<small v-if="row.remark">{{ row.remark }}</small></template
        >
      </el-table-column>
    </el-table>
    <el-pagination
      v-if="matches.length > size"
      v-model:current-page="page"
      :page-size="size"
      :total="matches.length"
      layout="prev, pager, next"
      :pager-count="5"
    />
  </section>
</template>
<style scoped>
.records {
  container-type: inline-size;
}
.heading,
.filters {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 16px;
}
.heading {
  justify-content: space-between;
  color: #64748b;
  font-size: 13px;
}
h2 {
  color: #19263b;
  font-size: 16px;
}
b {
  color: var(--accent);
  font-weight: 600;
}
.filters .el-input {
  flex: 1;
  min-width: 194px;
}
.filters .el-select {
  width: 128px;
}
.filters :deep(.el-date-editor) {
  flex: 0 1 260px;
  max-width: 100%;
}
small {
  display: block;
  color: #66758b;
  font-size: 12px;
  overflow-wrap: anywhere;
}
.el-pagination {
  justify-content: flex-end;
  margin-top: 16px;
}
@container (max-width: 680px) {
  .filters .el-input {
    flex-basis: 100%;
  }
  .filters .el-select {
    flex: 1;
    min-width: 120px;
  }
  .filters :deep(.el-date-editor) {
    flex: 1 1 225px;
  }
}
</style>
