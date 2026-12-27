<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { ElMessageBox, ElMessage } from 'element-plus'
import { Plus, Search } from '@lucide/vue'
import type { MerchantApi, Profile, DishForm, ManagedDish, DishAction } from '@weact/api'
import LocalPhoto from '@weact/ui/LocalPhoto.vue'
const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const client = props.api.catering.merchant
const demo = __WEACT_BACKEND__ !== 'api'
const units = ['份', '杯', '个', '碗', '支', '斤', '升', '扎', '瓶'],
  levels = ['不辣', '微辣', '中辣', '重辣', '麻辣']
const list = ref<ManagedDish[]>([]),
  chosen = ref<ManagedDish[]>([]),
  total = ref(0),
  page = ref(1),
  term = ref(''),
  keyword = ref(''),
  busy = ref(false),
  error = ref('')
const categories = ref<{ nav_id: string; nav_name: string }[]>([])
const file = ref<File>()
function resetPhoto() {
  if (file.value) URL.revokeObjectURL(photo.value)
  file.value = undefined
  photo.value = ''
}
onBeforeUnmount(resetPhoto)
function selectPhoto(event: Event) {
  const input = event.target as HTMLInputElement
  const value = input.files?.[0]
  input.value = ''
  if (!value) return
  if (!['image/png', 'image/jpeg'].includes(value.type) || !value.size || value.size > 1500000)
    return void (invalid.value = '请选择不超过 1.5 MB 的 PNG 或 JPEG 图片')
  invalid.value = ''
  resetPhoto()
  file.value = value
  photo.value = URL.createObjectURL(value)
}
const editing = ref(false),
  id = ref(''),
  photo = ref(''),
  invalid = ref('')
