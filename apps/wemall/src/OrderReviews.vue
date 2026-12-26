<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { CheckCircle2, RefreshCw, Star, UserRound } from '@lucide/vue'
import { showConfirmDialog } from 'vant'
import type { MallOrder, Rating, Review, ReviewDraft } from '@weact/api'
import { useRoute } from 'vue-router'
import { api, demo, orderPath } from './shop'
import { errorText } from './format'
import PageHeader from './PageHeader.vue'
import Notice from './Notice.vue'
import ReviewEntry from './ReviewEntry.vue'

interface Subject extends Rating {
  kind: Review['kind']
  id: string
  name: string
  image?: string
  note: string
}
const id = String(useRoute().params.id)
const order = ref<MallOrder>()
const subjects = ref<Subject[]>([])
const entries = ref<Review[]>([])
const anonymous = ref(demo)
const pending = ref(false)
const saving = ref(false)
const error = ref('')
const failure = ref('')
const attempted = ref(false)
const scale = ['请点亮星星', '很不满意', '不满意', '一般', '满意', '非常满意']
const ready = (s: Subject) => s.stars > 0 && !!s.content.trim()
const done = computed(() => subjects.value.filter(ready).length)
const target = (s: Subject) => (s.kind === 'guide' ? '导购' + s.name : s.name)

