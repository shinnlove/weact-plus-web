<script setup lang="ts">
import { links } from './navigation'
import ServiceMenu from './ServiceMenu.vue'
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import {
  ArrowLeftRight,
  ChevronRight,
  CircleAlert,
  ClipboardList,
  Package,
  PackageOpen,
  RefreshCw,
  ShoppingBag,
  Store,
} from '@lucide/vue'
import type { Dashboard, Menu, MerchantApi, Profile, Product } from '@weact/api'

const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const isAdmin = computed(() => props.profile.scope === 'admin')
const data = ref<Dashboard>()
const entries = computed(() =>
  links(props.profile.menus).filter((m) => m.path && m.path !== '/dashboard'),
)
const canViewOrders = computed(() =>
  props.profile.permissions.some((p) => p === 'order:read' || p === 'orders'),
)
const preview = ref<Product[]>([])
const highlights = computed(
  () =>
    data.value?.summary?.stock ??
    (canViewOrders.value
      ? (data.value?.bestsellers ?? [])
      : preview.value.map((p) => ({
          ...p,
          count: p.skus.reduce((n, sku) => n + sku.stock, 0),
        }))),
)
const busy = ref(false)
const failed = ref(false)
const refreshed = ref('')
const activeDay = ref<number | null>(null)
const money = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const clock = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

function hasProducts(menus: Menu[]): boolean {
  return menus.some((item) => item.path === '/products' || (item.children && hasProducts(item.children)))
}
const canViewProducts = computed(() => hasProducts(props.profile.menus))

let requestId = 0
async function refresh() {
  const id = ++requestId
  busy.value = true
  failed.value = false
  activeDay.value = null
  try {
    const [result, catalog] = await Promise.all([
      props.api.dashboard(),
      canViewOrders.value || !canViewProducts.value || props.profile.permissions.includes('products')
        ? []
        : props.api.products(),
    ])
    if (id !== requestId) return
    preview.value = catalog.slice(0, 3)
    data.value = result
    refreshed.value = clock.format(new Date())
  } catch {
    if (id === requestId) failed.value = true
  } finally {
    if (id === requestId) busy.value = false
  }
}

watch(
  () => [props.api, props.profile],
  () => {
    data.value = undefined
    refreshed.value = ''
    refresh()
  },
  { immediate: true },
)

const sales = computed(() => data.value?.sales ?? [])
const dayLabel = computed(() => {
  const date = sales.value[sales.value.length - 1]?.date
  if (!date) return ''
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) return date
  return new Date(date + 'T00:00:00+08:00').toLocaleDateString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  })
})

// Use the same horizontal scale for the area, line, markers and pointer interaction.
const chart = computed(() => {
  const rows = sales.value
  const max = Math.max(3, ...rows.map((row) => row.value))
  const unit = 10 ** Math.floor(Math.log10(max))
  const ceiling = ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 9, 10].find((n) => n * unit >= max) ?? 10) * unit
  const ticks = [3, 2, 1, 0].map((i) => money.format(Math.round((ceiling * i) / 3)))
  const points = rows.map(({ date, value }, i) => ({
    x: rows.length === 1 ? 50 : (i * 100) / (rows.length - 1),
    y: 100 - (value * 100) / ceiling,
    label: date.slice(-5).replace('-', '/'),
    amount: money.format(value),
  }))
  const line = points.map((p) => p.x + ',' + p.y).join(' ')
  return { ticks, points, line }
})

function highlight(event: PointerEvent) {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const ratio = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width))
  activeDay.value = Math.round(ratio * (sales.value.length - 1))
}

function stepDay(offset: number) {
  const last = sales.value.length - 1
  activeDay.value = Math.max(0, Math.min(last, (activeDay.value ?? last) + offset))
}

function sparkline(values: number[]) {
  const low = Math.min(...values)
  const high = Math.max(...values)
  return values
    .map((n, i) => {
      const y = high === low ? 14 : 24 - (21 * (n - low)) / (high - low)
      return (i * 64) / (values.length - 1) + ',' + y
    })
    .join(' ')
}