function initial(): DishForm {
  return {
    cna: '',
    cun: '',
    cuu: '0',
    una: '份',
    cct: '0',
    cpr: '',
    mpr: '',
    brd: '',
    des: '',
    crl: '0',
    chl: '-1',
    checked: '0',
    mip: '',
    mii: '',
  }
}
const form = ref(initial())
function nav(key: string) {
  return categories.value.find((x) => x.nav_id === key)?.nav_name ?? key
}
function cover(path: string) {
  if (!demo) return /^\/media\/merchant\/[a-zA-Z0-9_-]+$/.test(path) ? path : ''
  return path.startsWith('/mock/covers/') ? localStorage.getItem('weact:demo:' + path) || '' : ''
}
async function load(p = 1) {
  busy.value = true
  try {
    error.value = ''
    const data = await client.read(p, keyword.value)
    if (!Array.isArray(data.categories)) throw new Error('读取菜品分类失败，请检查服务版本')
    categories.value = data.categories
    if (p > 1 && !data.rows.length) return await load(p - 1)
    list.value = data.rows
    total.value = data.total
    page.value = p
    chosen.value = []
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
onMounted(() => void load())
function search(value: string) {
  keyword.value = value.trim()
  void load()
}
function edit(key = '') {
  const current = list.value.find((row) => row.cate_id === key)
  if (key && !current) return void ElMessage.warning('无法读取完整菜品，请刷新')
  id.value = key
  resetPhoto()
  form.value = current
    ? {
        cna: current.cate_name,
        cun: current.nav_id,
        cuu: String(current.unit ?? -1),
        una: current.unit_name ?? '',
        cct: String(current.cate_type ?? 0),
        cpr: String(current.price),
        mpr: String(current.member_price ?? 0),
        brd: current.brief_description ?? '',
        des: current.description ?? '',
        crl: String(current.recommend_level ?? 0),
        chl: String(current.hot_level ?? -1),
        checked: String(current.is_new ?? 0),
        mip: current.macro_path ?? '',
        mii: current.micro_path ?? '',
      }
    : initial()
  photo.value = cover(form.value.mip)
  invalid.value = ''
  editing.value = true
}
async function save() {
  if (busy.value) return
  const f = { ...form.value }
  if (!f.cna.trim() || !f.cun || !f.brd.trim() || !f.una.trim())
    return (invalid.value = '请填写菜品名称、分类、简介和单位')
  if ([f.cpr, f.mpr].some((v) => !/^\d+(\.\d{1,2})?$/.test(v) || Number(v) > 9999999.99))
    return (invalid.value = '请核对单价与会员价，允许 0 至 9999999.99 元，最多两位小数')
  if (!photo.value && f.mip !== '/demo/latte' && (demo || !id.value))
    return (invalid.value = '请上传菜品封面')
  busy.value = true
  let staged = ''
  try {
    await ElMessageBox.confirm('保存当前菜品资料？', '确认菜品', { confirmButtonText: '确认保存' })
    if (file.value) {
      const result = await client.upload(file.value)
      f.mip = result.uploadpath
      f.mii = result.nowifipath
    } else if (demo && photo.value && photo.value !== cover(f.mip)) {
      staged = '/mock/covers/' + crypto.randomUUID()
      localStorage.setItem('weact:demo:' + staged, photo.value)
      f.mip = staged
      f.mii = staged
    }
    await client.save(f, id.value || undefined, demo || !!file.value)
    staged = ''
    editing.value = false
    if (!id.value) term.value = keyword.value = ''
    ElMessage.success('菜品已保存')
    await load(id.value ? page.value : 1)
  } catch (e) {
    if (staged) localStorage.removeItem('weact:demo:' + staged)
    if (e instanceof Error) invalid.value = e.message
  } finally {
    busy.value = false
  }
}
const actions: Record<DishAction, string> = {
  on: '上架',
  off: '下架',
  ok: '设为人气',
  no: '取消人气',
  del: '删除',
}
async function act(key: DishAction) {
  if (busy.value || !chosen.value.length) return
  const ids = chosen.value.map((x) => x.cate_id)
  busy.value = true
  try {
    await ElMessageBox.confirm(
      '确认' + actions[key] + '选中的 ' + ids.length + ' 项菜品？',
      '商家菜品',
      { confirmButtonText: '确认' + actions[key] },
    )
    await client.act(ids, key)
    await load(page.value)
  } catch (e) {
    if (e instanceof Error) error.value = e.message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="page-head">
    <div>
      <h1>商家菜品</h1>
      <p>{{ profile.brand }} · 云总店餐饮资料，仅管理本企业菜品。分店在本店菜单独立维护。</p>
    </div>
    <el-button type="primary" :icon="Plus" :disabled="!categories.length || busy" @click="edit()"
      >添加菜品</el-button
    >
  </div>
  <section class="panel dishes" v-loading="busy">
    <el-alert
      v-if="!busy && !error && !categories.length"
      title="当前企业暂无餐饮分类，请先在门店菜单添加分类"
      type="info"
      :closable="false"
    />
    <form @submit.prevent="search(term)" class="dish-tools">
      <el-input
        placeholder="输入菜品名称"
        aria-label="菜品搜索"
        clearable
        v-model="term"
        style="max-width: 260px"
        @clear="search('')"
      /><el-button :icon="Search" native-type="submit">查询</el-button>
      <span style="flex: 1" />
      <el-button
        v-for="(label, key) in actions"
        :key="key"
        :type="key === 'del' ? 'danger' : 'default'"
        plain
        :disabled="!chosen.length"
        @click="act(key)"
        >{{ label }}</el-button
      >
    </form>
    <el-alert v-if="error" :title="error" type="error" show-icon :closable="false"
      ><el-button link @click="load()">重新加载</el-button></el-alert
    >
    <el-table
      :data="list"
      row-key="cate_id"
      empty-text="暂无匹配菜品"
      @selection-change="chosen = $event"
    >
      <el-table-column type="selection" width="45" />
      <el-table-column label="菜品" min-width="174"
        ><template #default="{ row }"
          ><strong>{{ row.cate_name }}</strong>
          <el-tag v-if="row.is_popular" type="warning" size="small">人气</el-tag
          ><small>{{ row.brief_description }}</small></template
        ></el-table-column
      >
      <el-table-column label="分类"
        ><template #default="{ row }">{{ nav(row.nav_id) }}</template></el-table-column
      >
      <el-table-column label="单价" min-width="110"
        ><template #default="{ row }"
          >¥{{ Number(row.price).toFixed(2) }} / {{ row.unit_name }}</template
        ></el-table-column
      >
      <el-table-column label="会员价" min-width="100"
        ><template #default="{ row }"
          >¥{{ Number(row.member_price).toFixed(2) }}</template
        ></el-table-column
      >
      <el-table-column label="辣度"
        ><template #default="{ row }">{{ levels[row.hot_level] || '—' }}</template></el-table-column
      >
      <el-table-column label="状态"
        ><template #default="{ row }"
          ><el-tag :type="row.off_shell ? 'info' : 'success'">{{
            row.off_shell ? '已下架' : '已上架'
          }}</el-tag></template
        ></el-table-column
      >
      <el-table-column label="操作" fixed="right" width="80"
        ><template #default="{ row }"
          ><el-button link type="primary" @click="edit(row.cate_id)">编辑</el-button></template
        ></el-table-column
      ></el-table
    >
    <el-pagination
      layout="total, prev, pager, next"
      :total="total"
      :page-size="20"
      :current-page="page"
      @current-change="load"
    />
  </section>
  <el-drawer
    v-model="editing"
    :title="id ? '编辑菜品' : '添加菜品'"
    size="min(94vw,590px)"
    destroy-on-close
  >
    <el-form label-position="top" class="dish-fields">
      <el-form-item label="菜品名称" class="wide"
        ><el-input aria-label="菜品名称" maxlength="50" v-model="form.cna"
      /></el-form-item>
      <el-form-item label="餐饮类别"
        ><el-select v-model="form.cct"
          ><el-option
            v-for="(label, i) in ['食品类', '饮料类', '其他类']"
            :key="i"
            :label="label"
            :value="String(i)" /></el-select
      ></el-form-item>
      <el-form-item label="菜品分类"
        ><el-select v-model="form.cun" aria-label="菜品分类"
          ><el-option
            v-for="item of categories"
            :key="item.nav_id"
            :label="item.nav_name"
            :value="item.nav_id" /></el-select
      ></el-form-item>
      <el-form-item label="计量单位"
        ><el-select v-model="form.cuu" @change="form.una = units[+form.cuu] || ''"
          ><el-option v-for="(u, i) in units" :key="u" :label="u" :value="String(i)" /><el-option
            value="-1"
            label="自定义" /></el-select
      ></el-form-item>
      <el-form-item v-if="form.cuu === '-1'" label="自定义单位"
        ><el-input v-model="form.una" /></el-form-item
      ><el-form-item v-else label="新品"
        ><el-switch v-model="form.checked" active-value="1" inactive-value="0"
      /></el-form-item>
      <el-form-item label="单价（元）"
        ><el-input aria-label="菜品单价" v-model.trim="form.cpr" /></el-form-item
      ><el-form-item label="会员价（元）"
        ><el-input aria-label="菜品会员价" v-model.trim="form.mpr"
      /></el-form-item>
      <el-form-item label="辣度"
        ><el-select v-model="form.chl"
          ><el-option value="-1" label="与辣无关" /><el-option
            v-for="(label, i) in levels"
            :key="i"
            :label="label"
            :value="String(i)" /></el-select
      ></el-form-item>
      <el-form-item label="推荐等级"
        ><el-select v-model="form.crl"
          ><el-option
            v-for="n in 6"
            :key="n"
            :label="n === 1 ? '不做推荐' : n - 1 + ' 星推荐'"
            :value="String(n - 1)" /></el-select
      ></el-form-item>
      <el-form-item v-if="form.cuu === '-1'" label="新品"
        ><el-switch v-model="form.checked" active-value="1" inactive-value="0"
      /></el-form-item>
      <el-form-item label="菜品封面" class="wide"
        ><LocalPhoto v-if="demo" v-model="photo" label="上传菜品封面" />
        <template v-else>
          <img v-if="photo" :src="photo" alt="菜品封面预览" height="52" />
          <span v-else-if="form.mip">已保留原封面</span>
          <input
            type="file"
            aria-label="上传菜品封面"
            :disabled="busy"
            accept="image/png,image/jpeg"
            @change="selectPhoto"
          />
          <small>PNG 或 JPEG，最多 1.5 MB。编辑时留空保留原图。</small> </template
        ><span v-if="!photo && form.mip === '/demo/latte'">已配演示封面</span></el-form-item
      >
      <el-form-item class="wide" label="菜品简介"
        ><el-input v-model.trim="form.brd" aria-label="菜品简介" maxlength="50" show-word-limit
      /></el-form-item>
      <el-form-item class="wide" label="详细说明"
        ><el-input v-model="form.des" type="textarea" :rows="4"
      /></el-form-item>
    </el-form>
    <template #footer
      ><p v-if="invalid" role="alert">{{ invalid }}</p>
      <el-button @click="editing = false">取消</el-button
      ><el-button type="primary" @click="save" :loading="busy">保存菜品</el-button></template
    >
  </el-drawer>
</template>
<style scoped>
.dish-tools {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
  margin-bottom: 20px;
}
.dish-tools .el-button {
  margin: 0;
}
.dishes {
  padding: 20px;
}
.dishes small {
  display: block;
  color: #64748b;
}
.el-pagination {
  justify-content: end;
  margin-top: 18px;
}
.dish-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 16px;
}
.wide {
  grid-column: 1/-1;
}
[role='alert'] {
  color: #b73a36;
  margin: 0 0 8px;
}
</style>
