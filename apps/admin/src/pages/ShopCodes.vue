<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useRoute, useRouter } from 'vue-router'
import { qrData } from '@weact/ui/qr'
import { useOffice } from '@weact/ui/useOffice'
import type { MerchantApi, Profile, ShopRecord } from '@weact/api'
import { previewCover } from './cover'
import './sites/sites.css'
const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const router = useRouter(),
  route = useRoute()
const tab = ref(0),
  sid = ref(String(route.query.sid || '')),
  shops = ref<ShopRecord[]>([])
const selected = computed(() => shops.value.find((s) => s.subbranch_id === sid.value))
const empty = () => ({ id: '', name: '', note: '', photo: '', prompt: true, token: '' })
const { data, ready, busy, error, reload, save } = useOffice(api, profile, 'codes', () => ({
  cards: [] as ReturnType<typeof empty>[],
}))
const card = ref(empty()),
  png = ref(''),
  loading = ref(false),
  warning = ref(''),
  license = ref('')
const form = ref({ sn: '', prov: '', city: '', area: '', addr: '', sd: '', lngx: '', laty: '' })
const centre = ref([120, 30]),
  scale = ref(0.06)
const marker = computed(() => {
  const { lngx, laty } = form.value
  if (!lngx || !laty) return
  const x = 50 + ((Number(lngx) - centre.value[0]) * 50) / scale.value
  const y = 50 - ((Number(laty) - centre.value[1]) * 100) / scale.value
  if (!(x >= 0 && x <= 100 && y >= 0 && y <= 100)) return
  return { left: x + '%', top: y + '%' }
})
function coordinates() {
  const { lngx, laty } = form.value
  return lngx.trim() && laty.trim() && Math.abs(Number(lngx)) <= 180 && Math.abs(Number(laty)) <= 90
}
function locate() {
  if (!coordinates()) {
    warning.value = '请输入有效的经度和纬度'
    return
  }
  centre.value = [Number(form.value.lngx), Number(form.value.laty)]
  warning.value = ''
}
function point(e: MouseEvent) {
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  form.value.lngx = (
    centre.value[0] +
    ((e.clientX - rect.left) / rect.width - 0.5) * scale.value * 2
  ).toFixed(6)
  form.value.laty = (
    centre.value[1] -
    ((e.clientY - rect.top) / rect.height - 0.5) * scale.value
  ).toFixed(6)
}
function resetLocation() {
  const s = selected.value
  if (!s) return
  form.value = {
    sn: s.subbranch_name,
    prov: s.province,
    city: s.city,
    area: s.county,
    addr: s.subbranch_address,
    sd: s.subbranch_description,
    lngx: s.longitude || s.longtitude,
    laty: s.latitude,
  }
  if (coordinates()) locate()
  else centre.value = [120, 30]
  license.value = ''
}
async function changeCard() {
  png.value = ''
  const id = sid.value
  card.value = { ...(data.value.cards.find((r) => r.id === id) || empty()), id }
  if (!card.value.token) return
  try {
    const src = await qrData('https://shop.example.invalid/demo/' + encodeURIComponent(card.value.token))
    if (id === sid.value) png.value = src
  } catch {
    warning.value = '门店码预览失败，请重新生成'
  }
}
watch([selected, ready], () => {
  warning.value = ''
  resetLocation()
  void changeCard()
})
async function list() {
  const rows: ShopRecord[] = []
  for (let page = 1; ; page++) {
    const response = await api.directory.read(page, 'subbranch_name', '')
    rows.push(...response.rows)
    if (!response.rows.length || rows.length >= response.total) break
  }
  shops.value = rows
  if (!selected.value) sid.value = rows[0]?.subbranch_id || ''
}
async function run(task: () => Promise<void>) {
  if (loading.value || busy.value) return
  loading.value = true
  warning.value = ''
  try {
    await task()
  } catch (e) {
    warning.value = e instanceof Error ? e.message : '操作失败，请稍后重试'
  } finally {
    loading.value = false
  }
}
watch(ready, (ok) => {
  if (ok) void run(list)
})
onMounted(() => {
  if (ready.value) void run(list)
})
function upload(e: Event) {
  const input = e.target as HTMLInputElement,
    file = input.files?.[0]
  input.value = ''
  if (file)
    void run(async () => {
      card.value.photo = await previewCover(file)
    })
}
async function generate() {
  const id = sid.value,
    value = { ...card.value, id }
  if (!selected.value || loading.value || busy.value) return
  loading.value = true
  warning.value = ''
  try {
    const response = await api.directory.read(1, 'subbranch_id', id)
    if (!response.rows.some((s) => s.subbranch_id === id)) throw Error('所选门店已不存在，请刷新')
    if (
      await save((db) => {
        const existing = db.cards.find((s) => s.id === id)
        value.token = existing?.token || crypto.randomUUID()
        if (existing) Object.assign(existing, value)
        else db.cards.push(value)
      })
    ) {
      await changeCard()
      ElMessage.success('已生成离线门店码')
    }
  } catch (e) {
    warning.value = e instanceof Error ? e.message : '生成失败'
  } finally {
    loading.value = false
  }
}
function saveAddress() {
  const f = { ...form.value },
    id = sid.value
  void run(async () => {
    if ([f.sn, f.prov, f.city, f.area, f.addr, f.sd].some((s) => !s.trim()))
      throw Error('请填写名称、省市区、详细地址和店铺描述')
    if ((f.lngx || f.laty) && !coordinates()) throw Error('请同时填写有效经纬度，或同时留空')
    if ((await api.directory.locate(id, f)).status !== 1) throw Error('地址未保存，请重试')
    await list()
    ElMessage.success('已更新分店地址')
  })
}
</script>
<template>
  <section class="we-site">
    <header class="page-head">
      <div class="title">
        <h1>门店二维码与位置</h1>
        <p>实体门店 · 位置与分店档案、商城找店共用</p>
      </div>
      <div class="site-line">
        <el-button
          :loading="busy || loading"
          @click="
            run(async () => {
              if (await reload()) await list()
            })
          "
          >刷新</el-button
        ><el-button @click="router.push('/branches')">分店管理</el-button>
      </div>
    </header>
    <p v-if="warning || error" role="alert" class="site-warn">{{ warning || error }}</p>
    <div class="site-card" v-if="ready">
      <div class="site-tools">
        <select aria-label="选择门店" v-model="sid" :disabled="loading || busy">
          <option v-for="s in shops" :key="s.subbranch_id" :value="s.subbranch_id">
            {{ s.subbranch_name }} · {{ s.subbranch_code }}
          </option>
        </select>
        <el-tag v-if="selected" :type="selected.closed_status ? 'warning' : 'success'">{{
          selected.closed_status ? '已停业' : '营业中'
        }}</el-tag>
      </div>
      <template v-if="selected">
        <div class="site-tabs">
          <button
            v-for="(t, i) in ['生成门店码', '修改地址与位置']"
            :key="t"
            :aria-pressed="tab === i"
            @click="tab = i"
          >
            {{ t }}
          </button>
        </div>
        <div class="site-grid" v-if="tab === 0">
          <div>
            <div class="site-box">
              <b>{{ selected.subbranch_name }}</b
              ><br />{{ selected.province }} {{ selected.city }} {{ selected.county }} ·
              {{ selected.subbranch_address }}
              <div class="site-muted">{{ selected.subbranch_description }}</div>
            </div>
            <label class="site-field"
              >二维码名称<el-input
                v-model="card.name"
                aria-label="二维码名称"
                placeholder="选填，便于识别门店"
            /></label>
            <label class="site-field"
              >推广描述<el-input
                type="textarea"
                aria-label="推广描述"
                v-model="card.note"
                placeholder="门店推广介绍"
            /></label>
            <label class="site-field"
              >门店图片（本地预览）<br /><input
                type="file"
                :disabled="loading"
                accept="image/jpeg,image/webp,image/png"
                @change="upload"
            /></label>
            <el-button v-if="card.photo" link @click="card.photo = ''">移除图片</el-button>
            <el-checkbox v-model="card.prompt">关注后即弹出门店推广（模拟预览）</el-checkbox>
            <p class="site-muted">
              二维码只包含无效演示链接，不会创建公众号场景码。推广资料仅保存到本机。
            </p>
            <div class="site-line">
              <el-button type="primary" :loading="loading || busy" @click="generate"
                >生成二维码</el-button
              ><a v-if="png" :href="png" :download="selected.subbranch_name + '-演示码.png'"
                >下载演示码 PNG</a
              >
            </div>
          </div>
          <div class="poster">
            <img class="hero" v-if="card.photo" :src="card.photo" alt="门店图片" /><small
              >素 川 · 线 下 门 店</small
            >
            <h2>{{ card.name || selected.subbranch_name }}</h2>
            <img v-if="png" class="qr" :src="png" alt="门店演示二维码" />
            <div v-else class="empty">生成后预览二维码</div>
            <p>{{ selected.subbranch_address }}</p>
            <p v-if="card.prompt">{{ card.note || selected.subbranch_description }}</p>
            <small>本地演示 · 无法关注</small>
          </div>
        </div>
        <div v-else class="site-grid">
          <div>
            <div class="site-two">
              <label class="site-field">门店名称<el-input v-model="form.sn" /></label>
              <label class="site-field"
                >营业执照编号（仅试填，不保存）<el-input v-model="license" placeholder="请使用虚构编号"
              /></label>
              <label class="site-field">省份<el-input v-model="form.prov" /></label>
              <label class="site-field">城市<el-input v-model="form.city" /></label>
              <label class="site-field">区县<el-input v-model="form.area" /></label>
              <label class="site-field"
                >详细地址<el-input v-model="form.addr" aria-label="详细地址"
              /></label>
              <label class="site-field">经度<el-input v-model="form.lngx" aria-label="经度" /></label>
              <label class="site-field">纬度<el-input v-model="form.laty" aria-label="纬度" /></label>
            </div>
            <label class="site-field"
              >店铺描述<el-input type="textarea" :rows="3" v-model="form.sd"
            /></label>
            <div class="site-line">
              <el-button type="primary" :loading="loading" @click="saveAddress">保存门店地址</el-button
              ><el-button @click="resetLocation">还原</el-button>
            </div>
          </div>
          <div>
            <h3>离线选点</h3>
            <p class="site-muted">点击坐标网格设置位置，或在左侧填写经纬度。没有真实地图及地址解析。</p>
            <div class="geo" aria-label="离线坐标网格" @click="point">
              <b v-if="marker" :style="marker"></b>
            </div>
            <div class="site-box">
              当前中心<br />{{ centre[0].toFixed(5) }}° · {{ centre[1].toFixed(5) }}°
            </div>
            <div class="site-line">
              <el-button @click="locate">定位到输入值</el-button
              ><el-button :disabled="scale < 0.0002" @click="scale /= 2">放大</el-button
              ><el-button :disabled="scale > 10" @click="scale *= 2">缩小</el-button>
            </div>
          </div>
        </div>
      </template>
      <div v-else class="site-empty">{{ loading ? '正在读取门店…' : '请在分店管理添加门店' }}</div>
    </div>
  </section>
