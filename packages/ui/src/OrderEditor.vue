<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { MerchantApi, Order, OrderAction } from '@weact/api'
import { carriers, expressCode } from '@weact/api'
import type { OrderSource } from './officeOrders'
import CarrierInput from './CarrierInput.vue'
import { actionLabel, orderCurrency, failureText } from './OrderList'

const props = defineProps<{
  api: MerchantApi
  source: OrderSource
  merchant?: boolean
  order: Order
  action: OrderAction['type']
}>()
const emit = defineEmits<{ close: []; saved: [order: Order]; refresh: [] }>()
const busy = ref(false)
const error = ref('')
const stale = ref(false)
const title = computed(() => actionLabel(props.action, props.order))
const form = reactive({
  receiver: props.order.receiver,
  phone: props.order.phone,
  address: props.order.address,
  senderAddress:
    props.order.logistics?.senderAddress ??
    (props.source.paged ? '' : props.order.storeName + ' · 示例发货点'),
  shippingNote: props.order.logistics?.shippingNote ?? '',
  shipTime: new Date(props.order.logistics?.shippedAt ?? Date.now()).toLocaleString('sv-SE', {
    timeZone: 'Asia/Shanghai',
  }),
  carrier: props.order.logistics?.carrier ?? '',
  trackingNo: props.order.logistics?.trackingNo ?? '',
  remark: props.order.remark,
  amount: props.order.payable.toFixed(2),
  reason: '',
})

const code = computed({
  get: () => expressCode(form.carrier.trim()) ?? '',
  set: (value: string) => {
    form.carrier = carriers[value] ?? ''
  },
})
function request(): OrderAction {
  const { action: type, order } = props
  const version = order.version
  const reason = form.reason.trim()
  const carrier = form.carrier.trim()
  const trackingNo = form.trackingNo.trim()
  const receiver = form.receiver.trim()
  const phone = form.phone.trim()
  const address = form.address.trim()
  switch (type) {
    case 'address':
      if (!receiver) throw new Error('请输入收货人姓名')
      if (!/^1[3-9]\d{9}$/.test(phone)) throw new Error('请输入有效的 11 位手机号码')
      if (!address) throw new Error('请输入详细收货地址')
      return { type, version, receiver, phone, address }
    case 'price': {
      const amount = Number(form.amount)
      if (!/^\d+(\.\d{1,2})?$/.test(form.amount.trim()) || amount <= 0 || amount > 999999.99)
        throw new Error('应付金额须为 0.01 至 999999.99 元，最多保留两位小数')
      if (amount === order.payable) throw new Error('调整后应付金额与原金额相同')
      if (!reason) throw new Error('请填写改价原因')
      return { type, version, amount, reason }
    }
    case 'pickup':
      return { type, version, confirmed: true }
    case 'accept':
      return { type, version }
    case 'remark':
      return { type, version, remark: form.remark.trim() }
    case 'cancel':
      if (!reason) throw new Error('请填写操作原因')
      return { type, version, reason }
    case 'ship':
    case 'logistics':
      if (props.source.paged) {
        if (!/^\S{1,64}$/.test(trackingNo)) throw new Error('请输入不超过 64 位的运单号')
        return { type, version, carrier, trackingNo }
      }
      if (!carrier) throw new Error('请填写快递公司')
      if (!/^[A-Za-z0-9-]{6,40}$/.test(trackingNo) || !/[A-Za-z0-9]/.test(trackingNo))
        throw new Error('快递单号须为 6 至 40 位字母、数字或连字符，不能全部为连字符')
      if (!form.senderAddress.trim()) throw new Error('请输入发货地址')
      if (!form.shipTime) throw new Error('请选择发货时间')
      return {
        type,
        version,
        carrier,
        trackingNo,
        carrierCode: code.value || undefined,
        senderAddress: form.senderAddress.trim(),
        shippingNote: form.shippingNote.trim(),
        shippedAt: new Date(form.shipTime.replace(' ', 'T') + '+08:00').toISOString(),
      }
  }
}

