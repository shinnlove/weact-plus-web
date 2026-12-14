<script setup lang="ts">
import { computed, ref, onMounted, watch } from 'vue'
import { ElMessageBox } from 'element-plus'
import type { MerchantApi, Profile, Product } from '@weact/api'
import { useOffice } from '@weact/ui/useOffice'
import {
  seedPromos,
  emptyEvent,
  copy,
  ruleText,
  stamp,
  textDate,
  validateEvent,
  publishEvent,
  reductions,
  type Activity,
} from './model'
import Goods from './Goods.vue'
import Picture from './Picture.vue'
import Pager from './Pager.vue'
import './promo.css'
const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const { data, save, ready, error, busy, reload } = useOffice(api, profile, 'promos', seedPromos)
const products = ref<Product[]>([]),
  loaded = ref(false),
  loadError = ref('')
async function loadGoods() {
  loaded.value = false
  loadError.value = ''
  try {
    products.value = await api.products()
    loaded.value = true
  } catch {
    loadError.value = '商品读取失败，请重试'
  }
}
onMounted(loadGoods)
const active = ref(false),
  form = ref(emptyEvent()),
  step = ref<'activity' | 'goods' | 'detail' | 'success'>('activity')
const query = ref(''),
  scope = ref(''),
  page = ref(1),
  sort = ref<'created' | 'name' | 'start' | 'end'>('created')
const status = (a: Activity) =>
  a.removed ? '已删除' : a.end < stamp() ? '已结束' : a.start > stamp() ? '未开始' : '进行中'