function targets(data: MallOrder) {
  // 同款不同规格共用一条商品评价，仍列出每个已购规格供顾客核对。
  const products = new Map<string, Subject>()
  for (const line of data.items) {
    const item = products.get(line.productId)
    const spec = [line.color, line.size].filter(Boolean).join(' / ') + ' × ' + line.quantity
    if (item) item.note += '　' + spec
    else
      products.set(line.productId, {
        kind: 'product',
        id: line.productId,
        name: line.name,
        image: line.image,
        note: spec,
        stars: 0,
        content: '',
      })
  }
  const list = [...products.values()]
  // 只认成交门店和订单导购快照。换导购、跨店浏览和停用不改变历史评价对象。
  if (!['online', 'cloud'].includes(data.storeId) && data.guideId && data.guideId !== '-1') {
    list.push({
      kind: 'guide',
      id: data.guideId,
      name: data.guideName || '订单导购',
      note: '导购服务',
      stars: 0,
      content: '',
    })
  }
  return list
}
function attachSubjects(records: Review[], source: MallOrder) {
  if (demo) return records
  const list = targets(source)
  return records.map((row) => ({
    ...row,
    storeId: source.storeId,
    storeName: source.storeName,
    targetName: list.find((t) => t.id === row.targetId && t.kind === row.kind)?.name || row.targetId,
    author: '我',
  }))
}
async function load() {
  if (pending.value) return
  pending.value = true
  failure.value = ''
  try {
    const current = await api.order(id)
    if (current.id !== id) throw new Error('未找到对应订单')
    if (current.reviewed) {
      entries.value = attachSubjects(await api.orderReviews(id), current)
      if (demo && !entries.value.length) throw new Error('未查到已提交的评价，请刷新重试')
    } else if (current.status === 'completed') {
      subjects.value = targets(current).map((subject) => {
        const old = subjects.value.find((s) => s.kind === subject.kind && s.id === subject.id)
        return old ? { ...subject, stars: old.stars, content: old.content } : subject
      })
    }
    order.value = current
  } catch (e) {
    failure.value = errorText(e)
  } finally {
    pending.value = false
  }
}
onMounted(load)
const rating = (s: Subject): Rating => ({ stars: s.stars, content: s.content.trim() })
async function submit() {
  const current = order.value
  if (!current || current.reviewed || current.status !== 'completed' || pending.value || saving.value)
    return
  attempted.value = true
  error.value = ''
  const missing = subjects.value.findIndex((s) => !ready(s))
  if (missing >= 0) {
    document.getElementById('rating-' + missing)?.scrollIntoView({ block: 'center' })
    return
  }
  saving.value = true
  try {
    try {
      await showConfirmDialog({
        title: '发表评价',
        message:
          (!demo
            ? '商城可能展示您的昵称。'
            : anonymous.value
              ? '商城将匿名展示评价，商家可核对订单。'
              : '商城将展示脱敏后的姓名。') + '提交后不能修改，请勿填写个人联系方式。',
        confirmButtonText: '确认发表',
        cancelButtonText: '继续编辑',
      })
    } catch {
      return
    }
    const guide = subjects.value.find((s) => s.kind === 'guide')
    const data: ReviewDraft = {
      version: current.version,
      anonymous: anonymous.value,
      products: subjects.value
        .filter((s) => s.kind === 'product')
        .map((s) => ({ productId: s.id, ...rating(s) })),
      ...(guide ? { guide: rating(guide) } : {}),
    }
    entries.value = attachSubjects(await api.submitReview(id, data), current)
    order.value = { ...current, reviewed: true }
    subjects.value = []
    window.scrollTo(0, 0)
  } catch (e) {
    error.value = errorText(e)
    // 其他页面可能已提交评价或发起售后。核对订单状态，不覆盖已经填好的文字。
    if ((e as { status?: number })?.status === 409) await load()
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <main class="screen narrow">
    <PageHeader title="订单评价" :fallback="orderPath(id)">
      <button
        v-if="order?.reviewed"
        class="icon"
        aria-label="刷新评价"
        :disabled="pending"
        @click="load"
      >
        <RefreshCw :size="18" />
      </button>
    </PageHeader>
    <Notice v-if="pending || failure" :busy="pending" title="评价加载失败" :hint="failure">
      <button class="button outline" @click="load">重新加载</button>
    </Notice>
    <template v-else-if="order">
      <header class="summary">
        <div class="split">
          <h2 v-if="order.reviewed" class="display row"><CheckCircle2 :size="22" />评价已发表</h2>
          <h2 v-else class="display">{{ order.storeName }}</h2>
          <span v-if="!order.reviewed && order.status === 'completed'" class="muted" aria-live="polite"
            >已完成 {{ done }} / {{ subjects.length }}</span
          >
        </div>
        <p class="muted">
          <template v-if="order.reviewed">{{ order.storeName }} · </template>{{ order.number }}
        </p>
      </header>
      <template v-if="order.reviewed">
        <div class="history">
          <p v-if="!entries.length" class="muted">本单已评价，暂无可展示的评价记录。</p>
          <ReviewEntry v-for="row in entries" :key="row.id" :row="row" personal />
        </div>
        <footer class="fixed-bar row">
          <RouterLink class="button outline" :to="orderPath(id)">查看订单</RouterLink>
          <RouterLink class="button stretch" to="/orders?status=reviewed">已评价订单</RouterLink>
        </footer>
      </template>
      <Notice
        v-else-if="order.status !== 'completed'"
        title="当前订单暂不可评价"
        hint="签收后方可评价。已关闭、退款中和已退款的订单无法新增评价。"
      >
        <RouterLink class="button outline" :to="orderPath(id)">查看订单</RouterLink>
      </Notice>
      <form v-else @submit.prevent="submit">
        <section
          v-for="(s, i) in subjects"
          :key="s.kind + s.id"
          :id="'rating-' + i"
          class="panel"
          :aria-label="target(s) + '评价'"
        >
          <div class="row identity">
            <img v-if="s.image" :src="s.image" alt="" />
            <span v-else class="portrait"><UserRound :size="22" /></span>
            <div class="stretch">
              <h3>{{ s.name }}</h3>
              <p class="muted">{{ s.note }}</p>
            </div>
          </div>
          <div class="row rating" role="group" :aria-label="target(s) + '评分'">
            <button
              v-for="n in 5"
              :key="n"
              type="button"
              :aria-label="target(s) + ' ' + n + ' 星'"
              :aria-pressed="s.stars === n"
              :disabled="saving"
              @click="s.stars = n"
            >
              <Star
                :size="24"
                :class="{ lit: n <= s.stars }"
                :fill="n <= s.stars ? 'currentColor' : 'none'"
              />
            </button>
            <span class="muted" aria-live="polite">{{ scale[s.stars] }}</span>
          </div>
          <div class="writing">
            <textarea
              v-model="s.content"
              :aria-label="target(s) + '评价内容'"
              :disabled="saving"
              rows="3"
              :maxlength="!demo && s.kind === 'guide' ? 255 : 300"
              :placeholder="
                s.kind === 'guide' ? '导购的尺码建议和服务怎么样？' : '分享版型、面料或实际使用感受…'
              "
            />
            <div class="split muted">
              <span v-if="attempted && !ready(s)" class="failure" role="alert">{{
                s.stars ? '请填写评价内容' : '请先选择星级'
              }}</span>
              <span class="count"
                >{{ s.content.length }} / {{ !demo && s.kind === 'guide' ? 255 : 300 }}</span
              >
            </div>
          </div>
        </section>
        <div class="privacy">
          <label v-if="demo" class="row"
            ><input v-model="anonymous" type="checkbox" :disabled="saving" />匿名评价</label
          >
          <p class="muted">
            {{
              !demo
                ? '商城可能展示您的昵称。'
                : anonymous
                  ? '商城匿名展示，商家可核对订单。'
                  : '商城将展示脱敏后的姓名。'
            }}
            每笔订单仅可评价一次。
          </p>
        </div>
        <footer class="fixed-bar">
          <p v-if="error" class="failure" role="alert">{{ error }}</p>
          <button class="button" :disabled="saving" type="submit">
            {{ saving ? '提交中…' : '提交评价' }}
          </button>
        </footer>
      </form>
    </template>
  </main>
</template>
<style scoped>
.summary {
  background: var(--oat);
  padding: 20px var(--edge);
  overflow-wrap: anywhere;
}
.summary .display {
  font-size: 20px;
}
.summary p {
  margin-top: 5px;
}
.summary svg {
  color: var(--accent);
}
.history {
  padding: 0 var(--edge);
}
.identity {
  gap: 13px;
  overflow-wrap: anywhere;
}
.identity img,
.portrait {
  width: 50px;
  height: 58px;
  background: var(--oat);
  object-fit: contain;
  border-radius: 3px;
}
.portrait {
  display: grid;
  place-items: center;
  background: #efe4d8;
  color: var(--accent);
}
h3 {
  font-size: 15px;
  font-weight: 500;
  margin-bottom: 5px;
}
.rating {
  gap: 0;
  margin: 7px 0 6px -8px;
}
.rating button {
  display: grid;
  place-items: center;
  width: 41px;
  height: 44px;
  color: #b6afa6;
}
.rating .lit {
  color: #a16d3a;
}
.rating span {
  margin-left: 8px;
}
.writing {
  background: var(--oat);
  border-radius: 5px;
  padding: 12px;
}
textarea {
  width: 100%;
  background: transparent;
  border: none;
  resize: vertical;
  line-height: 1.65;
  padding: 0;
}
.count {
  margin-left: auto;
}
.privacy {
  padding: 13px var(--edge);
}
.privacy label {
  min-height: 36px;
  width: fit-content;
}
input {
  height: 17px;
  width: 17px;
  margin: 0;
  accent-color: var(--ink);
}
form footer .button {
  width: 100%;
}
footer p {
  margin-bottom: 8px;
}
@media (max-width: 335px) {
  .rating button {
    width: 37px;
  }
}
</style>
