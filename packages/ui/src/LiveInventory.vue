<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { BranchListing, ProductDistribution, Profile } from '@weact/api'
import { officeRequest } from './liveOffice'

type Item = {
  sku: string
  productId: string
  productName: string
  number: string
  color: string
  size: string
  available: number
  inbound: number
  outbound: number
  separate: boolean
}
type Destination = { id: string; name: string }
type Done = 'RECEIVED' | 'CANCELLED' | 'REJECTED'
type Movement = Pick<Item, 'productName' | 'sku' | 'color' | 'size'> & {
  id: string
  state: Done | 'PENDING'
  quantity: number
  source: string
  target: string
  sourceName: string
  targetName: string
  created: number
  resolved: number | null
}
const { profile } = defineProps<{ profile: Profile }>()
const admin = profile.scope === 'admin'
const warehouse = admin ? '' : profile.storeId
const api = (admin ? '/Admin/' : '/Subbranch/') + 'Inventory/'
const can = (permission: string) => profile.permissions.includes('inventory:' + permission)
const labels = { PENDING: '在途', RECEIVED: '已签收', REJECTED: '已拒收', CANCELLED: '已撤销' }
const operations = { RECEIVED: '签收', REJECTED: '拒收', CANCELLED: '撤销' }
const time = (value: number) =>
  new Date(value * 1000).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })
const term = ref(String(useRoute().query.productId || ''))
const activeTerm = ref(term.value)
const page = ref(1)
const ledgerPage = ref(1)
const pending = ref(false)
const items = ref<Item[]>([])
const ledger = ref<Movement[]>([])
const selection = ref<Item>()
const targets = ref<Destination[]>([])
const target = ref<string>()
const amount = ref<number>(1)
const request = ref('')
const branches = ref<BranchListing[]>([])
const grants = ref<string[]>([])
const original = ref('')
const sending = ref(false)
const granting = ref(false)
const busy = ref(false)
const failure = ref('')
const changed = computed(() => original.value !== JSON.stringify([...grants.value].sort()))
const draft = computed(() => [selection.value?.sku, target.value, amount.value].join('|'))
let submitted = ''