async function save() {
  if (busy.value || stale.value) return
  error.value = ''
  let body: OrderAction
  try {
    body = request()
  } catch (e) {
    error.value = failureText(e)
    return
  }
  busy.value = true
  try {
    if (props.source.paged) {
      await props.source.fulfil(props.order, body)
      ElMessage.success(title.value + '成功')
      emit('refresh')
    } else if (props.merchant && (body.type === 'ship' || body.type === 'logistics')) {
      const o = props.order
      if ((await props.api.order(o.id)).version !== o.version)
        throw new Error('订单已变更，请刷新后重试')
      const ei =
        o.logistics?.expressId ?? (__WEACT_BACKEND__ !== 'api' && o.logistics ? 'DEMO-EXP-' + o.id : '')
      if (body.type === 'logistics' && !ei) throw new Error('缺少原快递记录编号，请核对运单')
      const result = await props.api.postage.orders.deliver({
        eo: o.id,
        ei,
        en: body.trackingNo,
        cc: body.carrierCode ?? body.carrier,
        ef: o.freight.toFixed(2),
        rn: o.receiver,
        rt: o.phone,
        ra: o.address,
        ea: body.senderAddress ?? '',
        st: form.shipTime,
        er: body.shippingNote ?? '',
        eflag: body.type === 'logistics' ? '1' : '0',
      })
      if (result.data !== o.id) throw new Error('回执订单号不一致，请刷新核对')
      stale.value = true
      try {
        emit('saved', await props.api.order(o.id))
      } catch {
        throw new Error('运单已提交，请刷新订单查看结果')
      }
    } else emit('saved', await props.api.actOnOrder(props.order.id, body))
  } catch (e) {
    error.value = failureText(e)
    stale.value = props.source.paged || /刷新|版本|已变更|已更新/.test(error.value)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <el-dialog
    :model-value="true"
    :title="title"
    width="495px"
    append-to-body
    :close-on-click-modal="false"
    :close-on-press-escape="!busy"
    :show-close="!busy"
    @close="emit('close')"
  >
    <div class="summary">
      <strong>{{ order.number }}</strong><span>{{ order.storeName }}</span>
    </div>
    <el-form label-position="top" :disabled="busy || stale" @submit.prevent="save">
      <p v-if="action === 'pickup'" class="warning">
        确认顾客已到店取货？请先核实{{
          order.receiver || '取货人'
        }}的身份及商品数量，确认后订单将标记为已交付。
      </p>
      <p v-if="action === 'accept'">
        确认接收{{ order.customer ? order.customer + '的' : '本笔' }}订单并进入备货流程？<template
          v-if="order.items.length"
          >共 {{ order.items.reduce((sum, item) => sum + item.quantity, 0) }} 件商品，</template
        >实付 {{ orderCurrency(order.paidAmount) }}。
      </p>
      <el-form-item v-if="action === 'remark'" label="商家备注">
        <el-input
          v-model="form.remark"
          type="textarea"
          placeholder="输入商家备注，留空可清除"
          :rows="4"
          maxlength="200"
          show-word-limit
        />
      </el-form-item>
      <template v-if="action === 'address'">
        <div class="pair">
          <el-form-item label="收货人" required
            ><el-input v-model="form.receiver" maxlength="30"
          /></el-form-item>
          <el-form-item label="联系电话" required
            ><el-input v-model="form.phone" inputmode="tel" maxlength="11"
          /></el-form-item>
        </div>
        <el-form-item label="收货地址" required>
          <el-input v-model="form.address" type="textarea" :rows="3" maxlength="200" />
        </el-form-item>
      </template>
      <template v-if="action === 'ship' || action === 'logistics'">
        <template v-if="!source.paged">
          <p class="recipient">{{ order.receiver }}　{{ order.phone }}<br />{{ order.address }}</p>
          <el-form-item label="快递代码">
            <el-select
              v-model="code"
              aria-label="快递代码"
              placeholder="按代码选择或在下方填写公司"
              filterable
            >
              <el-option
                v-for="(label, key) in carriers"
                :key="key"
                :label="key + ' · ' + label"
                :value="key"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="快递公司" required>
            <CarrierInput v-model="form.carrier" :api="api" :disabled="busy || stale" />
          </el-form-item>
          <el-form-item label="发货地址" required>
            <el-input v-model="form.senderAddress" placeholder="请输入发货地址" maxlength="280" />
          </el-form-item>
          <div class="pair">
            <el-form-item label="发货时间（北京时间）" required>
              <el-date-picker
                type="datetime"
                v-model="form.shipTime"
                value-format="YYYY-MM-DD HH:mm:ss"
                style="width: 100%"
              />
            </el-form-item>
            <el-form-item label="订单运费"
              ><el-input :model-value="orderCurrency(order.freight)" readonly
            /></el-form-item>
          </div>
          <el-form-item label="快递备注">
            <el-input v-model="form.shippingNote" maxlength="200" placeholder="可选，填写快递备注" />
          </el-form-item>
        </template>
        <el-form-item label="快递单号" required>
          <el-input
            v-model="form.trackingNo"
            placeholder="请输入快递单号"
            :maxlength="source.paged ? 64 : 40"
          />
        </el-form-item>
      </template>
      <template v-if="action === 'price'">
        <p class="recipient">
          原应付 {{ orderCurrency(order.payable) }}，其中运费 {{ orderCurrency(order.freight) }}。
        </p>
        <el-form-item label="调整后应付金额（元）" required>
          <el-input
            v-model="form.amount"
            inputmode="decimal"
            maxlength="12"
            placeholder="含运费的订单总额"
          />
        </el-form-item>
      </template>
      <p v-if="action === 'cancel'" class="warning">
        {{
          order.status === 'unpaid'
            ? '关闭未付款订单后，商品库存将返还原门店。此操作不可撤销。'
            : '此操作仅提交退单申请，需等待退款审核。当前不会退款或回补库存。'
        }}
      </p>
      <el-form-item
        v-if="action === 'price' || action === 'cancel'"
        :label="action === 'price' ? '改价原因' : '操作原因'"
        required
      >
        <el-input
          v-model="form.reason"
          type="textarea"
          :rows="3"
          placeholder="请填写原因"
          maxlength="200"
          show-word-limit
        />
      </el-form-item>
    </el-form>
    <el-alert v-if="error" type="error" :closable="false" show-icon :title="error" />
    <template #footer>
      <el-button :disabled="busy" @click="emit('close')">取消</el-button>
      <el-button v-if="stale" type="primary" @click="emit('refresh')">刷新订单</el-button>
      <el-button v-else :type="action === 'cancel' ? 'danger' : 'primary'" :loading="busy" @click="save">
        {{
          action === 'cancel'
            ? order.status === 'unpaid'
              ? '确认关闭'
              : '确认申请退单'
            : action === 'pickup'
              ? '确认已取货'
              : action === 'accept'
                ? '确认接单'
                : action === 'ship'
                  ? '确认发货'
                  : action === 'price'
                    ? '确认改价'
                    : '保存'
        }}
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.summary {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 13px;
  margin-bottom: 17px;
  border-radius: 7px;
  background: var(--soft);
  color: var(--shade);
}
.pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
p {
  line-height: 1.8;
  overflow-wrap: anywhere;
}
.recipient,
.warning {
  margin-bottom: 16px;
}
.warning {
  color: #9d4c12;
}
</style>
