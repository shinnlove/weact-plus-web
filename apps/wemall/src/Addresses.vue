<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Check, X, MapPin, Plus } from '@lucide/vue'
import { showConfirmDialog, showToast } from 'vant'
import type { DeliveryAddress, DeliveryDraft } from '@weact/api'
import { api, demo } from './shop'
import { errorText, addressLine } from './format'
import PageHeader from './PageHeader.vue'
import Notice from './Notice.vue'

const props = defineProps<{ picker?: boolean }>()
const emit = defineEmits<{ choose: [address: DeliveryAddress]; close: [] }>()
const records = ref<DeliveryAddress[]>([])
const loading = ref(false)
const busy = ref(false)
const failure = ref('')
const error = ref('')
const conflict = ref(false)
const draft = ref<DeliveryDraft>()
const editing = ref<DeliveryAddress>()
const hintAreas = [
  ['浙江省', '金华市', '婺城区'],
  ['浙江省', '金华市', '金东区'],
  ['浙江省', '杭州市', '拱墅区'],
  ['浙江省', '杭州市', '上城区'],
  ['上海市', '上海市', '静安区'],
  ['上海市', '上海市', '浦东新区'],
]
function hints(index: number) {
  const data = draft.value
  return [
    ...new Set(
      hintAreas
        .filter(
          ([province, city]) =>
            (index === 0 || !data?.province || data.province === province) &&
            (index < 2 || !data?.city || data.city === city),
        )
        .map((row) => row[index]),
    ),
  ]
}
function values(row: DeliveryAddress): DeliveryDraft {
  const { receiver, phone, province, city, district, detail, isDefault } = row
  return { receiver, phone, province, city, district, detail, isDefault }
}
function reset() {
  editing.value = draft.value = undefined
  error.value = ''
  conflict.value = false
}
async function reload() {
  if (busy.value || loading.value) return
  reset()
  failure.value = ''
  loading.value = true
  try {
    records.value = await api.addresses()
  } catch (e) {
    failure.value = errorText(e)
  } finally {
    loading.value = false
  }
}
onMounted(reload)
function edit(row?: DeliveryAddress) {
  reset()
  editing.value = row
  draft.value = row
    ? values(row)
    : {
        receiver: '',
        phone: '',
        province: '',
        city: '',
        district: '',
        detail: '',
        isDefault: !records.value.length,
      }
}
async function write(operation: () => Promise<DeliveryAddress[]>, message: string) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    records.value = await operation()
    reset()
    showToast(message)
  } catch (e) {
    error.value = errorText(e)
    const status = (e as { status?: number }).status
    conflict.value = status === 409 || status === 404
  } finally {
    busy.value = false
  }
}
function save() {
  const row = editing.value
  const data = draft.value
  if (!data) return
  if (demo ? !/^1[3-9]\d{9}$/.test(data.phone) : !/^(?=.*\d)[+0-9 ()-]{6,18}$/.test(data.phone)) {
    error.value = demo
      ? '请填写 11 位手机号码'
      : '请填写 6 至 18 位联系电话，可包含空格、括号、加号和短横线'
    return
  }
  if (
    ![data.receiver, data.province, data.city, data.district, data.detail].every((field) => field.trim())
  ) {
    error.value = '请完整填写收货人和地址'
    return
  }
  if (!demo && data.detail.length > 100) {
    error.value = '详细地址不能超过 100 字'
    return
  }
  if (demo && addressLine(data).length > 180) {
    error.value = '完整收货地址不能超过 180 字'
    return
  }
  void write(
    () => (row ? api.updateAddress(row.id, { ...data, version: row.version }) : api.createAddress(data)),
    '收货地址已保存',
  )
}
function setDefault(row: DeliveryAddress) {
  void write(
    () => api.updateAddress(row.id, { ...values(row), isDefault: true, version: row.version }),
    '已设为默认收货地址',
  )
}
async function remove(row: DeliveryAddress) {
  try {
    await showConfirmDialog({
      title: '删除收货地址',
      message: '确定删除 ' + row.receiver + ' 的收货地址？已提交的订单不受影响。',
      confirmButtonText: '确认删除',
    })
  } catch {
    return
  }
  await write(() => api.deleteAddress(row.id, row.version), '收货地址已删除')
}
</script>
<template>
  <div :class="{ screen: !picker, narrow: !picker, picking: picker }">
    <header v-if="props.picker" class="sheet-head split">
      <h2>选择收货地址</h2>
      <button class="icon" aria-label="关闭" :disabled="busy" @click="emit('close')">
        <X :size="20" />
      </button>
    </header>
    <PageHeader v-else title="收货地址" fallback="/me" />
    <Notice v-if="loading || failure" :busy="loading" title="地址簿加载失败" :hint="failure">
      <button class="button outline" @click="reload">重新加载</button>
    </Notice>
    <div v-else class="book">
      <p v-if="demo" class="muted">演示环境，请勿填写真实个人信息。</p>
      <template v-if="!draft">
        <article v-for="row in records" :key="row.id">
          <div class="split">
            <h3>{{ row.receiver }}　{{ row.phone }}</h3>
            <button v-if="picker" class="button small" :disabled="busy" @click="emit('choose', row)">
              使用地址
            </button>
          </div>
          <p class="location">{{ addressLine(row) }}</p>
          <div class="split">
            <span v-if="row.isDefault" class="link current"><Check :size="15" />默认地址</span>
            <button v-else class="link" :disabled="busy" @click="setDefault(row)">设为默认</button>
            <div class="row">
              <button class="link" :disabled="busy" @click="edit(row)">编辑</button>
              <button class="link" :disabled="busy" @click="remove(row)">删除</button>
            </div>
          </div>
        </article>
        <Notice v-if="!records.length" title="暂无收货地址">
          <template #icon><MapPin :size="29" color="var(--muted-gold)" /></template>
        </Notice>
        <p v-if="error" role="alert" class="failure">{{ error }}</p>
        <button v-if="conflict" class="link" @click="reload">重新加载地址</button>
        <button class="button add" :disabled="busy || (demo && records.length >= 10)" @click="edit()">
          <Plus :size="16" />{{ demo && records.length >= 10 ? '已达 10 个地址上限' : '新增地址' }}
        </button>
      </template>
      <form v-else class="account-form" @submit.prevent="save">
        <h3>{{ editing ? '编辑地址' : '新增地址' }}</h3>
        <label class="field"
          >收货人<input
            v-model.trim="draft.receiver"
            autocomplete="name"
            :maxlength="demo ? 40 : 50"
            required
        /></label>
        <label class="field"
          >{{ demo ? '手机号码' : '联系电话'
          }}<input
            v-model.trim="draft.phone"
            type="tel"
            autocomplete="tel"
            :maxlength="demo ? 11 : 18"
            required
        /></label>
        <div class="pair">
          <label class="field"
            >省份<input
              v-model.trim="draft.province"
              list="provinces"
              :maxlength="demo ? 30 : 50"
              placeholder="省或直辖市"
              required
          /></label>
          <datalist id="provinces"><option v-for="v in hints(0)" :key="v" :value="v" /></datalist>
          <label class="field"
            >城市<input
              v-model.trim="draft.city"
              list="cities"
              :maxlength="demo ? 30 : 50"
              placeholder="城市名称"
              required
          /></label>
          <datalist id="cities"><option v-for="v in hints(1)" :key="v" :value="v" /></datalist>
        </div>
        <label class="field"
          >区县<input
            v-model.trim="draft.district"
            list="districts"
            :maxlength="demo ? 30 : 50"
            placeholder="区、县或县级市"
            required
        /></label>
        <datalist id="districts"><option v-for="v in hints(2)" :key="v" :value="v" /></datalist>
        <label class="field"
          >详细地址<textarea
            v-model.trim="draft.detail"
            :maxlength="demo ? 120 : 100"
            rows="2"
            placeholder="街道、楼栋及门牌号"
            required
          />
        </label>
        <label class="row"
          ><input
            v-model="draft.isDefault"
            type="checkbox"
            :disabled="!records.length || editing?.isDefault"
          />设为默认地址</label
        >
        <p v-if="error" role="alert" class="failure">{{ error }}</p>
        <button v-if="conflict" type="button" class="link" @click="reload">
          放弃修改，重新加载地址
        </button>
        <div class="pair">
          <button type="button" class="button outline" :disabled="busy" @click="reset">取消</button>
          <button type="submit" class="button" :disabled="busy">
            {{ busy ? '保存中…' : '保存地址' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>
<style scoped>
.book {
  padding: 16px var(--edge);
}
.picking .book {
  padding: 0;
}
article {
  padding: 18px 0 10px;
  border-bottom: 1px solid var(--rule);
  overflow-wrap: anywhere;
}
h3 {
  font-size: 15px;
}
.location {
  margin: 8px 0;
  line-height: 1.65;
}
.current {
  color: var(--accent);
}
article .row {
  gap: 20px;
}
.add {
  width: 100%;
  margin: 20px 0;
}
.account-form {
  margin-top: 16px;
}
input[type='checkbox'] {
  width: 17px;
  height: 17px;
  accent-color: var(--ink);
}
</style>