function explain(error: unknown) {
  failure.value = error instanceof Error ? error.message : '未收到操作回执，请刷新核对'
  ElMessage.error(failure.value)
}
async function refresh(stockPage = page.value, movementPage = ledgerPage.value) {
  if (busy.value) return
  busy.value = true
  failure.value = ''
  try {
    const [stock, history] = await Promise.all([
      officeRequest<Item[]>(
        api + 'options?' + new URLSearchParams({ term: activeTerm.value, page: String(stockPage) }),
      ),
      officeRequest<Movement[]>(
        api +
          'ledger?' +
          new URLSearchParams({ pending: String(pending.value), page: String(movementPage) }),
      ),
    ])
    if (!Array.isArray(stock) || !Array.isArray(history)) throw Error('仓库回执不完整')
    items.value = stock
    ledger.value = history
    page.value = stockPage
    ledgerPage.value = movementPage
  } catch (e) {
    items.value = []
    ledger.value = []
    explain(e)
  } finally {
    busy.value = false
  }
}
function search() {
  activeTerm.value = term.value.trim()
  void refresh(1)
}
async function open(item: Item, mode: 'dispatch' | 'grant') {
  if (busy.value) return
  busy.value = true
  failure.value = ''
  selection.value = item
  try {
    if (mode === 'grant') {
      const state = await officeRequest<ProductDistribution>(
        '/Admin/SubbranchProduct/distributeProduct?' + new URLSearchParams({ pid: item.productId }),
      )
      branches.value = state.branches
      grants.value = state.branches
        .filter((b) => b.distribution_enabled === 1)
        .map((b) => b.subbranch_id)
        .sort()
      original.value = JSON.stringify(grants.value)
      granting.value = true
    } else {
      targets.value = await officeRequest<Destination[]>(
        api + 'targets?' + new URLSearchParams({ sku: item.sku }),
      )
      if (!admin) targets.value.push({ id: '', name: '云总库 · 退回总部' })
      target.value = undefined
      amount.value = 1
      sending.value = true
    }
  } catch (e) {
    explain(e)
  } finally {
    busy.value = false
  }
}
async function save() {
  if (!selection.value || busy.value || !changed.value) return
  busy.value = true
  try {
    const pid = selection.value.productId
    const state = await officeRequest<ProductDistribution>(
      '/Admin/SubbranchProduct/distributeProduct?' + new URLSearchParams({ pid }),
    )
    const current = state.branches
      .filter((b) => b.distribution_enabled === 1)
      .map((b) => b.subbranch_id)
      .sort()
    if (JSON.stringify(current) !== original.value) {
      granting.value = false
      throw Error('销售资格已由其他人调整，请重新打开')
    }
    const result = await officeRequest<{ errCode: number }>(
      '/Admin/SubbranchProductRequest/handleDistributor',
      new URLSearchParams({ pid, sidlist: grants.value.join(',') }),
    )
    if (result.errCode !== 0) throw Error('未确认销售资格，请重新查询')
    granting.value = false
    ElMessage.success('销售资格已保存')
  } catch (e) {
    explain(e)
  } finally {
    busy.value = false
  }
}
async function dispatch() {
  const item = selection.value
  if (
    busy.value ||
    !item ||
    target.value === undefined ||
    !Number.isInteger(amount.value) ||
    amount.value < 1 ||
    amount.value > item.available
  )
    return
  busy.value = true
  try {
    // 相同草稿发生网络错误时保留原键。收到回执后才允许重新发一张同样的单。
    if (!request.value || submitted !== draft.value) {
      request.value = crypto.randomUUID()
      submitted = draft.value
    }
    const payload = new URLSearchParams({
      sku: item.sku,
      target: target.value,
      quantity: String(amount.value),
      key: request.value,
    })
    const receipt = await officeRequest<Movement>(api + 'dispatch', payload)
    if (
      !receipt.id ||
      receipt.sku !== item.sku ||
      receipt.source !== warehouse ||
      receipt.target !== target.value ||
      receipt.quantity !== amount.value
    )
      throw Error('发货信息不匹配，请核对调拨流水')
    sending.value = false
    request.value = ''
    ElMessage.success('发货单 ' + receipt.id + ' · ' + labels[receipt.state])
  } catch (e) {
    explain(e)
  } finally {
    busy.value = false
  }
  if (!sending.value) await refresh(page.value, 1)
}
async function settle(row: Movement, state: Done) {
  if (busy.value) return
  const action = operations[state]
  try {
    await ElMessageBox.confirm(
      row.sourceName +
        ' → ' +
        row.targetName +
        '，' +
        row.productName +
        ' ' +
        row.color +
        ' ' +
        row.size +
        ' × ' +
        row.quantity +
        '，确认' +
        action +
        '？',
      '处理调拨单',
      { confirmButtonText: '确认' + action, cancelButtonText: '返回' },
    )
  } catch {
    return
  }
  busy.value = true
  try {
    const result = await officeRequest<Movement>(
      api + 'settle',
      new URLSearchParams({ id: row.id, state }),
    )
    if (result.id !== row.id || result.state !== state) throw Error('结案信息不匹配，请刷新核对')
    ElMessage.success(labels[state])
  } catch (e) {
    explain(e)
  } finally {
    busy.value = false
  }
  await refresh(page.value, pending.value ? 1 : ledgerPage.value)
}
onMounted(() => refresh())
</script>
<template>
  <section class="inventory">
    <header>
      <h2>{{ admin ? '云总库分拨' : '门店库存调拨' }}</h2>
      <el-button :disabled="busy" @click="refresh()">刷新库存</el-button>
    </header>
    <p>
      出库即扣减可用库存，签收后收货仓才能销售。拒收或撤销时原仓回补。{{
        admin ? '销售资格按整款设置，授权不增加库存。' : '仅可调至同省同城已授权门店，或退回云总库。'
      }}
    </p>
    <p v-if="failure" role="alert">{{ failure }}</p>
    <form @submit.prevent="search">
      <el-input v-model="term" clearable placeholder="商品名称、货号或规格编号" maxlength="100" />
      <el-button native-type="submit" type="primary" :disabled="busy">查询库存</el-button>
    </form>
    <el-table :data="items.slice(0, 20)" row-key="sku" empty-text="没有匹配的库存记录">
      <el-table-column label="商品 / 规格" min-width="215"
        ><template #default="{ row }"
          ><strong>{{ row.productName }}</strong
          ><br />{{ row.number }} · {{ row.color }} {{ row.size
          }}<small v-if="admin">{{ row.separate ? '独立云库' : '共享库存' }}</small></template
        ></el-table-column
      >
      <el-table-column prop="available" label="可用" width="78" />
      <el-table-column prop="inbound" label="待收" width="78" />
      <el-table-column prop="outbound" label="已发在途" width="98" />
      <el-table-column label="操作" min-width="183"
        ><template #default="{ row }">
          <el-button
            v-if="admin && can('grant')"
            text
            type="primary"
            :disabled="busy"
            @click="open(row, 'grant')"
            >销售授权</el-button
          >
          <el-button
            v-if="can('dispatch')"
            text
            type="primary"
            :disabled="busy || row.available < 1"
            @click="open(row, 'dispatch')"
            >{{ admin ? '分拨' : '调拨' }}</el-button
          >
        </template></el-table-column
      >
    </el-table>
    <footer>
      <el-button :disabled="busy || page === 1" @click="refresh(page - 1)">上一页</el-button>第
      {{ page }} 页<el-button :disabled="busy || items.length <= 20" @click="refresh(page + 1)"
        >下一页</el-button
      >
    </footer>
    <header>
      <h3>调拨流水</h3>
      <el-checkbox v-model="pending" :disabled="busy" @change="refresh(page, 1)">仅看在途</el-checkbox>
    </header>
    <el-table :data="ledger.slice(0, 20)" row-key="id" empty-text="没有调拨记录">
      <el-table-column label="单号 / 发出时间" min-width="234"
        ><template #default="{ row }"
          ><span class="number">{{ row.id }}</span
          ><br />{{ time(row.created) }}</template
        ></el-table-column
      >
      <el-table-column label="收发仓 / 商品" min-width="209"
        ><template #default="{ row }"
          >{{ row.sourceName }} → {{ row.targetName }}<br />{{ row.productName }} · {{ row.color }}
          {{ row.size }} × {{ row.quantity }}</template
        ></el-table-column
      >
      <el-table-column label="状态" min-width="150"
        ><template #default="{ row }"
          >{{ labels[row.state as keyof typeof labels]
          }}<small v-if="row.resolved">{{ time(row.resolved) }}</small></template
        ></el-table-column
      >
      <el-table-column label="操作" min-width="154"
        ><template #default="{ row }">
          <template v-if="can('settle') && row.state === 'PENDING'">
            <el-button
              v-if="row.source === warehouse"
              text
              type="danger"
              :disabled="busy"
              @click="settle(row, 'CANCELLED')"
              >撤销</el-button
            >
            <template v-if="row.target === warehouse">
              <el-button text type="primary" :disabled="busy" @click="settle(row, 'RECEIVED')"
                >签收</el-button
              >
              <el-button text type="danger" :disabled="busy" @click="settle(row, 'REJECTED')"
                >拒收</el-button
              >
            </template>
          </template>
        </template></el-table-column
      >
    </el-table>
    <footer>
      <el-button :disabled="busy || ledgerPage === 1" @click="refresh(page, ledgerPage - 1)"
        >上一页</el-button
      >第 {{ ledgerPage }} 页<el-button
        :disabled="busy || ledger.length <= 20"
        @click="refresh(page, ledgerPage + 1)"
        >下一页</el-button
      >
    </footer>
    <el-dialog v-model="granting" title="销售授权" :close-on-click-modal="false" width="min(96%,540px)">
      <strong>{{ selection?.productName }}</strong>
      <p>勾选门店获得整款销售资格。取消勾选即撤回资格并下架，原有库存将保留。</p>
      <el-checkbox-group v-model="grants">
        <el-checkbox
          v-for="b in branches"
          :key="b.subbranch_id"
          :value="b.subbranch_id"
          :disabled="busy || (b.closed_status === 1 && b.distribution_enabled !== 1)"
        >
          {{ b.subbranch_name }}（{{ b.closed_status ? '停业' : '营业' }} · 可用
          {{ b.current_storage }} 件）
        </el-checkbox>
      </el-checkbox-group>
      <template #footer
        ><el-button :disabled="busy" @click="granting = false">返回</el-button
        ><el-button type="primary" :disabled="!changed || busy" @click="save"
          >保存授权</el-button
        ></template
      >
    </el-dialog>
    <el-dialog v-model="sending" title="发出库存" :close-on-click-modal="false" width="min(96%,500px)">
      <strong>{{ selection?.productName }} · {{ selection?.color }} {{ selection?.size }}</strong>
      <p v-if="!targets.length">暂无符合条件的门店，请先为商品设置销售授权。</p>
      <template v-else>
        <p>收货仓</p>
        <el-select v-model="target" placeholder="选择收货仓" :disabled="busy" filterable>
          <el-option v-for="t in targets" :key="t.id" :label="t.name" :value="t.id" />
        </el-select>
        <p>出库件数（可用 {{ selection?.available }} 件）</p>
        <el-input-number
          v-model="amount"
          :min="1"
          :max="selection?.available"
          :precision="0"
          :disabled="busy"
        />
      </template>
      <template #footer
        ><el-button @click="sending = false" :disabled="busy">返回</el-button
        ><el-button type="primary" :disabled="target === undefined || busy || !amount" @click="dispatch"
          >确认发出</el-button
        ></template
      >
    </el-dialog>
  </section>
</template>
<style scoped>
.inventory {
  padding: 10px 16px;
  max-width: 1220px;
  margin: auto;
}
header,
footer,
form {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 12px 0;
}
header {
  justify-content: space-between;
}
header h2,
header h3 {
  margin: 0;
}
footer {
  justify-content: flex-end;
}
form {
  max-width: 440px;
}
p,
small {
  color: #536961;
}
small {
  display: block;
}
p[role='alert'] {
  color: #af3730;
}
.number {
  font-size: 12px;
  overflow-wrap: anywhere;
}
.el-checkbox-group {
  display: grid;
  max-height: 40vh;
  overflow: auto;
}
</style>