</template>
<style scoped>
.poster {
  border-radius: 16px;
  background: #1f423e;
  color: #f4e7c7;
  padding: 20px;
  text-align: center;
  overflow-wrap: anywhere;
}
.poster h2 {
  margin: 10px 0 14px;
  font-family: serif;
  font-size: 22px;
}
.poster small {
  color: #e6cd99;
}
.hero {
  display: block;
  width: 100%;
  height: 116px;
  object-fit: cover;
  border-radius: 8px;
  margin-bottom: 14px;
}
.qr,
.empty {
  width: 190px;
  height: 190px;
  max-width: 100%;
  border-radius: 9px;
  background: white;
  margin: auto;
  color: #71807e;
}
.empty {
  display: grid;
  place-items: center;
}
.geo {
  height: 210px;
  cursor: crosshair;
  overflow: hidden;
  background:
    linear-gradient(#ccdbe580 1px, transparent 1px),
    linear-gradient(90deg, #ccdbe580 1px, transparent 1px), #f3f8fa;
  background-size: 10% 10%;
  border-radius: 9px;
  position: relative;
}
.geo b {
  position: absolute;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 3px solid white;
  box-shadow: 0 0 0 6px #057b7633;
  background: #057b76;
  transform: translate(-50%, -50%);
}
</style>
