<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import type { CouponDraft } from '@weact/api'
import type { CouponSource, CouponStore, CouponProduct } from './couponSource'
import { failureText, orderTime } from '@weact/ui/OrderList'

import LocalPhoto from '@weact/ui/LocalPhoto.vue'

const byClaim = ref(false),
  days = ref('7')
const perClaim = ref('1'),
  maxRecipients = ref('0'),
  cover = ref(''),
  advertise = ref(''),
  instruction = ref(''),
  internalRemark = ref('')
const props = defineProps<{ source: CouponSource; stores: CouponStore[]; products: CouponProduct[] }>()
const demo = props.source.demo
const emit = defineEmits<{ saved: []; close: [] }>()
const busy = ref(false)
const error = ref('')
const name = ref('')
const kind = ref<CouponDraft['kind']>('cash')
const channel = ref<CouponDraft['channel']>('both')
const cash = ref('50')
const discount = ref('9')
const threshold = ref('500')
const limit = ref('100')
// 日期控件显示北京时间。直接绑定 Date 会受操作系统时区影响。
const local = (ts: number) => orderTime(new Date(ts).toISOString())
const start = ref(local(Date.now()))
const end = ref(local(Date.now() + 30 * 86400000))
const timestamp = (value: string) => Date.parse(value?.replace(' ', 'T') + ':00+08:00')
const someStores = ref(false)
const someProducts = ref(false)
const storeIds = ref<string[]>([])
const productIds = ref<string[]>([])
const ownStoreOnly = ref(false)
const originalOnly = ref(false)
watch(channel, (next) => {
  if (!demo && next === 'online') {
    someStores.value = false
    storeIds.value = []
    ownStoreOnly.value = false
  }
})
const productGroups = computed(() => {
  const groups = new Map<string, CouponProduct[]>()
  for (const p of props.products) {
    const group = p.category || '未分类'
    const items = groups.get(group) ?? []
    items.push(p)
    groups.set(group, items)
  }
  return [...groups]
})
const categoryChoices = computed(() => {
  const groups = new Map<string, string[]>()
  for (const p of props.products) {
    const path = p.path?.length ? p.path : [p.category || '未分类']
    for (let i = 0; i < path.length; i++) {
      const key = path.slice(0, i + 1).join(' / ')
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(p.id)
    }
  }
  const selected = new Set(productIds.value)
  return [...groups].map(([name, ids]) => ({
    name,
    ids,
    checked: ids.filter((id) => selected.has(id)).length,
  }))
})
function setGroup(ids: string[], add: boolean) {
  const next = new Set(productIds.value)
  for (const id of ids) add ? next.add(id) : next.delete(id)
  productIds.value = [...next]
}
const special = ref('')
const panels = ref<string[]>([])
watch(kind, (next) => {
  if (next === 'special') {
    someProducts.value = true
    panels.value = ['copy']
  }
})
const benefit = computed(() =>
  kind.value === 'special'
    ? '每件 ' + special.value + ' 元'
    : kind.value === 'cash'
      ? '减 ' + cash.value + ' 元'
      : '打 ' + discount.value + ' 折',
)
const money = (text: string) => /^\d{1,6}(\.\d{1,2})?$/.test(text)
function validation() {
  if (!name.value.trim()) return '请填写优惠券名称'
  if (kind.value === 'cash' && (!money(cash.value) || Number(cash.value) <= 0))
    return '抵扣金额须为 0.01 到 999999.99 元，最多两位小数'
  if (kind.value === 'discount' && (!/^\d(\.\d)?$/.test(discount.value) || Number(discount.value) < 0.1))
    return '折数须为 0.1 到 9.9，最多一位小数'
  if (kind.value === 'special' && !/^[1-9]\d{0,5}$/.test(special.value))
    return '特价须为 1 到 999999 的整数'
  if (kind.value === 'special' && !productIds.value.length) return '特价券须绑定商品'
  if (kind.value === 'special' && !instruction.value.trim()) {
    panels.value = ['copy']
    return '请填写特价券使用说明'
  }
  if (!money(threshold.value)) return '最低消费须为 0 到 999999.99 元，最多两位小数'
  if (!/^[1-9]\d{0,5}$/.test(limit.value) || Number(limit.value) > 100000)
    return '发放总量须为 1 到 100000 的整数'
  if (!/^[1-9]\d{0,5}$/.test(perClaim.value) || Number(perClaim.value) > Number(limit.value))
    return '每人领取张数必须是正整数且不超过总量'
  if (!/^\d{1,6}$/.test(maxRecipients.value) || Number(maxRecipients.value) > 100000)
    return '限领人数须为 0 至 100000 的整数'
  if (byClaim.value && !/^[1-9]\d{0,4}$/.test(days.value)) return '领券有效天数须为 1 至 99999 的整数'
  if (!byClaim.value && !(timestamp(end.value) > timestamp(start.value)))
    return '请设置有效期，失效时间须晚于生效时间'
  if (!byClaim.value && timestamp(end.value) <= Date.now()) return '失效时间须晚于当前时间'
  if (channel.value === 'offline' && !someStores.value) return '仅门店券请选择指定门店'
  if (someStores.value && !storeIds.value.length) return '请选择至少一家适用门店'
  if (someProducts.value && !productIds.value.length) return '请选择至少一款适用商品'
  return ''
}
async function submit() {
  if (busy.value) return
  error.value = validation()
  if (error.value) return
  busy.value = true
  try {
    await props.source.publish({
      name: name.value.trim(),
      kind: kind.value,
      channel: channel.value,
      value: Number(
        kind.value === 'special' ? special.value : kind.value === 'cash' ? cash.value : discount.value,
      ),
      threshold: Number(threshold.value),
      limit: Number(limit.value),
      ...(byClaim.value && { daysAfterClaim: Number(days.value) }),
      perClaim: Number(perClaim.value),
      maxRecipients: Number(maxRecipients.value),
      cover: cover.value,
      advertise: advertise.value,
      instruction: instruction.value,
      internalRemark: internalRemark.value,
      startsAt: new Date(byClaim.value ? Date.now() : timestamp(start.value)).toISOString(),
      endsAt: new Date(
        byClaim.value ? Date.now() + Number(days.value) * 86400000 : timestamp(end.value),
      ).toISOString(),
      storeIds: someStores.value ? storeIds.value : [],
      productIds: someProducts.value ? productIds.value : [],
      ownStoreOnly: ownStoreOnly.value,
      originalOnly: originalOnly.value,
    })
    ElMessage.success('优惠券已创建')
    emit('saved')
  } catch (e) {
    error.value = failureText(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <el-drawer
    :model-value="true"
    title="新建优惠券"
    size="min(620px, 100vw)"
    :show-close="!busy"
    :close-on-click-modal="false"
    :close-on-press-escape="!busy"
    @close="emit('close')"
  >
    <el-form label-position="top" :disabled="busy" @submit.prevent="submit">
      <el-form-item label="优惠券名称" for="coupon-name">
        <el-input
          id="coupon-name"
          v-model="name"
          placeholder="例如 冬日暖衣礼"
          :maxlength="36"
          show-word-limit
        />
      </el-form-item>
      <div class="fields">
        <el-form-item label="优惠类型">
          <el-radio-group v-model="kind" aria-label="优惠类型">
            <el-radio-button value="cash">抵用券</el-radio-button>
            <el-radio-button value="discount">折扣券</el-radio-button
            ><el-radio-button value="special">特价券</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="kind === 'cash'" label="抵扣金额" for="coupon-value">
          <el-input id="coupon-value" v-model.trim="cash" inputmode="decimal"
            ><template #append>元</template></el-input
          >
        </el-form-item>
        <el-form-item v-else-if="kind === 'special'" label="用券后单件特价" for="coupon-special"
          ><el-input id="coupon-special" v-model.trim="special" inputmode="numeric"
            ><template #append>元</template></el-input
          ></el-form-item
        >
        <el-form-item v-else label="折数" for="coupon-discount">
          <el-input id="coupon-discount" v-model.trim="discount" placeholder="如 8.5" inputmode="decimal"
            ><template #append>折</template></el-input
          >
        </el-form-item>
        <el-form-item label="最低消费" for="coupon-threshold">
          <el-input
            id="coupon-threshold"
            v-model.trim="threshold"
            inputmode="decimal"
            placeholder="0 表示无门槛"
            ><template #append>元</template></el-input
          >
        </el-form-item>
        <el-form-item label="发放总量" for="coupon-limit">
          <el-input id="coupon-limit" v-model.trim="limit" inputmode="numeric"
            ><template #append>张</template></el-input
          >
        </el-form-item>
        <el-form-item v-if="demo" label="每人领取张数" for="per-claim"
          ><el-input id="per-claim" v-model.trim="perClaim" inputmode="numeric"
            ><template #append>张</template></el-input
          ></el-form-item
        >
        <el-form-item v-if="demo" label="限领人数（0 不限）" for="max-recipients"
          ><el-input id="max-recipients" v-model.trim="maxRecipients" inputmode="numeric"
            ><template #append>人</template></el-input
          ></el-form-item
        >
        <el-alert
          v-if="demo && (Number(perClaim) > 1 || Number(maxRecipients) > 0)"
          style="grid-column: 1/-1"
          type="warning"
          :closable="false"
          title="原 PHP 规则演示。当前 Java 每位会员仅支持领一张，人数与发行量不能分设。"
        />
        <el-form-item label="有效期类型" :style="byClaim ? {} : { gridColumn: '1/-1' }"
          ><el-radio-group v-model="byClaim" aria-label="有效期类型"
            ><el-radio-button :value="false">固定日期</el-radio-button
            ><el-radio-button :value="true">领取后计时</el-radio-button></el-radio-group
          ></el-form-item
        >
        <el-form-item v-if="byClaim" label="领券有效天数"
          ><el-input v-model.trim="days" aria-label="领券有效天数" inputmode="numeric"
            ><template #append>天</template></el-input
          ></el-form-item
        >
        <el-form-item v-if="!byClaim" label="生效时间（北京时间）">
          <el-date-picker
            v-model="start"
            type="datetime"
            aria-label="生效时间"
            format="YYYY-MM-DD HH:mm"
            value-format="YYYY-MM-DD HH:mm"
          />
        </el-form-item>
        <el-form-item v-if="!byClaim" label="失效时间（北京时间）">
          <el-date-picker
            v-model="end"
            type="datetime"
            aria-label="失效时间"
            format="YYYY-MM-DD HH:mm"
            value-format="YYYY-MM-DD HH:mm"
          />
        </el-form-item>
      </div>
      <el-form-item label="使用渠道">
        <el-radio-group v-model="channel" aria-label="使用渠道">
          <el-radio-button value="both">线上线下</el-radio-button>
          <el-radio-button value="online">仅商城</el-radio-button>
          <el-radio-button value="offline">仅门店</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <el-form-item v-if="demo || channel !== 'online'" label="适用门店">
        <el-radio-group v-model="someStores" aria-label="门店范围">
          <el-radio :value="false">全部门店</el-radio>
          <el-radio :value="true">指定门店</el-radio>
        </el-radio-group>
        <el-select
          v-if="someStores"
          v-model="storeIds"
          multiple
          filterable
          placeholder="选择可领券和用券的门店"
          aria-label="选择门店"
        >
          <el-option v-for="s in stores" :key="s.id" :label="s.name" :value="s.id" />
        </el-select>
      </el-form-item>
      <el-form-item label="适用商品">
        <el-radio-group v-model="someProducts" aria-label="商品范围">
          <el-radio :value="false" :disabled="kind === 'special'">全部商品</el-radio>
          <el-radio :value="true">指定商品</el-radio>
        </el-radio-group>
        <div v-if="someProducts" class="groups">
          <el-checkbox
            v-for="group in categoryChoices"
            :key="group.name"
            :model-value="group.checked === group.ids.length"
            :indeterminate="group.checked > 0 && group.checked < group.ids.length"
            @change="setGroup(group.ids, !!$event)"
            >{{ group.name }}</el-checkbox
          >
        </div>
        <el-select
          v-if="someProducts"
          v-model="productIds"
          filterable
          multiple
          placeholder="按商品名、货号搜索"
          aria-label="选择商品"
        >
          <el-option-group v-for="[group, items] of productGroups" :key="group" :label="group">
            <el-option v-for="p in items" :key="p.id" :label="p.name + ' · ' + p.code" :value="p.id" />
          </el-option-group>
        </el-select>
      </el-form-item>
      <div class="options">
        <el-checkbox v-if="demo || channel !== 'online'" v-model="ownStoreOnly"
          >仅限领券门店使用</el-checkbox
        >
        <el-checkbox v-model="originalOnly">仅限正价商品</el-checkbox>
      </div>
      <el-collapse v-model="panels">
        <el-collapse-item title="券面、宣传语与使用说明" name="copy">
          <el-form-item label="优惠券封面 · 建议 600 × 300"
            ><LocalPhoto label="选择优惠券封面" v-model="cover"
          /></el-form-item>
          <el-form-item label="宣传语"
            ><el-input v-model.trim="advertise" maxlength="255"
          /></el-form-item>
          <el-form-item label="使用说明" :required="kind === 'special'"
            ><el-input v-model.trim="instruction" type="textarea" :rows="3" maxlength="255"
          /></el-form-item>
          <el-form-item label="内部备注（顾客不可见）"
            ><el-input v-model.trim="internalRemark" maxlength="300"
          /></el-form-item> </el-collapse-item
      ></el-collapse>
      <p>
        仅符合条件的商品计入最低消费，运费不参与抵扣。每位顾客限领一次，每次
        {{ perClaim }} 张<template v-if="demo">，停止发放后已领券仍可在有效期内使用</template>。
      </p>
    </el-form>
    <template #footer>
      <el-alert v-if="error" type="error" show-icon :title="error" @close="error = ''" />
      <div class="footer">
        <strong>{{ Number(threshold) ? '满 ' + threshold + ' 元' : '无门槛' }}　{{ benefit }}</strong>
        <div>
          <el-button :disabled="busy" @click="emit('close')">取消</el-button>
          <el-button type="primary" :loading="busy" @click="submit">确认创建</el-button>
        </div>
      </div>
    </template>
  </el-drawer>
</template>
<style scoped>
.groups {
  width: 100%;
  max-height: 136px;
  overflow: auto;
  margin-bottom: 8px;
}
.fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 18px;
}
.fields :deep(.el-date-editor) {
  width: 100%;
}
.options,
.footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
}
.footer {
  justify-content: space-between;
  gap: 12px;
}
strong {
  color: var(--accent);
  overflow-wrap: anywhere;
}
p {
  color: #64748b;
  margin-top: 10px;
  font-size: 13px;
  line-height: 1.7;
}
.el-alert {
  margin-bottom: 12px;
  text-align: left;
}
@media (max-width: 515px) {
  .fields {
    grid-template-columns: minmax(0, 1fr);
  }
  .footer > div {
    margin-left: auto;
  }
}
</style>
