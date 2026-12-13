<script setup lang="ts">
import type { Product } from '@weact/api'
import { computed } from 'vue'
const props = defineProps<{ product: Product }>()
const commission = computed(() => {
  const rule = props.product.commission
  if (rule?.type === 'percent') return '按比例 ' + rule.value + '%'
  if (rule?.type === 'fixed') return '固定金额 ' + rule.value + ' 元'
  return '不提成'
})
</script>

<template>
  <section>
    <h3>配送与权益</h3>
    <dl class="policy">
      <div>
        <dt>配送方式</dt>
        <dd>{{ product.delivery === 'pickup' ? '仅到店自提' : '快递或到店自提' }}</dd>
      </div>
      <div>
        <dt>邮费规则</dt>
        <dd>{{ product.postage === 'template' ? '使用邮费模板' : '免邮' }}</dd>
      </div>
      <div>
        <dt>导购提成</dt>
        <dd>{{ commission }}</dd>
      </div>
      <div>
        <dt>购买返分</dt>
        <dd>{{ product.rewardPoints ? product.rewardPoints + ' 分' : '不返分' }}</dd>
      </div>
      <div class="exchange">
        <dt>积分换购</dt>
        <dd v-if="product.exchangeEnabled">
          <span v-for="rule in product.exchangeRules" :key="rule.level"
            >{{ rule.level }} 级会员 · {{ rule.enabled ? rule.points + ' 分' : '未开启' }}</span
          >
        </dd>
        <dd v-else>未开启</dd>
      </div>
    </dl>
    <template v-if="product.content?.length">
      <h3>图文详情</h3>
      <div class="content">
        <template v-for="(block, i) in product.content" :key="i">
          <el-image
            v-if="block.type === 'image'"
            :src="block.value"
            :alt="'图文配图 ' + (i + 1)"
            :preview-src-list="[block.value]"
            preview-teleported
          />
          <h4 v-else-if="block.type === 'heading'">{{ block.value }}</h4>
          <p v-else>{{ block.value }}</p>
        </template>
      </div>
    </template>
  </section>
</template>

<style scoped>
h3 {
  margin: 22px 0 12px;
  color: var(--el-text-color-primary);
  font-size: 15px;
}
.policy {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px 20px;
  padding: 16px;
  background: var(--el-fill-color-light);
  border-radius: 9px;
}
.policy div,
.exchange dd {
  display: flex;
  gap: 8px 14px;
  flex-wrap: wrap;
}
.policy dt {
  color: var(--el-text-color-secondary);
}
.policy dd {
  margin: 0;
}
.exchange {
  grid-column: 1/-1;
}
.content {
  overflow-wrap: anywhere;
}
.content > * {
  margin: 10px 0;
}
.content p {
  white-space: pre-wrap;
  line-height: 1.75;
}
.content h4 {
  font-size: 16px;
  color: var(--el-text-color-primary);
}
.content .el-image {
  width: min(440px, 100%);
  display: block;
  border-radius: 8px;
}
@media (max-width: 510px) {
  .policy {
    grid-template-columns: 1fr;
  }
}
</style>