const list = computed(() =>
  data.value.events
    .filter(
      (a) =>
        (!scope.value || status(a) === scope.value) &&
        [a.id, a.name, a.description].join(' ').includes(query.value.trim()),
    )
    .sort((a, b) =>
      sort.value === 'name'
        ? a.name.localeCompare(b.name, 'zh')
        : b[sort.value].localeCompare(a[sort.value]),
    ),
)
watch([query, scope, sort], () => (page.value = 1))
const goods = computed(() => {
  const occupied = new Set(
    data.value.events.filter((a) => !a.removed && a.id !== form.value.id).flatMap((a) => a.products),
  )
  return products.value.filter((p) => !p.recycledAt && !occupied.has(p.id))
})
const chosen = computed(() => products.value.filter((p) => form.value.products.includes(p.id)))
function open(a?: Activity, detail = false) {
  error.value = ''
  form.value = a ? copy(a) : emptyEvent()
  step.value = detail ? 'detail' : 'activity'
  active.value = true
}
function next() {
  try {
    validateEvent(form.value)
    error.value = ''
    step.value = 'goods'
  } catch (e) {
    error.value = (e as Error).message
  }
}
async function submit() {
  const given = copy(form.value)
  if (!(await save((d) => publishEvent(d, given, products.value)))) return
  form.value = copy(given.id ? data.value.events.find((e) => e.id === given.id)! : data.value.events[0])
  step.value = 'success'
  query.value = ''
  scope.value = ''
  page.value = 1
}
async function remove(a: Activity) {
  if (
    !(await ElMessageBox.confirm(
      '删除「' + a.name + '」将解除所有商品关联，活动记录仍可查询。',
      '删除活动',
      { confirmButtonText: '确认删除', cancelButtonText: '取消' },
    ).catch(() => false))
  )
    return
  await save((d) => {
    const record = d.events.find((e) => e.id === a.id && !e.removed)
    if (!record) throw Error('活动不存在或已删除')
    record.removed = true
    record.products = []
  })
}
</script>
<template>
  <section class="promo-area">
    <div class="toolbar">
      <div>
        <h1>商品活动</h1>
        <p>云总店 · 维护活动规则与关联商品，演示数据不参与订单计价</p>
      </div>
      <div class="pm-inline">
        <el-button
          :disabled="busy"
          @click="
            () => {
              reload()
              loadGoods()
            }
          "
          >刷新</el-button
        ><el-button :disabled="busy || !ready || !loaded" type="primary" @click="open()"
          >新建商品活动</el-button
        >
      </div>
    </div>
    <div class="pm-block">
      <div class="control-bar">
        <input type="search" aria-label="查找活动" placeholder="活动名称、编号或说明" v-model="query" />
        <select v-model="scope" class="pm-select" aria-label="活动状态">
          <option value="">全部状态</option>
          <option v-for="s in ['未开始', '进行中', '已结束', '已删除']" :key="s">{{ s }}</option>
        </select>
        <select class="pm-select" v-model="sort" aria-label="排序">
          <option value="created">最新创建</option>
          <option value="name">活动名称</option>
          <option value="start">最近开始</option>
          <option value="end">最晚结束</option>
        </select>
      </div>
      <div class="pm-alert" v-if="loadError || (error && !active)" role="alert">
        {{ loadError || error }}
      </div>
      <div class="table-wrap">
        <table class="pm-table">
          <thead>
            <tr>
              <th>活动 / 创建时间</th>
              <th>优惠规则</th>
              <th>有效期</th>
              <th>关联商品</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="a in list.slice((page - 1) * 8, page * 8)" :key="a.id">
              <td class="pm-break">
                <b>{{ a.name }}</b><small>{{ textDate(a.created) }}</small>
              </td>
              <td class="pm-break">{{ ruleText(a) }}</td>
              <td>
                {{ textDate(a.start) }}<small>至 {{ textDate(a.end) }}</small>
              </td>
              <td>{{ a.products.length }} 件</td>
              <td>
                <span class="pm-chip" :class="{ live: status(a) === '进行中', past: a.removed }">{{
                  status(a)
                }}</span>
              </td>
              <td>
                <div class="pm-inline">
                  <el-button type="primary" link @click="open(a, true)">详情</el-button
                  ><template v-if="!a.removed">
                    <el-button type="primary" link :disabled="busy || !loaded" @click="open(a)"
                      >编辑与选品</el-button
                    >
                    <el-button link type="danger" :disabled="busy" @click="remove(a)"
                      >删除</el-button
                    ></template
                  >
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="pm-blank" v-if="!list.length">
        <h3>{{ !ready ? '正在读取活动' : data.events.length ? '没有匹配的活动' : '还没有商品活动' }}</h3>
        <p v-if="!data.events.length">先设置打折、减价或满减规则，再选择要参加的商品。</p>
      </div>
      <Pager :total="list.length" :size="8" v-model="page" />
    </div>
    <el-dialog
      v-model="active"
      :title="
        step === 'detail'
          ? '商品活动详情'
          : step === 'success'
            ? '活动保存成功'
            : step === 'goods'
              ? '选择活动商品'
              : form.id
                ? '编辑商品活动'
                : '新建商品活动'
      "
      width="min(850px,94vw)"
      :close-on-click-modal="false"
      destroy-on-close
    >
      <section class="promo-area">
        <template v-if="step === 'activity'">
          <div class="pm-fields">
            <label class="pm-field wide"
              >活动名称<input
                v-model.trim="form.name"
                maxlength="200"
                placeholder="输入顾客看到的活动名称"
            /></label>
            <label class="pm-field">开始时间<input v-model="form.start" type="datetime-local" /></label>
            <label class="pm-field">结束时间<input v-model="form.end" type="datetime-local" /></label>
            <div class="pm-inline wide">
              <label class="pm-tick" v-for="(name, i) in reductions" :key="name"
                ><input type="radio" v-model="form.kind" :value="i" />{{ name
                }}{{ i === 2 ? '（满减）' : '' }}</label
              >
            </div>
            <template v-if="form.kind === 2">
              <div class="bar-end wide" v-for="(rule, i) of form.rules" :key="i">
                <label class="pm-field"
                  >最低金额（元）<input v-model.trim="rule.min" inputmode="decimal"
                /></label>
                <label class="pm-field"
                  >减免金额（元）<input v-model.trim="rule.off" inputmode="decimal"
                /></label>
                <el-button :disabled="form.rules.length === 1" @click="form.rules.splice(i, 1)"
                  >移除本档</el-button
                >
              </div>
              <div>
                <el-button
                  :disabled="form.rules.length >= 100"
                  @click="form.rules.push({ min: '', off: '' })"
                  >增加一档</el-button
                >
              </div>
            </template>
            <template v-else
              ><label class="pm-field"
                >{{ form.kind === 1 ? '减价金额（元）' : '折扣值'
                }}<input v-model.trim="form.amount" inputmode="decimal"
              /></label>
              <label v-if="form.kind === 0" class="pm-field"
                >折扣单位<select class="pm-select" v-model="form.unit">
                  <option value="PERCENT">百分比（如 80%）</option>
                  <option value="FOLD">折数（如 8 折）</option>
                </select></label
              ></template
            >
            <label class="pm-field wide"
              >活动描述<textarea
                v-model.trim="form.description"
                placeholder="说明活动内容、参与方式与限制"
              ></textarea>
            </label>
            <Picture class="wide" label="活动配图" v-model="form.image" /></div
        ></template>
        <template v-else>
          <div class="banner">
            <div class="bar-end">
              <h3>{{ form.name }}</h3>
              <span class="pm-chip">{{ ruleText(form) }}</span>
            </div>
            <p>{{ textDate(form.start) }} 至 {{ textDate(form.end) }}</p>
            <p v-if="step !== 'goods'">{{ form.description }}</p>
            <img class="cover" v-if="form.image && step !== 'goods'" alt="活动配图" :src="form.image" />
          </div>
          <template v-if="step === 'goods'">
            <div class="pm-note">
              仅显示未被其他活动占用的在库商品。{{ form.id ? '取消勾选可解除原关联。' : '' }}
            </div>
            <Goods :goods="goods" v-model="form.products" />
          </template>
          <template v-else>
            <label v-if="!form.removed" class="pm-field"
              >原微动活动路径（仅预览）<input
                readonly
                :value="
                  '/Home/Activity/getMyActivity?activity_id=' + form.id + '&e_id=' + profile.storeId
                "
                @focus="($event.target as HTMLInputElement).select()"
            /></label>
            <h3 style="margin: 16px 0">参与商品 · {{ form.products.length }}</h3>
            <Goods :goods="chosen" v-model="form.products" readonly />
          </template>
        </template>
        <div class="pm-alert" role="alert" v-if="error && active">{{ error }}</div>
        <div class="pm-inline pm-foot">
          <el-button :disabled="busy" @click="active = false">{{
            step === 'detail' || step === 'success' ? '返回活动列表' : '取消'
          }}</el-button>
          <el-button v-if="step === 'activity'" type="primary" @click="next">下一步，选择商品</el-button>
          <template v-else-if="step === 'goods'"
            ><el-button
              :disabled="busy"
              @click="
                () => {
                  step = 'activity'
                  error = ''
                }
              "
              >上一步</el-button
            >
            <el-button :loading="busy" type="primary" @click="submit">保存活动</el-button></template
          >
        </div>
      </section>
    </el-dialog>
  </section>
</template>
