<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessageBox, ElMessage } from 'element-plus'
import type { MerchantApi, Profile, Product, CouponCampaign } from '@weact/api'
import { useOffice } from '@weact/ui/useOffice'
import { seedPromos, textDate, stamp } from './model'
import Goods from './Goods.vue'
import Pager from './Pager.vue'
import './promo.css'
const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const { data, save, ready, error, busy, reload } = useOffice(api, profile, 'promos', seedPromos)
const tabs = { fresh: '新品推荐', special: '特惠商品', wishes: '用户愿望', welfare: '客户福利' }
type Tab = keyof typeof tabs
const tab = ref<Tab>('fresh'),
  adding = ref(false),
  issuing = ref(false)
const products = ref<Product[]>([]),
  coupons = ref<CouponCampaign[]>([]),
  members = ref<Awaited<ReturnType<MerchantApi['members']>>>([])
const loading = ref(false),
  loadError = ref('')
async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const [p, c, m] = await Promise.all([api.products(), api.coupons(), api.members()])
    products.value = p.filter((item) => !item.recycledAt)
    coupons.value = c
    members.value = m
  } catch {
    loadError.value = '读取商品、优惠券或会员资料失败，请重试'
  } finally {
    loading.value = false
  }
}
onMounted(load)
const column = computed(() => (tab.value === 'special' ? 'special' : 'fresh') as 'fresh' | 'special')
const selected = ref<string[]>([]),
  checked = ref<string[]>([])
const featured = computed(() =>
  products.value.filter((p) => data.value.featured[column.value].includes(p.id)),
)
const available = computed(() =>
  products.value.filter((p) => !data.value.featured[column.value].includes(p.id)),
)
const canEdit = computed(() => ready.value && !loading.value && !loadError.value && !busy.value)
watch(tab, () => {
  checked.value = []
  selected.value = []
  error.value = ''
})
async function changeColumn(add: boolean) {
  const key = column.value
  const ids = add ? selected.value : checked.value
  if (!ids.length) return
  if (
    !add &&
    !(await ElMessageBox.confirm(
      '从「' + tabs[key] + '」移除 ' + ids.length + ' 件商品？此操作保留商品资料。',
      '移除商品',
      { confirmButtonText: '确认移除', cancelButtonText: '取消' },
    ).catch(() => false))
  )
    return
  if (
    await save((d) => {
      const before = d.featured[key]
      if (ids.some((id) => !products.value.some((p) => p.id === id) || before.includes(id) === add))
        throw Error('商品已发生变化，请刷新重试')
      d.featured[key] = add
        ? [...new Set([...before, ...ids])]
        : before.filter((id) => !ids.includes(id))
    })
  ) {
    adding.value = false
    selected.value = []
    checked.value = []
    ElMessage.success(add ? '商品已加入栏目' : '商品已移出栏目')
  }
}
const wishBy = ref<'name' | 'account' | 'nick' | 'text'>('text'),
  keyword = ref(''),
  wishPage = ref(1),
  wishIds = ref<string[]>([])
const wishes = computed(() =>
  data.value.wishes
    .filter((w) => !w.removed && w[wishBy.value].includes(keyword.value.trim()))
    .sort((a, b) => b.at.localeCompare(a.at)),
)
const visible = computed(() => wishes.value.slice((wishPage.value - 1) * 8, wishPage.value * 8))
const all = computed(
  () => visible.value.length > 0 && visible.value.every((w) => wishIds.value.includes(w.id)),
)
function toggleAll() {
  wishIds.value = all.value
    ? wishIds.value.filter((id) => !visible.value.some((w) => w.id === id))
    : Array.from(new Set([...wishIds.value, ...visible.value.map((w) => w.id)]))
}
watch([wishBy, keyword], () => {
  wishPage.value = 1
  wishIds.value = []
})
async function deleteWishes() {
  const ids = wishIds.value.slice()
  if (
    !ids.length ||
    !(await ElMessageBox.confirm('删除所选 ' + ids.length + ' 条心愿？删除后将不再显示。', '删除心愿', {
      confirmButtonText: '确认删除',
      cancelButtonText: '取消',
    }).catch(() => false))
  )
    return
  if (
    await save((d) =>
      ids.forEach((id) => {
        const row = d.wishes.find((w) => w.id === id && !w.removed)
        if (!row) throw Error('心愿已被删除，请刷新重试')
        row.removed = true
      }),
    )
  )
    wishIds.value = []
}
const makeFilters = () => ({
  id: '',
  name: '',
  nick: '',
  gender: '',
  level: '',
  coupon: '',
  start: '',
  end: '',
  used: '',
})
const filters = ref(makeFilters()),
  welfarePage = ref(1)
watch(filters, () => (welfarePage.value = 1), { deep: true })
const results = computed(() =>
  data.value.welfare.filter((w) => {
    const f = filters.value
    return (
      w.memberId.includes(f.id) &&
      w.name.includes(f.name) &&
      w.nick.includes(f.nick) &&
      (!f.gender || w.gender === f.gender) &&
      (!f.level || w.level === f.level) &&
      w.couponId.includes(f.coupon) &&
      (!f.start || w.at.slice(0, 10) >= f.start) &&
      (!f.end || w.at.slice(0, 10) <= f.end) &&
      (!f.used || String(w.used) === f.used)
    )
  }),
)
const tier = ref(''),
  couponId = ref('')
