<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Coffee, Pencil, Plus, RefreshCw, Search, Utensils } from '@lucide/vue'
import type { BranchCategory, BranchDish, BranchMenu, MerchantApi, Profile } from '@weact/api'
import { artwork } from '@weact/ui/cafeArt'
import { errorText } from './inventory'

const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const menu = ref<BranchMenu>()
const busy = ref(false)
const failure = ref('')
const formError = ref('')
const rootName = ref('')
const group = ref('')
const query = ref('')
const filter = ref('')
const types = ['食品', '饮料', '其他']
const categories = computed(() => menu.value?.categories ?? [])
const dishes = computed(() => menu.value?.dishes ?? [])
const categoryNames = computed(() => new Map(categories.value.map((c) => [c.categoryId, c])))
const byCategory = computed(() => {
  const counts = new Map<string, number>()
  for (const item of dishes.value) counts.set(item.categoryId, (counts.get(item.categoryId) ?? 0) + 1)
  return counts
})
const page = ref(1),
  pageSize = ref(10)
const visible = computed(() => {
  const term = query.value.trim().toLowerCase()
  return dishes.value.filter((item) => {
    if (group.value && group.value !== item.categoryId) return false
    const text = [item.name, categoryNames.value.get(item.categoryId)?.name, types[item.dishType] + '类']
    if (term && !text.some((value) => value?.toLowerCase().includes(term))) return false
    if (filter.value === 'soldOut') return item.soldOut
    if (filter.value === 'off') return !item.onShelf
    if (filter.value === 'on') return item.onShelf
    return true
  })
})
const currentPage = computed(() =>
  visible.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value),
)
watch([query, group, filter, pageSize], () => {
  page.value = 1
})
watch(visible, (list) => {
  page.value = Math.max(1, Math.min(page.value, Math.ceil(list.length / pageSize.value)))
})
const groupForm = ref<{ categoryId?: string; name: string; sort: string; enabled: boolean }>()
const dishForm = ref<{
  dishId?: string
  name: string
  categoryId: string
  dishType: number
  unitName: string
  price: string
  memberPrice: string
  imagePath: string
}>()
const coverPattern = /^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(png|jpg|jpeg|webp|gif)$/i
function cover(path: string | null) {
  return artwork(path)
}
const money = (price: number) => '¥' + Number(price).toFixed(2)
function close() {
  groupForm.value = undefined
  dishForm.value = undefined
  formError.value = ''
}
function addOrEditGroup(item?: BranchCategory) {
  close()
  groupForm.value = {
    categoryId: item?.categoryId,
    name: item?.name ?? '',
    sort: String(item?.sort ?? 0),
    enabled: item?.enabled ?? true,
  }
}
function addOrEditDish(item?: BranchDish) {
  close()
  dishForm.value = {
    dishId: item?.dishId,
    name: item?.name ?? '',
    categoryId: item?.categoryId ?? (group.value || categories.value[0]?.categoryId || ''),
    dishType: item?.dishType ?? 0,
    unitName: item?.unitName ?? '',
    price: item?.price == null ? '' : String(item.price),
    memberPrice: item?.memberPrice == null ? '' : String(item.memberPrice),
    // 编辑时留空保留企业上传的封面，门店表单只能另填站内静态图片。
    imagePath: item?.imagePath && coverPattern.test(item.imagePath) ? item.imagePath : '',
  }
}
async function reload() {
  failure.value = ''
  try {
    menu.value = await api.catering.read()
    if (group.value && !categoryNames.value.has(group.value)) group.value = ''
  } catch (e) {
    menu.value = undefined
    failure.value = errorText(e)
  }
}
async function refresh() {
  if (busy.value) return
  busy.value = true
  try {
    await reload()
  } finally {
    busy.value = false
  }
}
onMounted(refresh)
async function write(action: () => Promise<unknown>, message: string, after?: () => void) {
  if (busy.value) return
  busy.value = true
  formError.value = ''
  failure.value = ''
  try {
    await action()
    close()
    after?.()
    ElMessage.success(message)
    // 写响应只说明结果。从分店接口重新读取编号、顺序、供应与上下架状态。
    await reload()
  } catch (e) {
    if (groupForm.value || dishForm.value) formError.value = errorText(e)
    else failure.value = errorText(e)
  } finally {
    busy.value = false
  }
}
function openMenu() {
  const name = rootName.value.trim()
  if (!name || name.length > 50) {
    failure.value = '请填写不超过 50 个字符的菜单名'
    return
  }
  write(() => api.catering.open(name), '本店菜单已创建')
}
function saveGroup() {
  const form = groupForm.value
  if (!form) return
  const name = form.name.trim()
  if (!name || name.length > 50) {
    formError.value = '请填写不超过 50 个字符的分类名'
    return
  }
  const sort = Number(form.sort)
  if (!/^\d+$/.test(form.sort.trim()) || sort > 2147483647) {
    formError.value = '排序请填写非负整数'
    return
  }
  write(
    () => api.catering.category({ categoryId: form.categoryId, name, sort, enabled: form.enabled }),
    '分类已保存',
  )
}
function validAmount(amount: string) {
  return /^\d+(?:\.\d{1,2})?$/.test(amount) && Number(amount) <= 9999999.99
}
function saveDish() {
  const form = dishForm.value
  if (!form) return
  const name = form.name.trim(),
    unitName = form.unitName.trim(),
    price = form.price.trim(),
    memberPrice = form.memberPrice.trim() || '0',
    imagePath = form.imagePath.trim()
  if (!categoryNames.value.has(form.categoryId)) {
    formError.value = '请选择本店的菜品分类'
    return
  }
  if (!name || !unitName || name.length > 50 || unitName.length > 50) {
    formError.value = '请填写菜品名称和单位，各不超过 50 个字符'
    return
  }
  if (!validAmount(price) || Number(price) <= 0 || !validAmount(memberPrice)) {
    formError.value = '售价须大于 0，会员价不能为负。金额最高 9999999.99 元，最多两位小数'
    return
  }
  if (imagePath && (imagePath.length > 255 || !coverPattern.test(imagePath))) {
    formError.value = '请填写以 / 开头的站内静态图片路径，限 png、jpg、jpeg、webp、gif 格式'
    return
  }
  write(
    () =>
      api.catering.dish({
        dishId: form.dishId,
        categoryId: form.categoryId,
        dishType: form.dishType,
        name,
        unitName,
        price,
        memberPrice,
        imagePath,
      }),
    form.dishId ? '菜品资料已保存' : '菜品已新增，请核对后上架',
    () => {
      if (group.value) group.value = form.categoryId
      query.value = ''
      filter.value = ''
    },
  )
}
function shelf(row: BranchDish) {
  write(
    () => api.catering.shelf(row.dishId, !row.onShelf),
    row.name + (row.onShelf ? '已下架' : row.soldOut ? '已上架，仍为沽清状态' : '已上架'),
  )
}
function supply(row: BranchDish) {
  write(
    () => api.catering.supply(row.dishId, !row.soldOut),
    row.name + (!row.soldOut ? '已沽清' : row.onShelf ? '已恢复供应' : '已恢复供应，仍未上架'),
  )
}
</script>
<template>
  <div class="catering" :aria-busy="busy">
    <header class="page-head">
      <div>
        <h1>本店菜单</h1>
        <p>
          {{ menu?.branchName || profile.storeName
          }}<span v-if="menu?.rootName"> · {{ menu.rootName }}</span>
        </p>
      </div>
      <div class="tools">
        <el-button :disabled="busy" @click="refresh"><RefreshCw :size="15" />刷新菜单</el-button>
        <template v-if="menu?.rootNavId">
          <el-button :disabled="busy" @click="addOrEditGroup()"><Plus :size="15" />新增分类</el-button>
          <el-button type="primary" :disabled="busy || !categories.length" @click="addOrEditDish()"
            ><Plus :size="15" />新增菜品</el-button
          >
        </template>
      </div>
    </header>
    <p v-if="failure" role="alert" class="failure">{{ failure }}</p>
    <el-skeleton v-if="busy && !menu" class="panel opening" :rows="6" animated />
    <section class="panel opening" v-else-if="menu && !menu.rootNavId">
      <h2>创建本店菜单</h2>
      <p>先为本店的菜单命名，再添加分类和菜品。</p>
      <el-form @submit.prevent="openMenu" label-position="top">
        <el-form-item label="菜单名称" required
          ><el-input v-model="rootName" maxlength="50" show-word-limit
        /></el-form-item>
        <el-button type="primary" native-type="submit" :loading="busy">创建菜单</el-button>
      </el-form>
    </section>
    <div v-else-if="menu" class="menu-layout">
      <aside class="panel categories" aria-label="菜品分类">
        <h2>菜品分类</h2>
        <button type="button" class="choice" :aria-pressed="!group" @click="group = ''">
          <span>全部菜品</span><small>{{ dishes.length }}</small>
        </button>
        <div v-for="cat in categories" :key="cat.categoryId" class="category">
          <button
            type="button"
            class="choice"
            :aria-pressed="group === cat.categoryId"
            @click="group = cat.categoryId"
          >
            <span>{{ cat.name }}<em v-if="!cat.enabled">已停用</em></span
            ><small>{{ byCategory.get(cat.categoryId) ?? 0 }}</small>
          </button>
          <button
            type="button"
            class="plain"
            :aria-label="'编辑分类 ' + cat.name"
            :title="'编辑分类 ' + cat.name"
            :disabled="busy"
            @click="addOrEditGroup(cat)"
          >
            <Pencil :size="14" />
          </button>
        </div>
      </aside>
      <section class="panel list">
        <div class="filters">
          <h2>
            菜品列表 <small>{{ visible.length }}</small>
          </h2>
          <el-input
            v-model="query"
            clearable
            aria-label="搜索菜品"
            placeholder="菜品名称、类型或分类"
            :prefix-icon="Search"
          />
          <el-select v-model="filter" aria-label="筛选菜品状态">
            <el-option label="全部状态" value="" /><el-option label="已上架" value="on" /><el-option
              label="已下架"
              value="off"
            /><el-option label="已沽清" value="soldOut" />
          </el-select>
        </div>
        <el-table
          :data="currentPage"
          row-key="dishId"
          :empty-text="
            !categories.length
              ? '请先新增分类，再添加菜品'
              : !dishes.length
                ? '暂未添加菜品'
                : '未找到符合条件的菜品'
          "
        >
          <el-table-column label="菜品 / 分类" min-width="186"
            ><template #default="{ row }">
              <div class="name">
                <el-image
                  v-if="cover(row.imagePath)"
                  class="dish-icon"
                  :src="cover(row.imagePath)"
                  fit="cover"
                  :preview-src-list="[cover(row.imagePath)]"
                  preview-teleported
                  :alt="row.name + '封面'"
                  ><template #error><Utensils :size="20" /></template
                ></el-image>
                <span v-else class="dish-icon"
                  ><component :is="row.dishType === 1 ? Coffee : Utensils" :size="20"
                /></span>
                <div>
                  <strong>{{ row.name }}</strong>
                  <div class="meta">
                    {{ categoryNames.get(row.categoryId)?.name
                    }}<em v-if="!categoryNames.get(row.categoryId)?.enabled">已停用</em> ·
                    {{ types[row.dishType] }}
                  </div>
                </div>
              </div></template
            ></el-table-column
          >
          <el-table-column label="售价 / 单位" min-width="125"
            ><template #default="{ row }">
              <strong>{{ money(row.price) }}</strong> / {{ row.unitName }}
              <div class="meta">
                {{ row.memberPrice > 0 ? '会员 ' + money(row.memberPrice) : '会员同价' }}
              </div>
            </template></el-table-column
          >
          <el-table-column label="上架状态" width="96"
            ><template #default="{ row }"
              ><el-tag :type="row.onShelf ? 'success' : 'info'">{{
                row.onShelf ? '已上架' : '已下架'
              }}</el-tag></template
            ></el-table-column
          >
          <el-table-column label="供应状态" width="96"
            ><template #default="{ row }"
              ><el-tag :type="row.soldOut ? 'warning' : 'success'">{{
                row.soldOut ? '已沽清' : '供应中'
              }}</el-tag></template
            ></el-table-column
          >
          <el-table-column label="操作" width="187"
            ><template #default="{ row }">
              <el-button link type="primary" :disabled="busy" @click="addOrEditDish(row)"
                >编辑</el-button
              >
              <el-button link type="primary" :disabled="busy" @click="shelf(row)">{{
                row.onShelf ? '下架' : '上架'
              }}</el-button>
              <el-button link type="primary" :disabled="busy" @click="supply(row)">{{
                row.soldOut ? '恢复供应' : '沽清'
              }}</el-button>
            </template></el-table-column
          >
        </el-table>
        <el-pagination
          v-if="visible.length > 10"
          v-model:current-page="page"
          v-model:page-size="pageSize"
          :total="visible.length"
          :page-sizes="[10, 20, 30]"
          layout="sizes,prev,pager,next"
          :pager-count="5"
        />
        <p class="note">
          顾客只能看到已启用分类中上架且未沽清的菜品。恢复供应后，下架的菜品仍需手动上架。
        </p>
      </section>
    </div>

    <el-dialog
      :model-value="!!groupForm"
      :title="groupForm?.categoryId ? '编辑分类' : '新增分类'"
      width="min(420px,94vw)"
      :close-on-click-modal="false"
      :close-on-press-escape="!busy"
      :show-close="!busy"
      @close="close"
    >
      <el-form v-if="groupForm" label-position="top" @submit.prevent="saveGroup">
        <el-form-item label="分类名称" required
          ><el-input v-model="groupForm.name" maxlength="50" show-word-limit
        /></el-form-item>
        <el-form-item label="排序" required
          ><el-input v-model="groupForm.sort" inputmode="numeric" /><span class="hint"
            >从 0 开始，数值越小越靠前。</span
          ></el-form-item
        >
        <el-form-item label="启用分类"
          ><el-switch v-model="groupForm.enabled" aria-label="启用分类"
        /></el-form-item>
        <p v-if="!groupForm.enabled" class="hint">停用后，顾客将看不到该分类及其中所有菜品。</p>
        <p v-if="formError" class="failure" role="alert">{{ formError }}</p>
      </el-form>
      <template #footer
        ><el-button :disabled="busy" @click="close">取消</el-button
        ><el-button type="primary" :loading="busy" @click="saveGroup">保存分类</el-button></template
      >
    </el-dialog>

    <el-dialog
      :model-value="!!dishForm"
      :title="dishForm?.dishId ? '编辑菜品' : '新增菜品'"
      width="min(560px,94vw)"
      top="6vh"
      :close-on-click-modal="false"
      :close-on-press-escape="!busy"
      :show-close="!busy"
      @close="close"
    >
      <el-form v-if="dishForm" label-position="top" @submit.prevent="saveDish">
        <el-form-item label="菜品名称" required
          ><el-input v-model="dishForm.name" maxlength="50" show-word-limit
        /></el-form-item>
        <div class="pair">
          <el-form-item label="菜品分类" required
            ><el-select v-model="dishForm.categoryId"
              ><el-option
                v-for="c in categories"
                :key="c.categoryId"
                :label="c.name + (c.enabled ? '' : '（已停用）')"
                :value="c.categoryId" /></el-select
          ></el-form-item>
          <el-form-item label="菜品类型" required
            ><el-select v-model="dishForm.dishType"
              ><el-option
                v-for="(type, index) in types"
                :key="type"
                :value="index"
                :label="type" /></el-select
          ></el-form-item>
        </div>
        <el-form-item label="单位" required
          ><el-input v-model="dishForm.unitName" placeholder="杯、份、碗" maxlength="50"
        /></el-form-item>
        <div class="pair">
          <el-form-item label="售价（元）" required
            ><el-input v-model="dishForm.price" inputmode="decimal" placeholder="0.00"
          /></el-form-item>
          <el-form-item label="会员价（元）"
            ><el-input
              v-model="dishForm.memberPrice"
              inputmode="decimal"
              placeholder="留空或填 0 沿用售价"
          /></el-form-item>
        </div>
        <el-form-item label="封面路径"
          ><el-input v-model="dishForm.imagePath" maxlength="255" placeholder="/menu/dish.jpg" /><span
            class="hint"
            >仅支持站内静态图片，编辑时留空会保留原封面。</span
          ></el-form-item
        >
        <p class="hint">
          {{
            dishForm.dishId
              ? '修改资料不会改变上架和供应状态。'
              : '新菜品默认下架，保存后可在列表中上架。'
          }}
        </p>
        <p v-if="formError" class="failure" role="alert">{{ formError }}</p>
      </el-form>
      <template #footer
        ><el-button :disabled="busy" @click="close">取消</el-button
        ><el-button type="primary" :loading="busy" @click="saveDish">保存菜品</el-button></template
      >
    </el-dialog>
  </div>