function todoIcon(label: string) {
  if (/分拨|调拨|收货/.test(label)) return ArrowLeftRight
  if (/库存/.test(label)) return Package
  if (/下架/.test(label)) return PackageOpen
  if (/商品/.test(label)) return ShoppingBag
  if (/门店|分店/.test(label)) return Store
  return ClipboardList
}
</script>

<template>
  <div class="dashboard" :aria-busy="busy">
    <div class="page-head dash-head">
      <div class="title-group">
        <h1>{{ isAdmin ? '经营工作台' : '门店工作台' }}</h1>
        <ServiceMenu v-if="isAdmin" :api="api" :profile="profile" />
        <span v-if="dayLabel">{{ dayLabel }}</span>
        <button class="refresh" type="button" :disabled="busy" title="刷新工作台" @click="refresh">
          <RefreshCw :size="14" :class="{ spinning: busy }" aria-hidden="true" />
          {{ busy ? '刷新中' : refreshed ? '刷新于 ' + refreshed : '刷新' }}
        </button>
      </div>
      <RouterLink v-if="canViewProducts" to="/products" class="primary-link">
        {{ isAdmin ? '查看商品列表' : '查看本店商品' }}
      </RouterLink>
    </div>

    <div v-if="failed" role="alert" class="panel error-box">
      <CircleAlert :size="18" />
      {{ data ? '刷新失败，当前显示上次获取的数据。' : '工作台加载失败，请稍后重试。' }}
      <el-button type="primary" link @click="refresh">重新加载</el-button>
    </div>
    <div v-if="busy && !data" class="panel loading" role="status" aria-label="正在加载工作台">
      <el-skeleton :rows="6" animated />
    </div>

    <template v-if="data">
      <section class="metrics" aria-label="经营指标">
        <article v-for="metric in data.metrics" :key="metric.label" class="panel metric">
          <h2>{{ metric.label }}</h2>
          <strong>{{ metric.value }}</strong>
          <div class="comparison">
            <b :class="{ caution: /^[-−]/.test(metric.comparison) || /待/.test(metric.label) }">
              {{ metric.comparison }}
            </b>
            <svg v-if="metric.trend.length > 1" viewBox="0 0 64 30" class="spark" aria-hidden="true">
              <polygon :points="'0,30 ' + sparkline(metric.trend) + ' 64,30'" class="area" />
              <polyline :points="sparkline(metric.trend)" class="line" />
            </svg>
          </div>
        </article>
      </section>

      <div class="overview" :class="{ compact: !canViewOrders }">
        <section v-if="canViewOrders" class="panel trend">
          <div class="section-head">
            <h2>{{ data.summary ? '已付订单金额' : isAdmin ? '品牌销售趋势' : '门店实收趋势' }}</h2>
            <span>{{ data.summary?.scope || '近 7 天' }}　/　元</span>
          </div>
          <div v-if="chart.points.length" class="chart">
            <div class="y-axis" aria-hidden="true">
              <span v-for="(tick, i) in chart.ticks" :key="i">{{ tick }}</span>
            </div>
            <div
              class="plot"
              tabindex="0"
              role="group"
              aria-label="每日金额，可用左右方向键查看"
              @pointermove="highlight"
              @pointerdown="highlight"
              @pointerleave="activeDay = null"
              @focus="activeDay ??= sales.length - 1"
              @blur="activeDay = null"
              @keydown.left.prevent="stepDay(-1)"
              @keydown.right.prevent="stepDay(1)"
              @keydown.esc="activeDay = null"
            >
              <div
                v-for="i in 4"
                :key="i"
                class="grid-line"
                :style="{ top: ((i - 1) * 100) / 3 + '%' }"
              />
              <span class="sr-only" aria-live="polite">
                <template v-if="activeDay !== null && chart.points[activeDay]">
                  {{ chart.points[activeDay].label }}，{{ chart.points[activeDay].amount }} 元
                </template>
              </span>
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <polygon
                  v-if="sales.length > 1"
                  :points="'0,100 ' + chart.line + ' 100,100'"
                  class="area"
                />
                <polyline :points="chart.line" class="line" />
              </svg>
              <div
                v-for="(point, i) in chart.points"
                :key="point.label"
                class="sample"
                :class="{ selected: i === activeDay }"
                :style="{ left: point.x + '%' }"
              >
                <span class="date">{{ point.label }}</span>
                <span class="marker" :style="{ top: point.y + '%' }">
                  <span
                    v-if="i === activeDay"
                    class="tooltip"
                    :class="{ right: point.x > 75, left: point.x < 25, below: point.y < 18 }"
                  >
                    {{ point.label }}　¥{{ point.amount }}
                  </span>
                  <span v-else-if="activeDay === null && i === sales.length - 1" class="latest">
                    {{ point.amount }}
                  </span>
                </span>
              </div>
            </div>
          </div>
          <el-empty v-else :image-size="70" description="暂无趋势数据" />
        </section>

        <section class="panel tasks">
          <h2>{{ data.summary ? '近期关注' : '今日关注' }}</h2>
          <RouterLink v-for="item in data.todos" :key="item.label" class="task" :to="item.path">
            <span class="task-icon"><component :is="todoIcon(item.label)" :size="17" /></span>
            <span class="task-name">{{ item.label }}</span>
            <strong>{{ item.count }}</strong>
            <ChevronRight :size="15" aria-hidden="true" />
          </RouterLink>
          <el-empty v-if="!data.todos.length" :image-size="60" description="暂无待关注事项" />
        </section>
      </div>

      <section v-if="!data.summary || highlights.length" class="panel bestsellers">
        <div class="section-head">
          <h2>
            {{
              data.summary || !canViewOrders ? '商品库存' : isAdmin ? '全渠道畅销商品' : '本店畅销商品'
            }}
          </h2>
          <span>{{ canViewOrders && !data.summary ? '近 7 天销量' : '可用库存' }}　/　件</span>
        </div>
        <div v-if="highlights.length" class="product-list">
          <article v-for="product in highlights" :key="product.id" class="product">
            <el-image
              v-if="product.image"
              class="thumb"
              :src="product.image"
              fit="cover"
              :alt="product.name"
            >
              <template #error
                ><span class="placeholder"><ShoppingBag :size="22" /></span
              ></template>
            </el-image>
            <span v-else class="thumb placeholder"><ShoppingBag :size="22" /></span>
            <div class="product-info">
              <h3 :title="product.name">{{ product.name }}</h3>
              <span class="code">{{ product.code }}</span>
              <div class="product-foot">
                <strong>{{ product.count }}</strong>
                <RouterLink
                  v-if="canViewProducts && !data.summary"
                  :to="{ path: '/products', query: { productId: product.id } }"
                  :aria-label="'查看商品 ' + product.name"
                  >查看商品</RouterLink
                >
              </div>
            </div>
          </article>
        </div>
        <el-empty
          v-else
          :image-size="64"
          :description="canViewOrders ? '近 7 天还没有商品销量' : '没有可查看的商品'"
        />
      </section>
    </template>
    <section v-if="entries.length" class="panel shortcuts">
      <h2>可用功能</h2>
      <div class="entries">
        <a
          v-for="item in entries"
          :key="item.key"
          :href="'#' + item.path"
          @click.prevent="$router.push(item.path!)"
          >{{ item.title }}<ChevronRight :size="14"
        /></a>
      </div>
    </section>
  </div>
