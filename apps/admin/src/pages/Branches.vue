<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Search, Plus } from '@lucide/vue'
import BranchMap from './BranchMap.vue'
import StorefrontCard from './StorefrontCard.vue'
import { useRouter } from 'vue-router'
import type { MerchantApi, ShopForm, ShopRecord, Profile } from '@weact/api'
import { failureText } from '@weact/ui/OrderList'
const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const router = useRouter()
const fields = {
  subbranch_name: '分店名称',
  subbranch_code: '分店编码',
  subbranch_address: '街道地址',
  manager: '负责人',
  contact_number: '联系电话',
  province: '省份',
  city: '城市',
  county: '区县',
  subbranch_id: '分店编号',
}
const key = ref('subbranch_name'),
  query = ref(''),
  page = ref(1),
  total = ref(0)
const result = ref<ShopRecord[]>([]),
  busy = ref(false),
  error = ref('')
const form = ref<ShopForm>(),
  id = ref('')
const card = ref<ShopRecord>()
const images = { lop: '店铺标志', sip: '店招图片' }
const previews = ref({ lop: '', sip: '' })
const hint = __WEACT_BACKEND__ !== 'api'
async function work(task: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await task()
  } catch (e) {
    error.value = failureText(e)
  } finally {
    busy.value = false
  }
}
async function load() {
  const data = await api.directory.read(page.value, key.value, query.value.trim())
  result.value = data.rows
  total.value = data.total
}
function search() {
  page.value = 1
  work(load)
}
onMounted(search)
function edit(s?: ShopRecord) {
  error.value = ''
  id.value = s?.subbranch_id || ''
  form.value = {
    sn: s?.subbranch_name ?? '',
    sc: s?.subbranch_code ?? '',
    ct: String(s?.subbranch_type ?? -1),
    prov: s?.province ?? '',
    city: s?.city ?? '',
    area: s?.county ?? '',
    addr: s?.subbranch_address ?? '',
    lngx: s?.longitude || s?.longtitude || '',
    laty: s?.latitude ?? '',
    sm: s?.manager ?? '',
    sp: s?.contact_number ?? '',
    sd: s?.subbranch_description ?? '',
    lop: s?.image_path ?? '',
    sip: s?.signs_path ?? '',
  }
  previews.value = { lop: form.value.lop, sip: form.value.sip }
}
function close() {
  form.value = undefined
  error.value = ''
}
function upload(k: keyof typeof images, event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  work(async () => {
    if (file.size > 1500000) throw Error('单张图片不能超过 1500000 字节')
    const picture = await api.directory.upload(file)
    if (!form.value) return
    form.value[k] = picture.uploadpath
    previews.value[k] = picture.nowifipath
  })
}
function save() {
  work(async () => {
    const f = form.value!
    if (
      !f.sn.trim() ||
      !f.prov.trim() ||
      !f.city.trim() ||
      !f.area.trim() ||
      !f.addr.trim() ||
      !f.sd.trim()
    )
      throw Error('请填写分店名称、省市区、街道地址与店铺描述')
    if (f.sp && !/^[0-9-]{7,18}$/.test(f.sp)) throw Error('联系电话须为 7 到 18 位数字或短横线')
    if (!id.value && (!f.lop || !f.sip)) throw Error('请上传店铺标志和店招图片')
    if (
      !!f.lngx !== !!f.laty ||
      [f.lngx, f.laty].some(
        (v, i) => v && (!Number.isFinite(Number(v)) || Math.abs(Number(v)) > (i ? 90 : 180)),
      )
    )
      throw Error('请同时填写有效经纬度，或将两项留空')
    const saved = await api.directory.save(f, id.value || undefined)
    if (saved.status !== 1) throw Error('未保存分店资料')
    if (!id.value) {
      page.value = 1
      query.value = ''
    }
    close()
    ElMessage.success('分店资料已保存')
    await load()
  })
}
async function remove(row: ShopRecord) {
  if (
    !(await ElMessageBox.confirm(
      '确认删除「' + row.subbranch_name + '」？已有导购、商品或订单的门店请改为停业。',
      '删除分店',
      { type: 'warning', confirmButtonText: '删除分店', cancelButtonText: '取消' },
    )
      .then(() => true)
      .catch(() => false))
  )
    return
  work(async () => {
    if ((await api.directory.remove(row.subbranch_id)).errCode !== 0)
      throw Error('分店删除失败，请刷新重试')
    if (result.value.length === 1 && page.value > 1) page.value--
    await load()
    ElMessage.success('分店已删除')
  })
}
async function toggle(s: ShopRecord) {
  const next = s.closed_status ? 0 : 1
  if (
    !(await ElMessageBox.confirm(
      '确认将「' +
        s.subbranch_name +
        '」' +
        (next ? '设为停业？顾客将无法从门店列表进入该店。' : '恢复营业？'),
      '修改营业状态',
      { type: 'warning', confirmButtonText: '确认变更' },
    ).then(
      () => true,
      () => false,
    ))
  )
    return
  work(async () => {
    const res = await api.directory.close(s.subbranch_id, next)
    if (res.status !== 1 || res.closed_status !== next) throw Error('请刷新列表核对营业状态')
    await load()
  })
}
</script>
<template>
  <section class="branches">
    <header>
      <div>
        <h2>分店管理</h2>
        <p>维护实体分店的资料、地址和营业状态。</p>
      </div>
      <el-button type="primary" :disabled="busy" @click="edit()"><Plus :size="16" />新增分店</el-button>
    </header>
    <form class="search" @submit.prevent="search">
      <el-select v-model="key" aria-label="查询字段" style="width: 155px"
        ><el-option v-for="(label, k) in fields" :key="k" :value="k" :label="label"
      /></el-select>
      <el-input v-model="query" clearable placeholder="输入查询内容" @clear="search" />
      <el-button native-type="submit" :disabled="busy"><Search :size="15" />查询</el-button>
    </form>
    <el-alert v-if="error && !form" :title="error" type="error" :closable="false" />
    <el-table :data="result" stripe>
      <el-table-column label="分店 / 编码" min-width="168"
        ><template #default="{ row }"
          ><b>{{ row.subbranch_name }}</b
          ><small>{{ row.subbranch_code }}</small></template
        ></el-table-column
      >
      <el-table-column label="店铺性质" width="105"
        ><template #default="{ row }">{{
          row.subbranch_type === 1 ? '直营店' : row.subbranch_type === 2 ? '加盟店' : '未区分'
        }}</template></el-table-column
      >
      <el-table-column label="地址" min-width="192"
        ><template #default="{ row }"
          >{{ row.province }} {{ row.city }} {{ row.county
          }}<small>{{ row.subbranch_address }}</small></template
        ></el-table-column
      >
      <el-table-column label="负责人" min-width="138"
        ><template #default="{ row }"
          >{{ row.manager || '—' }}<small>{{ row.contact_number }}</small></template
        ></el-table-column
      >
      <el-table-column label="状态" width="91"
        ><template #default="{ row }"
          ><el-tag :type="row.closed_status ? 'info' : 'success'">{{
            row.closed_status ? '停业' : '营业中'
          }}</el-tag></template
        ></el-table-column
      >
      <el-table-column label="操作" width="300"
        ><template #default="{ row }"
          ><el-button link type="primary" :disabled="busy" @click="edit(row)">编辑</el-button
          ><el-button link :disabled="busy" @click="toggle(row)">{{
            row.closed_status ? '恢复营业' : '停业'
          }}</el-button>
          <el-button
            v-if="hint && profile?.permissions.includes('office:codes')"
            link
            type="primary"
            @click="router.push({ path: '/shop-codes', query: { sid: row.subbranch_id } })"
            >位置与门店码</el-button
          >
          <el-button
            v-if="!hint"
            link
            type="primary"
            :disabled="busy || !!row.closed_status"
            @click="card = row"
            >门店二维码</el-button
          >
          <el-button link type="danger" :disabled="busy" @click="remove(row)">删除</el-button>
        </template></el-table-column
      >
    </el-table>
    <el-pagination
      v-model:current-page="page"
      :total="total"
      :page-size="10"
      layout="total, prev, pager, next"
      @current-change="work(load)"
    />
    <StorefrontCard
      v-if="card"
      :eid="profile.brand"
      :sid="card.subbranch_id"
      :name="card.subbranch_name"
      @close="card = undefined"
    />
    <el-dialog
      :model-value="!!form"
      width="min(760px,94vw)"
      :title="id ? '编辑分店' : '新增分店'"
      :close-on-click-modal="false"
      :close-on-press-escape="!busy"
      :show-close="!busy"
      @close="close"
    >
      <el-form v-if="form" label-position="top" :disabled="busy" class="grid">
        <el-form-item label="分店名称" required><el-input v-model="form.sn" /></el-form-item>
        <el-form-item label="分店编码"><el-input v-model="form.sc" /></el-form-item>
        <el-form-item label="店铺性质"
          ><el-select v-model="form.ct"
            ><el-option label="未区分" value="-1" /><el-option label="直营店" value="1" /><el-option
              label="加盟店"
              value="2" /></el-select
        ></el-form-item>
        <el-form-item label="省份" required><el-input v-model="form.prov" /></el-form-item>
        <el-form-item label="城市" required><el-input v-model="form.city" /></el-form-item>
        <el-form-item label="区县" required><el-input v-model="form.area" /></el-form-item>
        <el-form-item class="wide" label="街道地址" required
          ><el-input v-model="form.addr"
        /></el-form-item>
        <el-form-item label="经度"
          ><el-input v-model="form.lngx" placeholder="−180 至 180"
        /></el-form-item>
        <el-form-item label="纬度"
          ><el-input v-model="form.laty" placeholder="−90 至 90"
        /></el-form-item>
        <BranchMap v-if="!hint" v-model:lng="form.lngx" v-model:lat="form.laty" />
        <el-form-item label="负责人"><el-input v-model="form.sm" /></el-form-item>
        <el-form-item label="联系电话"><el-input v-model="form.sp" maxlength="18" /></el-form-item>
        <el-form-item label="店铺描述" required style="grid-column: span 2"
          ><el-input v-model="form.sd" type="textarea"
        /></el-form-item>
        <div v-for="(label, k) in images" :key="k">
          <label
            >{{ label
            }}<input
              :aria-label="label"
              type="file"
              accept="image/jpeg,image/png,image/gif"
              :disabled="busy"
              @change="upload(k, $event)"
          /></label>
          <img v-if="previews[k]" :src="previews[k]" :alt="label + '预览'" />
        </div>
        <p v-if="hint" class="wide">演示仅使用虚构信息和示例图片。每张图片上限 1.5 MB。</p>
      </el-form>
      <el-alert v-if="error" :title="error" type="error" :closable="false" />
      <template #footer
        ><el-button :disabled="busy" @click="close">取消</el-button
        ><el-button :loading="busy" type="primary" @click="save">保存分店</el-button></template
      >
    </el-dialog>
  </section>
</template>
<style scoped>
.branches {
  padding: 24px;
  border-radius: 14px;
  background: var(--el-bg-color);
}
header,
.search {
  display: flex;
  gap: 12px;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 18px;
}
.search {
  max-width: 580px;
}
h2 {
  margin: 0;
  font-size: 21px;
}
p,
small {
  display: block;
  color: var(--el-text-color-secondary);
  margin: 5px 0 0;
  font-size: 13px;
}
.grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0 16px;
}
.wide {
  grid-column: 1/-1;
}
img {
  max-width: 100%;
  height: 64px;
  object-fit: contain;
}
input {
  width: 100%;
  display: block;
  margin: 8px 0;
}
.el-pagination {
  margin-top: 16px;
}
</style>
