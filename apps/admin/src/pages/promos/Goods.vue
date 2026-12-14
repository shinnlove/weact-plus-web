<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Product } from '@weact/api'
import Pager from './Pager.vue'
import { stock, money } from './model'
const props = defineProps<{ goods: Product[]; readonly?: boolean }>()
const picked = defineModel<string[]>({ required: true })
const page = ref(1),
  keyword = ref(''),
  show = ref('')
const found = computed(() =>
  props.goods.filter((p) =>
    [p.code, p.name, p.category].join(' ').toLowerCase().includes(keyword.value.trim().toLowerCase()),
  ),
)
const list = computed(() => found.value.slice((page.value - 1) * 6, page.value * 6))
watch(keyword, () => (page.value = 1))
const selected = computed(() => new Set(picked.value))
const full = computed(() => list.value.length > 0 && list.value.every((p) => selected.value.has(p.id)))
function all() {
  if (full.value) picked.value = picked.value.filter((id) => !list.value.some((p) => p.id === id))
  else picked.value = Array.from(new Set([...picked.value, ...list.value.map((p) => p.id)]))
}
</script>
<template>
  <div class="control-bar">
    <input v-model="keyword" aria-label="搜索商品" type="search" placeholder="搜索货号、商品名或分类" />
    <template v-if="!readonly">
      <el-button :disabled="!list.length" @click="all">{{ full ? '取消本页' : '全选本页' }}</el-button>
      <el-button :disabled="!picked.length" @click="picked = []">取消选择</el-button>
      <span class="pm-chip">已选 {{ picked.length }} 件</span>
    </template>
  </div>
  <div class="table-wrap">
    <table class="pm-table">
      <thead>
        <tr>
          <th v-if="!readonly">选择</th>
          <th>商品 / 货号</th>
          <th>分类</th>
          <th>现价 / 原价</th>
          <th>库存</th>
          <th>操作</th>
        </tr>
      </thead>
      <tbody>
        <template v-for="item in list" :key="item.id">
          <tr>
            <td v-if="!readonly">
              <input
                type="checkbox"
                :aria-label="'选择' + item.name"
                :value="item.id"
                v-model="picked"
              />
            </td>
            <td>
              <div class="pm-inline">
                <img class="thumb" alt="" :src="item.image" />
                <div>
                  <b>{{ item.name }}</b><small>{{ item.code }}</small>
                </div>
              </div>
            </td>
            <td>{{ item.category }}</td>
            <td>
              {{ money(item.price)
              }}<small>{{ item.originalPrice ? money(item.originalPrice) : '—' }}</small>
            </td>
            <td>{{ stock(item) }} {{ item.unit }}</td>
            <td>
              <el-button link type="primary" @click="show = show === item.id ? '' : item.id">{{
                show === item.id ? '收起' : '查看详情'
              }}</el-button>
            </td>
          </tr>
          <tr v-if="show === item.id">
            <td colspan="6" class="pm-break">
              <div class="banner">
                <b>{{ item.name }}</b> · {{ item.active ? '已上架' : '未上架' }} ·
                {{ item.material || '未填材质' }} · {{ item.sex || '通用' }}
                <p>{{ item.description }}</p>
              </div>
              <div class="field-row">
                <span v-for="sku in item.skus" :key="sku.id" class="pm-chip"
                  >{{ sku.color }} {{ sku.size }} · 库存 {{ sku.stock }} · 售出 {{ sku.sold ?? 0 }}</span
                >
              </div>
            </td>
          </tr>
        </template>
      </tbody>
    </table>
  </div>
  <p class="pm-blank" v-if="!found.length">{{ keyword ? '没有匹配的商品' : '当前没有商品' }}</p>
  <Pager :total="found.length" :size="6" v-model="page" />
</template>