</template>
<style scoped>
h2 {
  font-size: 16px;
  font-weight: 600;
}
.tools,
.filters,
.name,
.category,
.choice {
  display: flex;
  align-items: center;
}
.tools,
.filters {
  gap: 10px;
  flex-wrap: wrap;
}
.tools .el-button {
  margin: 0;
}
.menu-layout {
  display: grid;
  grid-template-columns: minmax(170px, 19%) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}
.categories {
  padding: 12px;
}
.categories h2 {
  padding: 9px 10px 16px;
}
.category {
  gap: 4px;
  margin-top: 6px;
}
.choice {
  flex: 1;
  border: 0;
  background: transparent;
  justify-content: space-between;
  gap: 5px;
  padding: 12px 10px;
  border-radius: 7px;
  font-size: 14px;
  color: #43536a;
  min-width: 0;
  text-align: left;
  overflow-wrap: anywhere;
}
.categories > .choice {
  width: 100%;
}
.choice:hover {
  background: #f5f8fa;
}
.choice[aria-pressed='true'] {
  color: var(--shade);
  background: var(--soft);
  font-weight: 600;
}
.choice small,
h2 small {
  font-size: 12px;
  color: #64748b;
  font-weight: 400;
}
.category .plain {
  color: #73839b;
  padding: 7px;
}
.filters {
  padding: 18px;
}
.filters h2 {
  margin-right: auto;
}
.filters .el-input {
  max-width: 220px;
}
.filters .el-select {
  width: 122px;
}
.name {
  gap: 12px;
}
.list .el-pagination {
  padding: 16px 16px 0;
  justify-content: flex-end;
  flex-wrap: wrap;
  row-gap: 8px;
}
.name strong {
  overflow-wrap: anywhere;
}
.dish-icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  border-radius: 10px;
  background: var(--soft);
  color: var(--shade);
}
.meta,
.hint,
.opening p,
.note {
  font-size: 13px;
  color: #65748b;
  line-height: 1.6;
}
.hint {
  margin-top: 4px;
}
.note {
  padding: 15px 18px;
}
strong {
  font-weight: 600;
}
em {
  font-size: 12px;
  color: #ad581b;
  font-style: normal;
  margin-left: 5px;
}
.list :deep(.el-table .el-table__cell) {
  padding: 14px 0;
}
.failure {
  color: #a63426;
  padding: 10px 13px;
  background: #fff2f0;
  font-size: 13px;
  line-height: 1.6;
  margin: 10px 0;
  border-radius: 6px;
}
.pair {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 14px;
}
.opening {
  padding: 28px;
}
.opening p {
  margin: 8px 0 20px;
}
.opening .el-form {
  max-width: 420px;
}
@media (max-width: 1020px) {
  .menu-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .categories {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .categories h2 {
    padding: 0 8px;
  }
  .categories > .choice {
    width: auto;
    flex: none;
  }
  .category {
    margin: 0;
  }
  .choice {
    gap: 10px;
    padding: 10px;
  }
  .filters {
    padding: 14px;
  }
}
@media (max-width: 610px) {
  .filters h2 {
    width: 100%;
  }
  .filters .el-input {
    flex: 1;
    max-width: none;
    min-width: 110px;
  }
  .tools {
    gap: 5px;
  }
  .tools .el-button {
    padding: 8px;
  }
  .pair {
    gap: 8px;
  }
  .categories h2 {
    width: 100%;
    margin: 4px 0;
  }
  .opening {
    padding: 18px;
  }
}
</style>