const levels = computed(() => Array.from(new Set(members.value.map((m) => m.levelName))))
const targets = computed(() => members.value.filter((m) => m.levelName === tier.value && m.enabled))
const coupon = computed(() =>
  coupons.value.find((c) => c.id === couponId.value && c.status === 'active'),
)
function remaining(c: CouponCampaign) {
  return Math.max(0, c.limit - c.claimed - data.value.welfare.filter((w) => w.couponId === c.id).length)
}
async function issue() {
  const offer = coupon.value,
    list = targets.value
  if (!offer || !list.length) {
    error.value = '请选择有可用会员的等级和有效优惠券'
    return
  }
  if (
    await save((d) => {
      if (offer.status !== 'active' || Date.parse(offer.endsAt) <= Date.now())
        throw Error('优惠券活动已结束')
      if (
        offer.limit - offer.claimed - d.welfare.filter((w) => w.couponId === offer.id).length <
        list.length
      )
        throw Error('可发数量不足，请更换优惠券')
      list.forEach((m) =>
        d.welfare.unshift({
          id: crypto.randomUUID(),
          memberId: m.id,
          name: m.name,
          nick: 'nickname' in m ? m.nickname : '',
          gender: 'gender' in m ? m.gender : '',
          level: m.levelName,
          couponId: offer.id,
          at: stamp(),
          used: false,
        }),
      )
    })
  ) {
    issuing.value = false
    filters.value = makeFilters()
    ElMessage.success('已生成 ' + list.length + ' 条模拟发放记录')
  }
}
async function refresh() {
  checked.value = []
  wishIds.value = []
  await Promise.all([reload(), load()])
}
</script>
<template>
  <section class="promo-area">
    <div class="toolbar">
      <div>
        <h1>商品推荐与顾客福利</h1>
        <p>云总店 · 栏目选品、心愿反馈和按会员等级模拟发券</p>
      </div>
      <div class="pm-inline">
        <router-link to="/gifts">礼品活动</router-link
        ><el-button :disabled="busy || loading" @click="refresh">刷新</el-button>
      </div>
    </div>
    <div class="pm-block">
      <div class="tabs">
        <button v-for="(label, key) of tabs" :key="key" :aria-pressed="tab === key" @click="tab = key">
          {{ label }}
        </button>
      </div>
      <div class="pm-alert" role="alert" v-if="loadError || (error && !adding && !issuing)">
        {{ loadError || error }}
      </div>
      <template v-if="tab === 'fresh' || tab === 'special'">
        <div class="bar-end control-bar">
          <div class="pm-inline">
            <b>{{ tabs[tab] }} · {{ featured.length }} 件</b
            ><router-link to="/products">编辑商品资料</router-link>
          </div>
          <div class="pm-inline">
            <el-button :disabled="!checked.length || !canEdit" @click="changeColumn(false)"
              >移出栏目</el-button
            >
            <el-button
              type="primary"
              :disabled="!canEdit"
              @click="
                () => {
                  selected = []
                  adding = true
                  error = ''
                }
              "
              >添加商品</el-button
            >
          </div>
        </div>
        <p class="pm-note">
          栏目独立于商品标签，只管理展示商品。价格和库存沿用商品资料，移出栏目保留原商品。
        </p>
        <Goods :key="tab" :goods="featured" v-model="checked" />
      </template>
      <template v-else-if="tab === 'wishes'">
        <div class="control-bar">
          <select aria-label="心愿查询条件" v-model="wishBy" class="pm-select">
            <option value="text">愿望</option>
            <option value="name">顾客姓名</option>
            <option value="account">账号</option>
            <option value="nick">许愿昵称</option>
          </select>
          <input
            v-model.trim="keyword"
            type="search"
            aria-label="筛选心愿"
            placeholder="输入内容筛选心愿"
          />
          <el-button
            type="danger"
            plain
            :disabled="!ready || busy || !wishIds.length"
            @click="deleteWishes"
            >删除心愿（{{ wishIds.length }}）</el-button
          >
        </div>
        <div class="table-wrap">
          <table class="pm-table">
            <thead>
              <tr>
                <th>
                  <input type="checkbox" aria-label="选择本页心愿" :checked="all" @change="toggleAll" />
                </th>
                <th>顾客 / 账号</th>
                <th>许愿昵称</th>
                <th>愿望</th>
                <th>许愿时间</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="w in visible" :key="w.id">
                <td>
                  <input
                    type="checkbox"
                    :value="w.id"
                    v-model="wishIds"
                    :aria-label="'选择' + w.name + '的心愿'"
                  />
                </td>
                <td>
                  {{ w.name }}<small>{{ w.account }}</small>
                </td>
                <td>{{ w.nick }}</td>
                <td class="pm-break">{{ w.text }}</td>
                <td>{{ textDate(w.at) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="pm-blank" v-if="!wishes.length">没有匹配的心愿</p>
        <Pager :total="wishes.length" :size="8" v-model="wishPage" />
      </template>
      <template v-else>
        <div class="bar-end control-bar">
          <p>只记录本页演示结果，不向顾客账户发券，不扣减真实库存。</p>
          <el-button
            type="primary"
            :disabled="!canEdit"
            @click="
              () => {
                issuing = true
                error = ''
                tier = ''
                couponId = ''
              }
            "
            >发放优惠券</el-button
          >
        </div>
        <div class="control-bar">
          <input type="search" v-model.trim="filters.id" aria-label="顾客编号" placeholder="顾客编号" />
          <input
            type="search"
            v-model.trim="filters.name"
            aria-label="顾客姓名"
            placeholder="顾客姓名"
          />
          <input
            type="search"
            v-model.trim="filters.nick"
            aria-label="顾客昵称"
            placeholder="顾客昵称"
          />
          <select class="pm-select" v-model="filters.gender" aria-label="性别">
            <option value="">全部性别</option>
            <option>男</option>
            <option>女</option>
            <option>保密</option>
          </select>
          <select class="pm-select" v-model="filters.level" aria-label="筛选会员等级">
            <option value="">全部等级</option>
            <option v-for="name in levels" :key="name">{{ name }}</option>
          </select>
          <input
            type="search"
            v-model.trim="filters.coupon"
            placeholder="优惠券编号"
            aria-label="优惠券编号"
          />
          <select class="pm-select" v-model="filters.used" aria-label="使用情况">
            <option value="">使用情况</option>
            <option value="false">未使用</option>
            <option value="true">已使用</option>
          </select>
          <label>领取自 <input type="date" v-model="filters.start" /></label
          ><label>至 <input type="date" v-model="filters.end" /></label>
          <el-button @click="filters = makeFilters()">重置</el-button>
        </div>
        <div v-if="filters.end && filters.end < filters.start" role="alert" class="pm-alert">
          结束日期不得早于开始日期
        </div>
        <div class="table-wrap">
          <table class="pm-table">
            <thead>
              <tr>
                <th>会员 / 编号</th>
                <th>昵称</th>
                <th>性别</th>
                <th>等级</th>
                <th>优惠券 / 编号</th>
                <th>领取时间</th>
                <th>使用</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="w in results.slice((welfarePage - 1) * 8, welfarePage * 8)" :key="w.id">
                <td>
                  {{ w.name }}<small>{{ w.memberId }}</small>
                </td>
                <td>{{ w.nick || '—' }}</td>
                <td>{{ w.gender || '—' }}</td>
                <td>{{ w.level }}</td>
                <td>
                  {{ coupons.find((c) => c.id === w.couponId)?.name }}<small>{{ w.couponId }}</small>
                </td>
                <td>{{ textDate(w.at) }}</td>
                <td>{{ w.used ? '已使用' : '未使用' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="!results.length" class="pm-blank">没有匹配的发放记录</p>
        <Pager :total="results.length" :size="8" v-model="welfarePage" />
      </template>
    </div>
    <el-dialog
      v-model="adding"
      :title="'添加商品到' + tabs[tab]"
      width="min(850px,94vw)"
      destroy-on-close
      :close-on-click-modal="false"
    >
      <div class="promo-area">
        <Goods :goods="available" v-model="selected" />
        <div class="pm-alert" role="alert" v-if="error">{{ error }}</div>
        <div class="pm-inline pm-foot">
          <el-button @click="adding = false">取消</el-button
          ><el-button
            type="primary"
            :disabled="!selected.length"
            :loading="busy"
            @click="changeColumn(true)"
            >加入栏目</el-button
          >
        </div>
      </div></el-dialog
    >
    <el-dialog
      v-model="issuing"
      title="按等级模拟发券"
      width="min(600px,94vw)"
      destroy-on-close
      :close-on-click-modal="false"
    >
      <div class="promo-area">
        <div class="pm-fields">
          <label class="pm-field wide"
            >会员等级<select class="pm-select" v-model="tier">
              <option value="" disabled>请选择会员等级</option>
              <option v-for="name in levels" :key="name">{{ name }}</option>
            </select></label
          >
          <label class="pm-field wide"
            >发放优惠券<select class="pm-select" v-model="couponId">
              <option value="" disabled>请选择有效优惠券</option>
              <option
                v-for="c in coupons.filter((item) => item.status === 'active')"
                :key="c.id"
                :value="c.id"
              >
                {{ c.name }} · {{ c.id }} · 可发 {{ remaining(c) }} 张
              </option>
            </select></label
          >
          <div class="pm-note wide">
            共 {{ targets.length }} 名已启用会员。仅保存模拟记录，顾客不会实际收到优惠券。
            <p>{{ targets.map((m) => m.name).join('、') }}</p>
          </div>
        </div>
        <div class="pm-alert" role="alert" v-if="error">{{ error }}</div>
        <div class="pm-inline pm-foot">
          <el-button @click="issuing = false">取消</el-button
          ><el-button type="primary" :loading="busy" @click="issue">确认模拟发放</el-button>
        </div>
      </div></el-dialog
    >
  </section>
</template>
