<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { MerchantApi, Product, ProductDistribution } from '@weact/api'
import { failureText } from '@weact/ui/OrderList'

const props = defineProps<{ api: MerchantApi; items: Product[] }>()
const emit = defineEmits<{ close: []; saved: [changes: Product[]] }>()
const results = ref<ProductDistribution[]>([])
const active = ref(0)
const query = ref('')
const selected = ref<string[]>([])
const busy = ref(false)
const error = ref('')
const openOnly = ref(false)
const record = computed(() => results.value[active.value])
const branches = computed(() => record.value?.branches ?? [])
const shown = computed(() =>
  branches.value.filter(
    (b) => b.subbranch_name.includes(query.value.trim()) && (!openOnly.value || b.distribution_enabled),
  ),
)
const original = (i: number) =>
  results.value[i].branches.filter((b) => b.distribution_enabled === 1).map((b) => b.subbranch_id)
const revoked = computed(
  () => results.value.flatMap((_, i) => original(i).filter((id) => !selected.value.includes(id))).length,
)
const closed = (id: string) =>
  results.value.some((res) =>
    res.branches.some((b) => b.subbranch_id === id && b.closed_status !== 0 && !b.distribution_enabled),
  )
function reset() {
  selected.value = [...new Set(results.value.flatMap((_, i) => original(i)))]
  query.value = ''
  openOnly.value = false
}
async function load() {
  busy.value = true
  error.value = ''
  try {
    results.value = await Promise.all(props.items.map((p) => props.api.distribution.read(p.id)))
    reset()
  } catch (e) {
    error.value = failureText(e)
  } finally {
    busy.value = false
  }
}
onMounted(load)
function selectAll() {
  selected.value = [
    ...new Set([
      ...selected.value,
      ...shown.value.filter((b) => !closed(b.subbranch_id)).map((b) => b.subbranch_id),
    ]),
  ]
}
async function submit() {
  if (busy.value || !branches.value.length) return
  busy.value = true
  error.value = ''
  if (revoked.value || props.items.length > 1) {
    try {
      await ElMessageBox.confirm(
        '本次将 ' +
          props.items.length +
          ' 款商品统一授权给 ' +
          selected.value.length +
          ' 家门店，撤回 ' +
          revoked.value +
          ' 项原授权。各仓库存不变。',
        '确认销售资格',
        { confirmButtonText: '确认授权', cancelButtonText: '返回核对', type: 'warning' },
      )
    } catch {
      busy.value = false
      return
    }
  }
  try {
    await props.api.distribution.save(
      props.items.map((p) => p.id),
      selected.value,
    )
    ElMessage.success('已更新分店销售授权')
    emit(
      'saved',
      props.items.map((p) => ({ ...p, authorizedStoreIds: [...selected.value] })),
    )
  } catch (e) {
    error.value = failureText(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <el-dialog
    :model-value="true"
    :title="items.length > 1 ? '批量授权分店' : '授权分店'"
    width="min(680px,94vw)"
    :show-close="!busy"
    :close-on-click-modal="false"
    :close-on-press-escape="!busy"
    @close="emit('close')"
  >
    <div v-loading="busy">
      <el-select v-if="items.length > 1" v-model="active" aria-label="核对商品库存"
        ><el-option v-for="(p, i) in items" :key="p.id" :label="p.code + ' · ' + p.name" :value="i"
      /></el-select>
      <strong v-else>{{ items[0].name }} · {{ items[0].code }}</strong>
      <p v-if="items.length > 1">
        上方切换商品只用于核对。初始勾选为各款已授权分店的并集，保存后
        {{ items.length }} 款商品使用同一份授权名单。
      </p>
      <p>授权只改变销售资格，库存分拨需另行提交。撤回后仍保留原仓位，方便收货与退单。</p>
      <div class="tools">
        <el-input v-model="query" placeholder="搜索分店名称" clearable />
        <el-checkbox v-model="openOnly">仅原已授权</el-checkbox>
        <el-button link type="primary" :disabled="busy" @click="selectAll">全选当前</el-button>
        <el-button link :disabled="busy" @click="reset">重置</el-button>
      </div>
      <el-checkbox-group v-model="selected" :disabled="busy" aria-label="允许销售的分店">
        <div v-for="branch in shown" :key="branch.subbranch_id" class="branch">
          <el-checkbox
            :value="branch.subbranch_id"
            :disabled="closed(branch.subbranch_id) && !selected.includes(branch.subbranch_id)"
            >{{ branch.subbranch_name }}</el-checkbox
          >
          <span
            ><small>{{
              branch.closed_status
                ? '停业'
                : !branch.distribution_enabled
                  ? '未授权'
                  : branch.on_shelf
                    ? '已上架'
                    : '已下架'
            }}</small>
            · 可用 {{ branch.current_storage }} 件</span
          >
          <details v-if="branch.sub_pro_id">
            <summary>规格库存</summary>
            <div
              v-for="sku in record.branch_sku.filter((s) => s.subbranch_id === branch.subbranch_id)"
              :key="sku.sub_sku_id"
            >
              {{ sku.sku_color }} / {{ sku.sku_size }} · 分店 {{ sku.available }} 件 · 总店
              {{ record.head_sku.find((s) => s.sizecolor_id === sku.sizecolor_id)?.available ?? '—' }} 件
            </div>
          </details>
        </div>
      </el-checkbox-group>
      <el-empty v-if="!shown.length && !busy && !error" description="没有匹配的分店" :image-size="60" />
      <el-alert v-if="error" :title="error" type="error" :closable="false"
        ><el-button link type="primary" @click="load">重新读取授权</el-button></el-alert
      >
    </div>
    <template #footer>
      <span class="count">已选 {{ selected.length }} 家</span>
      <el-button :disabled="busy" @click="emit('close')">取消</el-button>
      <el-button type="primary" :disabled="!branches.length" :loading="busy" @click="submit"
        >保存授权</el-button
      >
    </template>
  </el-dialog>
</template>
<style scoped>
p {
  line-height: 1.7;
  margin: 10px 0 14px;
  color: var(--el-text-color-secondary);
}
.tools,
.branch {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 14px;
}
.tools .el-input {
  max-width: 225px;
}
.el-checkbox-group {
  max-height: 38vh;
  overflow: auto;
  margin: 12px 0;
}
.branch {
  justify-content: space-between;
  padding: 8px 10px;
  border-top: 1px solid var(--el-border-color-light);
  font-size: 14px;
}
.branch small {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
details {
  flex: 1 0 100%;
  padding-left: 24px;
  font-size: 13px;
  line-height: 1.9;
}
summary {
  cursor: pointer;
  color: var(--el-color-primary);
}
.count {
  margin-right: 14px;
  font-size: 13px;
}
</style>
