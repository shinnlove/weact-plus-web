<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronRight, Headset, RefreshCw, Plus, MessageCircle } from '@lucide/vue'
import { supportCategories, supportStatuses, type SupportDraft, type SupportThread } from '@weact/api'
import { api, useShop, demo } from './shop'
import { errorText, time } from './format'
import PageHeader from './PageHeader.vue'
import Notice from './Notice.vue'
import Feedback from './Feedback.vue'

const shop = useShop()
const route = useRoute()
const router = useRouter()
const threads = ref<SupportThread[]>([])
const loading = ref(false)
const saving = ref(false)
const failure = ref('')
const error = ref('')
const message = ref('')
const id = computed(() => (demo && typeof route.query.thread === 'string' ? route.query.thread : ''))
const creating = computed(() => demo && route.query.new === '1')
const title = computed(() => (creating.value ? '发起咨询' : id.value ? '咨询详情' : '在线客服'))
const thread = computed(() => threads.value.find((t) => t.id === id.value))
const log = ref<HTMLElement>()
const draft = ref<SupportDraft>({
  storeId: shop.storeId,
  title: '',
  content: '',
  urgent: false,
  category: '商品咨询',
})
const sorted = computed(() => [...threads.value].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))
const path = (threadId: string) => ({ path: '/support', query: { thread: threadId } })
function last() {
  nextTick(() => log.value?.lastElementChild?.scrollIntoView({ block: 'nearest' }))
}
watch([id, creating], () => {
  message.value = ''
  error.value = ''
  window.scrollTo(0, 0)
  if (id.value) last()
})
async function load() {
  if (loading.value || saving.value) return
  loading.value = true
  failure.value = ''
  error.value = ''
  try {
    threads.value = await api.support()
  } catch (e) {
    failure.value = errorText(e)
  } finally {
    loading.value = false
    last()
  }
}
if (demo) onMounted(load)
async function send() {
  if (loading.value || saving.value) return
  const row = thread.value
  const newThread = creating.value
  if (!newThread && !row) return
  const content = (newThread ? draft.value.content : message.value).trim()
  if (newThread && !draft.value.title.trim()) {
    error.value = '请填写咨询标题'
    return
  }
  if (!content) {
    error.value = newThread ? '请填写咨询内容' : '请填写追问内容'
    return
  }
  saving.value = true
  error.value = ''
  try {
    const result = newThread
      ? await api.askSupport({ ...draft.value, title: draft.value.title.trim(), content })
      : await api.followSupport(row!.id, { version: row!.version, content })
    threads.value = [result, ...threads.value.filter((t) => t.id !== result.id)]
    if (newThread) {
      draft.value = {
        storeId: shop.storeId,
        title: '',
        content: '',
        urgent: false,
        category: '商品咨询',
      }
      if (creating.value) await router.replace(path(result.id))
    } else if (id.value === result.id) message.value = ''
    last()
  } catch (e) {
    error.value = errorText(e)
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <main class="screen narrow">
    <PageHeader :title="title" :fallback="id || creating ? '/support' : '/me'" :can-go-back="false">
      <button
        class="icon"
        v-if="demo && !creating"
        aria-label="刷新咨询"
        :disabled="loading || saving"
        @click="load"
      >
        <RefreshCw :size="18" />
      </button>
    </PageHeader>
    <Feedback v-if="!creating && !id" />
    <small class="muted" v-if="demo && !creating && !id">演示扩展 · 按门店咨询</small>
    <Notice v-if="loading || failure" :busy="loading" title="咨询记录加载失败" :hint="failure"
      ><button class="button outline" @click="load">重新加载</button></Notice
    >
    <form v-else-if="creating" class="account-form panel" @submit.prevent="send">
      <p class="muted">品牌客服统一处理各店咨询，请勿填写密码、支付信息或完整联系方式。</p>
      <div class="pair">
        <label class="field"
          >咨询门店<select v-model="draft.storeId" :disabled="saving" aria-label="咨询门店">
            <option v-for="s in shop.stores" :key="s.id" :value="s.id">{{ s.name }}</option>
          </select></label
        >
        <label class="field"
          >问题分类<select v-model="draft.category" :disabled="saving" aria-label="问题分类">
            <option v-for="c in supportCategories" :key="c">{{ c }}</option>
          </select></label
        >
      </div>
      <label class="field"
        >咨询标题<input
          aria-label="咨询标题"
          v-model="draft.title"
          :disabled="saving"
          maxlength="50"
          placeholder="例如 羊毛大衣应该如何护理？"
      /></label>
      <label class="field"
        >咨询内容<textarea
          aria-label="咨询内容"
          v-model="draft.content"
          :disabled="saving"
          rows="6"
          maxlength="500"
          placeholder="请描述您的问题，便于客服为您解答。"
        />
      </label>
      <div class="split">
        <label class="row"
          ><input type="checkbox" v-model="draft.urgent" :disabled="saving" />紧急咨询</label
        ><span class="muted">{{ draft.content.length }} / 500</span>
      </div>
      <p v-if="error" class="failure" role="alert">{{ error }}</p>
      <footer class="fixed-bar">
        <button type="submit" class="button" :disabled="saving">提交咨询</button>
      </footer>
    </form>
    <template v-else-if="id">
      <Notice v-if="!thread" title="未找到该咨询"
        ><RouterLink class="button" to="/support">查看我的咨询</RouterLink></Notice
      >
      <template v-else>
        <header>
          <div class="split">
            <h2 class="display">{{ thread.title }}</h2>
            <span class="badge">{{ supportStatuses[thread.status] }}</span>
          </div>
          <p class="muted">
            {{ thread.storeName }} · {{ thread.category }}{{ thread.urgent ? ' · 紧急' : '' }}
          </p>
        </header>
        <section class="log" aria-label="咨询记录" ref="log" role="log">
          <article v-for="(m, i) in thread.messages" :key="i" :class="m.role">
            <small class="muted"
              >{{ m.role === 'service' ? '品牌客服' : m.role === 'customer' ? '我' : '系统' }}　{{
                time(m.at)
              }}</small
            >
            <p>{{ m.content }}</p>
          </article>
        </section>
        <form class="account-form follow" @submit.prevent="send">
          <label class="field">
            <span class="split">
              <span>{{ thread.status === 'resolved' ? '继续追问将重新打开会话' : '继续追问' }}</span>
              <span class="muted">{{ message.length }} / 500</span>
            </span>
            <textarea
              v-model="message"
              rows="3"
              :disabled="saving"
              maxlength="500"
              aria-label="追问内容"
              placeholder="补充您的问题…"
            />
          </label>
          <footer class="fixed-bar">
            <p role="alert" v-if="error" class="failure">{{ error }}</p>
            <div class="row">
              <button class="button outline stretch" type="button" :disabled="saving" @click="load">
                查看最新回复
              </button>
              <button class="button stretch" type="submit" :disabled="saving">发送追问</button>
            </div>
          </footer>
        </form>
      </template>
    </template>
    <template v-else-if="demo">
      <header class="welcome row">
        <span class="icon"><Headset :size="25" /></span>
        <div>
          <h2 class="display">素川客户服务</h2>
          <p class="muted">各店咨询由品牌客服统一回复。<br />请回到这里查看站内消息。</p>
        </div>
      </header>
      <div class="split heading">
        <h2>我的咨询</h2>
        <span class="muted">共 {{ threads.length }} 条</span>
      </div>
      <Notice v-if="!threads.length" title="暂无咨询"
        ><template #icon><MessageCircle :size="32" /></template
      ></Notice>
      <RouterLink class="panel row item" v-for="t in sorted" :key="t.id" :to="path(t.id)">
        <div class="stretch">
          <div class="split">
            <b class="clamp">{{ t.title }}</b><span class="badge" :class="t.status">{{
              supportStatuses[t.status]
            }}</span>
          </div>
          <p class="clamp">{{ t.messages.at(-1)?.content }}</p>
          <div class="split muted">
            <span>{{ t.storeName }}{{ t.urgent ? ' · 紧急' : '' }}</span
            ><time>{{ time(t.updatedAt) }}</time>
          </div>
        </div>
        <ChevronRight :size="16" />
      </RouterLink>
      <footer class="fixed-bar">
        <RouterLink class="button" to="/support?new=1"><Plus :size="17" />发起咨询</RouterLink>
      </footer>
    </template>
  </main>
</template>
<style scoped>
header {
  background: var(--oat);
  padding: 21px var(--edge);
  overflow-wrap: anywhere;
}
header .display {
  font-size: 20px;
  margin-bottom: 6px;
}
.welcome {
  gap: 18px;
  padding-block: 28px;
}
.welcome .icon {
  height: 56px;
  width: 56px;
  color: var(--accent);
  background: var(--paper);
  border-radius: 50%;
}
.heading {
  padding: 20px var(--edge) 0;
}
.heading h2 {
  font-size: 15px;
  font-weight: 500;
}
.badge {
  flex: none;
  color: var(--accent);
  font-size: 12px;
}
.badge.pending {
  color: #92551c;
}
.badge.resolved {
  color: var(--muted);
}
.item b {
  font-size: 16px;
  font-weight: 500;
}
.item p {
  font-size: 14px;
  margin: 8px 0;
  color: #635a53;
}
.log {
  padding: 0 var(--edge) 20px;
}
article {
  margin-top: 20px;
  scroll-margin-top: 60px;
  scroll-margin-bottom: 110px;
}
article p {
  margin-top: 6px;
  padding: 12px 15px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.7;
  max-width: 88%;
  width: fit-content;
  background: var(--oat);
  border-radius: 0 12px 12px;
}
.customer {
  text-align: right;
}
.customer p {
  margin-left: auto;
  text-align: left;
  color: var(--paper);
  background: var(--ink);
  border-radius: 12px 0 12px 12px;
}
.system {
  text-align: center;
}
.system p {
  color: var(--muted);
  margin: auto;
  background: none;
  font-size: 13px;
}
.follow {
  padding: 15px var(--edge);
  border-top: 1px solid var(--rule);
}
input[type='checkbox'] {
  accent-color: var(--ink);
  width: 17px;
  height: 17px;
}
footer .failure {
  margin-bottom: 8px;
}
footer > .button {
  width: 100%;
}
</style>