</template>

<style scoped>
.shortcuts {
  padding: 18px 22px;
  margin-top: var(--gap);
}
.entries {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(160px, 100%), 1fr));
  gap: 8px;
  margin-top: 14px;
}
.entries a {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  background: var(--tint);
  border-radius: 7px;
  font-size: 14px;
}
.entries a:hover {
  color: var(--accent);
}

.dashboard {
  --muted: #667792;
  --rule: #e5eaf2;
  --accent: var(--el-color-primary);
  --tint: var(--el-color-primary-light-9);
  --gap: 16px;
  container: workspace / inline-size;
  font-variant-numeric: tabular-nums;
  color: #18253d;
}
.dashboard a {
  text-decoration: none;
  color: inherit;
}
.dash-head,
.title-group,
.section-head,
.refresh,
.comparison,
.task,
.product,
.product-foot,
.error-box {
  display: flex;
  align-items: center;
  gap: 12px;
}
.dash-head,
.title-group {
  flex-wrap: wrap;
}
.title-group {
  gap: 16px;
  color: var(--muted);
  font-size: 13px;
}
.title-group h1 {
  color: #18253d;
  margin: 0;
}
.refresh {
  gap: 6px;
  cursor: pointer;
  border: 0;
  background: none;
  padding: 4px 0;
  font: inherit;
  color: inherit;
}
.refresh:hover {
  color: var(--accent);
}
.refresh:disabled {
  cursor: wait;
}
.spinning {
  animation: turning 1s linear infinite;
}
@keyframes turning {
  to {
    transform: rotate(360deg);
  }
}
.dashboard .primary-link {
  background: var(--accent);
  color: white;
  font-size: 14px;
  font-weight: 500;
  padding: 0 22px;
  line-height: 38px;
  border-radius: 7px;
}
.primary-link:hover {
  filter: brightness(1.08);
}
.dashboard .panel {
  padding: 20px 22px;
  min-width: 0;
}
.error-box {
  color: #ab4c0d;
  margin-bottom: var(--gap);
  flex-wrap: wrap;
}
h2,
h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.5;
}
.metrics,
.overview,
.product-list {
  display: grid;
  gap: var(--gap);
}
.metrics {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.dashboard .metric {
  padding: 18px 20px;
  container: metric / inline-size;
}
.metric h2 {
  color: var(--muted);
  font-weight: 400;
  font-size: 14px;
}
.metric strong {
  font-size: 28px;
  letter-spacing: -0.5px;
  display: block;
  line-height: 1.25;
  margin: 9px 0 12px;
}
.comparison {
  color: var(--muted);
  font-size: 12px;
  gap: 10px;
  min-height: 18px;
}
.comparison b {
  color: #00895e;
  font-weight: 600;
}
.comparison .caution {
  color: #cf6513;
}
.spark {
  width: 30%;
  max-width: 70px;
  margin: -16px 0 0 auto;
  overflow: visible;
}
.area {
  fill: var(--tint);
}
.line {
  stroke: var(--accent);
  fill: none;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
  stroke-width: 2;
}
.overview {
  grid-template-columns: minmax(0, 1.85fr) minmax(260px, 1fr);
  margin: var(--gap) 0;
}
.section-head,
.product-foot {
  justify-content: space-between;
}
.section-head span,
.code {
  color: var(--muted);
  font-size: 13px;
}
.trend,
.tasks {
  display: flex;
  flex-direction: column;
}
.chart {
  display: flex;
  gap: 14px;
  flex: 1;
  min-height: 154px;
  margin: 33px 14px 35px 2px;
  font-size: 12px;
  color: var(--muted);
}
.y-axis {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  text-align: right;
  line-height: 0;
}
.plot {
  position: relative;
  flex: 1;
  min-width: 0;
  cursor: crosshair;
  touch-action: pan-y;
}
.plot:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 6px;
}
.plot > * {
  pointer-events: none;
  position: absolute;
}
.sr-only {
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
.grid-line {
  width: 100%;
  border-top: 1px solid var(--rule);
}
.plot svg {
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
}
.sample {
  height: 100%;
  width: 0;
}
.date {
  position: absolute;
  top: calc(100% + 15px);
  transform: translateX(-50%);
}
.marker {
  position: absolute;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  background: white;
  border: 2px solid var(--accent);
  width: 9px;
  height: 9px;
}
.latest {
  position: absolute;
  bottom: 11px;
  right: 0;
  font-weight: 600;
  color: var(--accent);
}
.selected {
  border-left: 1px dashed var(--accent);
  z-index: 1;
}
.selected .marker {
  background: var(--accent);
  box-shadow: 0 0 0 5px var(--tint);
}
.selected .date {
  color: var(--accent);
  font-weight: 600;
}
.tooltip {
  position: absolute;
  left: 50%;
  bottom: 15px;
  transform: translateX(-50%);
  white-space: nowrap;
  color: white;
  background: #1c2c45;
  padding: 7px 10px;
  border-radius: 6px;
}
.tooltip.left {
  transform: none;
}
.tooltip.right {
  transform: translateX(-100%);
}
.tooltip.below {
  top: 15px;
  bottom: auto;
}
.tasks h2 {
  margin-bottom: 7px;
}
.task {
  flex: 1;
  min-height: 54px;
  font-size: 14px;
}
.task + .task {
  border-top: 1px solid var(--rule);
}
.task-icon,
.placeholder {
  display: grid;
  place-items: center;
  color: var(--accent);
  background: var(--tint);
}
.task-icon {
  width: 32px;
  height: 32px;
  border-radius: 8px;
}
.task strong {
  margin-left: auto;
  font-size: 18px;
}
.task > svg {
  color: var(--muted);
  transition: transform 0.15s;
}
.task:hover,
.task:hover > svg,
.product-foot strong,
.product-foot a {
  color: var(--accent);
}
.task:hover > svg {
  transform: translateX(3px);
}
.product-list {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0;
  margin: 24px 0 6px;
}
.product {
  min-width: 0;
  padding: 5px 2.2cqw 5px 1.4cqw;
  gap: 16px;
}
.product:first-child {
  padding-left: 4px;
}
.product + .product {
  border-left: 1px solid var(--rule);
}
.thumb {
  width: clamp(74px, 8.4cqw, 100px);
  aspect-ratio: 1;
  border-radius: 8px;
  background: #f4f6fa;
  flex: none;
}
.placeholder {
  height: 100%;
}
.product-info {
  flex: 1;
  min-width: 0;
}
.product-info h3 {
  text-overflow: ellipsis;
  white-space: nowrap;
  overflow: hidden;
  font-size: 15px;
}
.code {
  display: block;
  margin: 6px 0 9px;
}
.product-foot strong {
  font-size: 23px;
  line-height: 1.2;
}
.product-foot a {
  font-size: 13px;
  white-space: nowrap;
}
.product-foot a:hover {
  text-decoration: underline;
}
@container metric (max-width: 170px) {
  .metric strong {
    font-size: 23px;
  }
  .spark {
    display: none;
  }
}
@container workspace (max-width: 900px) {
  .dashboard .panel {
    padding: 16px;
  }
  .metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .product {
    gap: 9px;
    padding-right: 12px;
  }
}
@container workspace (max-width: 740px) {
  .overview,
  .product-list {
    grid-template-columns: minmax(0, 1fr);
  }
  .product-list {
    margin: 8px 0 0;
  }
  .product,
  .product:first-child {
    padding: 14px 0;
    gap: 16px;
  }
  .product + .product {
    border: 0;
    border-top: 1px solid var(--rule);
  }
  .title-group {
    gap: 10px;
  }
  .title-group h1 {
    width: 100%;
  }
  .chart {
    font-size: 10px;
    gap: 8px;
    margin-right: 10px;
  }
}
@container workspace (min-width: 280px) and (max-width: 740px) {
  .dash-head {
    position: relative;
  }
  .dash-head .primary-link {
    position: absolute;
    right: 0;
    top: 0;
    padding: 0 12px;
    font-size: 13px;
    line-height: 32px;
  }
}
@container workspace (max-width: 480px) {
  .dashboard .panel {
    padding: 13px;
  }
  .metrics,
  .overview {
    gap: 10px;
  }
  .metric h2 {
    font-size: 12px;
  }
  .metric strong {
    font-size: clamp(17px, 14cqw, 23px);
  }
  .comparison {
    gap: 4px;
    flex-wrap: wrap;
    font-size: 11px;
  }
  .sample:nth-of-type(even):not(.selected) .date {
    display: none;
  }
}
.overview.compact {
  grid-template-columns: 1fr;
}
</style>
