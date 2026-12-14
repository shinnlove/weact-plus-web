<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessageBox } from 'element-plus'
import { Plus, Trash2 } from '@lucide/vue'
import type { Product, ProductKind, ProductInput, Sku } from '@weact/api'

const props = defineProps<{ product?: Product; kind: ProductKind; unit: string }>()
let key = 0
function makeRow(sku?: Sku, order = 1) {
  return {
    key: ++key,
    id: sku?.id,
    color: sku?.color ?? '',
    size: sku?.size ?? '',
    barcode: sku?.barcode ?? '',
    order: String(sku?.sortOrder ?? order),
    stock: String(sku?.stock ?? 0),
    sold: sku?.sold ?? 0,
    transit: sku?.transit ?? 0,
  }
}
const rows = ref(props.product?.skus.map((s, i) => makeRow(s, i + 1)) ?? [makeRow()])
const totalStock = computed(() =>
  rows.value.reduce((n, s) => n + (/^\d{1,6}$/.test(s.stock.trim()) || s.id ? Number(s.stock) : 0), 0),
)
const totalSold = computed(() => rows.value.reduce((n, s) => n + s.sold, 0))
const removed = computed(
  () => props.product?.skus.filter((s) => !rows.value.some((r) => r.id === s.id)) ?? [],
)
function add() {
  if (rows.value.length >= 500) return
  const max = rows.value.reduce((n, row) => Math.max(n, Number(row.order) || 0), 0)
  rows.value.push(makeRow(undefined, Math.min(max + 1, 999999)))
}
function locked(row: ReturnType<typeof makeRow>) {
  return !!row.id && !!(row.sold || row.transit || Number(row.stock))
}
async function remove(index: number) {
  const row = rows.value[index]
  if (rows.value.length < 2 || locked(row)) return
  if (row.id) {
    try {
      await ElMessageBox.confirm(
        '确认移除「' + row.color + ' / ' + row.size + '」？保存时将核对所有仓库与历史单据。',
        '删除规格',
        { type: 'warning', confirmButtonText: '确认移除', cancelButtonText: '取消' },
      )
    } catch {
      return
    }
  }
  rows.value.splice(index, 1)
}
function read() {
  const keys = new Set<string>()
  const skus: ProductInput['skus'] = rows.value.map((row, i) => {
    const color = props.kind === 'general' ? '默认' : row.color.trim()
    const size = row.size.trim()
    const prefix = '第 ' + (i + 1) + ' 行规格'
    if (!color || !size)
      throw new Error(prefix + (props.kind === 'general' ? '缺少规格名称' : '缺少颜色或尺码'))
    if (!/^\d+$/.test(row.stock.trim()) || !Number.isSafeInteger(Number(row.stock)))
      throw new Error(prefix + '的库存必须为非负整数')
    if (!row.id && Number(row.stock) > 999999) throw new Error(prefix + '初始库存最多为 999999')
    if (!/^\d{0,6}$/.test(row.order.trim()))
      throw new Error(prefix + '的排序须为 0 到 999999 之间的整数')
    const token = JSON.stringify([color.toUpperCase(), size.toUpperCase()])
    if (keys.has(token)) throw new Error(prefix + '与已有规格重复，请检查规格名称或颜色和尺码')
    keys.add(token)
    return {
      id: row.id,
      color,
      size,
      stock: Number(row.stock),
      sortOrder: Number(row.order),
      barcode: row.barcode.trim(),
    }
  })
  const removedSkuIds = removed.value.map((s) => s.id)
  return {
    skus: skus.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    ...(removedSkuIds.length ? { removedSkuIds } : {}),
  }
}
defineExpose({ read })
</script>

<template>
  <section class="skus">
    <header>
      <h3>规格与库存</h3>
      <el-button link type="primary" :disabled="rows.length >= 500" @click="add"
        ><Plus :size="16" />添加规格</el-button
      >
    </header>
    <p v-if="product">
      已有规格可改排序和条形码。库存、在途、已售均为零且无单据关联，才可删除。库存增量请通过入库登记。
    </p>
    <p v-else>新增规格可填写初始库存，保存后按排序值从小到大展示。</p>
    <p v-if="rows.length >= 500" role="alert">每款最多 500 项规格。</p>
    <div class="grid-scroll">
      <div class="grid labels">
        <span>颜色</span><span>{{ kind === 'general' ? '规格' : '尺码' }}</span
        ><span>排序</span> <span>云库可用</span><span>已售</span><span>条形码</span>
      </div>
      <div v-for="(sku, i) in rows" :key="sku.key" class="grid">
        <el-input
          v-if="kind === 'general'"
          model-value="默认"
          disabled
          :aria-label="'规格 ' + (i + 1) + ' 颜色'"
        />
        <el-input
          v-else
          v-model="sku.color"
          :disabled="!!sku.id"
          :maxlength="50"
          placeholder="颜色"
          :aria-label="'规格 ' + (i + 1) + ' 颜色'"
        />
        <el-input
          v-model="sku.size"
          :disabled="!!sku.id"
          :maxlength="50"
          :placeholder="kind === 'general' ? '规格名称' : '尺码'"
          :aria-label="'规格 ' + (i + 1) + (kind === 'general' ? ' 名称' : ' 尺码')"
        />
        <el-input
          v-model="sku.order"
          inputmode="numeric"
          placeholder="0"
          :aria-label="'规格 ' + (i + 1) + ' 排序'"
        />
        <el-input
          v-model="sku.stock"
          inputmode="numeric"
          :disabled="!!sku.id"
          :aria-label="'规格 ' + (i + 1) + ' 库存'"
        />
        <span>{{ sku.sold }}</span>
        <el-input
          v-model="sku.barcode"
          :maxlength="50"
          placeholder="选填"
          :aria-label="'规格 ' + (i + 1) + ' 条形码'"
        />
        <el-button
          :disabled="rows.length === 1 || locked(sku)"
          link
          type="danger"
          :aria-label="'删除规格 ' + (i + 1)"
          @click="remove(i)"
          ><Trash2 :size="16"
        /></el-button>
      </div>
    </div>
    <div v-if="removed.length" class="pending">
      待删除
      <el-button
        v-for="sku in removed"
        :key="sku.id"
        link
        type="primary"
        @click="rows.push(makeRow(sku))"
        >撤销删除 {{ sku.color }} / {{ sku.size }}</el-button
      >
    </div>
    <footer>
      共 {{ rows.length }} 个规格
      <span
        >云库可用 <b>{{ totalStock.toLocaleString() }}</b> {{ unit || '件' }}</span
      >
      <span
        >已售 <b>{{ totalSold.toLocaleString() }}</b> {{ unit || '件' }}</span
      >
    </footer>
  </section>
</template>

<style scoped>
.skus header,
footer,
.pending {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.skus header {
  justify-content: space-between;
}
h3 {
  font-size: 16px;
  margin: 0;
  color: var(--el-text-color-primary);
}
p,
.labels,
.pending {
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.6;
}
p {
  margin: 7px 0 14px;
}
.grid-scroll {
  overflow: auto;
}
.grid {
  display: grid;
  grid-template-columns: 1fr 1fr 0.75fr 0.92fr 0.48fr 1.42fr 24px;
  gap: 9px;
  min-width: 550px;
  align-items: center;
  margin-bottom: 10px;
}
.labels {
  margin-bottom: 7px;
}
footer {
  padding: 10px 14px;
  background: var(--el-fill-color-light);
  border-radius: 7px;
  margin-top: 5px;
}
footer b {
  color: var(--el-color-primary);
}
</style>
