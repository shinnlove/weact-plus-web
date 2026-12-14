<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Product, ProductInput, ExchangeRule } from '@weact/api'

const props = defineProps<{ canExchange: boolean; product?: Product }>()
const delivery = ref(props.product?.delivery ?? 'both')
const postage = ref(props.product?.postage ?? 'free')
const pickUp = computed(() => delivery.value === 'pickup')
watch(pickUp, (value) => {
  if (value) postage.value = 'free'
})

const commissionType = ref(props.product?.commission?.type ?? 'none')
const amount = ref(props.product?.commission?.value ? String(props.product.commission.value) : '')
watch(commissionType, (type) => {
  amount.value = type === props.product?.commission?.type ? String(props.product.commission.value) : ''
})
const reward = ref(!!props.product?.rewardPoints)
const points = ref(props.product?.rewardPoints ? String(props.product.rewardPoints) : '')
const exchange = ref(!!props.product?.exchangeEnabled)
const levels = ([1, 2, 3] as const).map((level) => {
  const rule = props.product?.exchangeRules?.find((r) => r.level === level)
  return { level, enabled: !!rule?.enabled, points: rule?.points ? String(rule.points) : '' }
})
const rules = ref(levels)
function pointValue(raw: string, label: string, exchange = false) {
  const max = exchange ? 999999999 : 999999
  if (!/^\d+$/.test(raw.trim()) || Number(raw) <= 0 || Number(raw) > max)
    throw new Error(label + '须为 1 到 ' + max + ' 之间的整数')
  return Number(raw)
}

function read(
  price: number,
): Pick<
  ProductInput,
  'postage' | 'delivery' | 'commission' | 'rewardPoints' | 'exchangeEnabled' | 'exchangeRules'
> {
  const type = commissionType.value
  const value = type === 'none' ? 0 : Number(amount.value)
  if (type !== 'none') {
    const max = type === 'percent' ? 100 : price
    if (!/^\d+(?:\.\d{1,2})?$/.test(amount.value.trim()) || value <= 0 || value > max) {
      throw new Error(
        type === 'percent'
          ? '导购提成比例须在 0.01% 到 100% 之间，最多两位小数'
          : '固定提成须大于 0 且不超过零售价，最多两位小数',
      )
    }
  }
  const rewardPoints = reward.value ? pointValue(points.value, '购买返分') : 0
  if (exchange.value && !rules.value.some((r) => r.enabled))
    throw new Error('开启积分换购后，至少选择一个会员等级')
  const exchangeRules: ExchangeRule[] = rules.value.map((row) => {
    const enabled = exchange.value && row.enabled
    return {
      level: row.level,
      enabled,
      points: enabled ? pointValue(row.points, row.level + ' 级会员换购积分', true) : 0,
    }
  })
  return {
    delivery: delivery.value,
    postage: pickUp.value ? 'free' : postage.value,
    commission: { type, value },
    rewardPoints,
    exchangeEnabled: exchange.value,
    exchangeRules,
  }
}
defineExpose({ read })
</script>

<template>
  <section class="rules">
    <h3>配送与邮费</h3>
    <div class="shipping">
      <el-form-item label="配送方式">
        <el-select v-model="delivery" aria-label="配送方式">
          <el-option value="both" label="快递或到店自提" />
          <el-option value="pickup" label="仅到店自提" />
        </el-select>
      </el-form-item>
      <el-form-item label="邮费规则">
        <el-select v-model="postage" aria-label="邮费规则" :disabled="pickUp">
          <el-option value="free" label="免邮" />
          <el-option value="template" label="使用邮费模板" />
        </el-select>
      </el-form-item>
    </div>
    <p v-if="pickUp">仅限自提的商品不收取邮费。</p>
    <p v-else-if="postage === 'template'">
      按收件省份和模板商品总重量计算快递费用，运费以结算试算为准。到店自提免邮。
    </p>
    <h3>导购与会员</h3>
    <div class="row">
      <strong>导购提成</strong>
      <div class="commission">
        <el-select v-model="commissionType" aria-label="导购提成">
          <el-option value="none" label="不提成" />
          <el-option value="percent" label="按百分比" />
          <el-option value="fixed" label="固定金额" />
        </el-select>
        <el-input
          v-if="commissionType !== 'none'"
          v-model="amount"
          aria-label="提成数值"
          inputmode="decimal"
          :placeholder="commissionType === 'percent' ? '提成比例' : '提成金额'"
        >
          <template #append>{{ commissionType === 'percent' ? '%' : '元' }}</template>
        </el-input>
      </div>
    </div>
    <div class="row">
      <strong>购买返分</strong>
      <el-switch aria-label="购买返分" v-model="reward" />
      <el-input
        v-if="reward"
        class="reward"
        v-model="points"
        inputmode="numeric"
        aria-label="返还积分"
        placeholder="返还积分"
      >
        <template #append>分</template>
      </el-input>
    </div>
    <div v-if="canExchange" class="row">
      <strong>积分换购</strong>
      <el-switch aria-label="积分换购" v-model="exchange" />
      <p v-if="exchange">按会员等级选择可换购人群，并填写各等级所需积分。</p>
    </div>
    <div v-if="canExchange && exchange" class="levels">
      <div v-for="rule in rules" :key="rule.level">
        <el-checkbox v-model="rule.enabled">{{ rule.level }} 级会员</el-checkbox>
        <el-input
          v-model="rule.points"
          :disabled="!rule.enabled"
          inputmode="numeric"
          :aria-label="rule.level + ' 级换购积分'"
          placeholder="所需积分"
        >
          <template #append>分</template>
        </el-input>
      </div>
    </div>
  </section>
</template>

<style scoped>
.rules h3 {
  margin: 0 0 16px;
  font-size: 16px;
  color: var(--el-text-color-primary);
}
.rules h3:not(:first-child) {
  margin: 22px 0 2px;
  padding-top: 18px;
  border-top: 1px solid var(--el-border-color-lighter);
}
.shipping,
.levels {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.shipping .el-form-item {
  margin-bottom: 5px;
}
.rules p {
  margin: 5px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.5;
}
.row,
.commission {
  display: flex;
  gap: 12px;
  align-items: center;
  flex-wrap: wrap;
}
.row {
  padding: 11px 0;
}
.row strong {
  width: 85px;
  font-weight: 500;
}
.commission {
  flex: 1;
}
.commission .el-select,
.commission .el-input,
.reward {
  width: 178px;
}
.levels {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.levels > div {
  padding: 10px 14px 15px;
  border-radius: 8px;
  background: var(--el-fill-color-light);
}
.levels :deep(.el-input-group__append) {
  padding-inline: 12px;
}
@media (max-width: 550px) {
  .shipping,
  .levels {
    grid-template-columns: 1fr;
  }
  .commission .el-select,
  .commission .el-input {
    width: 100%;
  }
  .row {
    gap: 8px;
  }
  .reward {
    width: 138px;
  }
}
</style>
