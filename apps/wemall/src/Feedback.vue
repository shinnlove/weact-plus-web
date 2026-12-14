<script setup lang="ts">
import { ref, onMounted } from 'vue'
import type { FeedbackQuestion, FeedbackDetail } from '@weact/api'
import { api } from './shop'
import { errorText } from './format'

const rows = ref<FeedbackQuestion[]>([]),
  active = ref<FeedbackDetail>()
const page = ref(1),
  total = ref(0),
  feedback = ref(''),
  follow = ref(''),
  warning = ref(''),
  busy = ref(false)
const clock = (value: number | string) =>
  new Date(typeof value === 'number' && value < 1e11 ? value * 1000 : value).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
  })
async function run(work: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  warning.value = ''
  try {
    await work()
  } catch (e) {
    warning.value = errorText(e)
  } finally {
    busy.value = false
  }
}
async function load(p = page.value) {
  const result = await api.feedback.list(p)
  rows.value = result.rows
  total.value = result.total
  page.value = p
}
async function detail(id: string) {
  active.value = await api.feedback.detail(id)
}
function refresh() {
  return run(async () => {
    if (active.value) await detail(active.value.question.question_id)
    await load()
  })
}
function ask() {
  if (!feedback.value.trim()) {
    warning.value = '请填写您要提交的问题'
    return
  }
  return run(async () => {
    const result = await api.feedback.ask(feedback.value.trim())
    if (!result.status || !result.question_id) throw Error(result.msg)
    feedback.value = ''
    await detail(result.question_id)
    await load(1)
  })
}
function send() {
  const id = active.value?.question.question_id
  if (!id || !follow.value.trim()) {
    warning.value = '请填写追问内容'
    return
  }
  return run(async () => {
    await api.feedback.follow(id, follow.value.trim())
    follow.value = ''
    await detail(id)
    await load()
  })
}
onMounted(() => {
  void refresh()
})
function backToList() {
  active.value = undefined
  follow.value = ''
  warning.value = ''
  void refresh()
}
</script>
<template>
  <section class="panel feedback">
    <div class="split">
      <h2>{{ active ? '问题详情' : '向商家提问' }}</h2>
      <button class="reload" :disabled="busy" @click="refresh">刷新提问</button>
    </div>
    <template v-if="active">
      <div class="question">
        <div class="split muted">
          <time>{{ clock(active.question.question_time) }}</time><strong>{{
            active.question.is_solved ? '已解决' : '待解决'
          }}</strong>
        </div>
        {{ active.question.question_content }}
      </div>
      <div
        v-for="m in active.rows"
        class="entry"
        :key="m.reply_id"
        :class="{ own: m.replier_id === active.question.question_author_id }"
      >
        <small>{{ m.replier_name }} · {{ clock(m.reply_time) }}</small>
        <p>{{ m.reply_content }}</p>
      </div>
      <form
        v-if="active.rows.some((m) => m.replier_id === active?.question.e_id)"
        @submit.prevent="send"
      >
        <textarea
          rows="3"
          maxlength="511"
          aria-label="补充追问"
          v-model="follow"
          placeholder="还想了解什么？"
        ></textarea>
        <button type="submit" class="button" :disabled="busy">提交追问</button>
      </form>
      <p v-else class="muted">请等待客服首次答复，收到回复后可以继续追问。</p>
      <button class="reload" @click="backToList" :disabled="busy">返回我的提问</button>
    </template>
    <template v-else>
      <form @submit.prevent="ask">
        <textarea
          rows="3"
          maxlength="511"
          v-model="feedback"
          aria-label="提问内容"
          placeholder="请输入要反馈的问题，请勿填写密码或支付信息"
        ></textarea>
        <div class="split">
          <small class="muted">{{ feedback.length }} / 511</small
          ><button class="button" type="submit" :disabled="busy">提交问题</button>
        </div>
      </form>
      <div v-if="total" class="split">
        <b>我的提问</b><small class="muted">{{ total }} 条</small>
      </div>
      <button
        class="question"
        v-for="q in rows"
        :key="q.question_id"
        @click="run(() => detail(q.question_id))"
      >
        <div class="split muted">
          <time>{{ clock(q.question_time) }}</time><strong>{{
            q.is_solved ? '已解决' : '待解决'
          }}</strong>
        </div>
        {{ q.question_content }}
      </button>
      <div class="split" v-if="total > 10">
        <button :disabled="page === 1 || busy" @click="run(() => load(page - 1))">上一页</button
        ><small>第 {{ page }} 页</small
        ><button :disabled="page * 10 >= total || busy" @click="run(() => load(page + 1))">
          下一页
        </button>
      </div>
    </template>
    <p role="alert" v-if="warning" class="warning">{{ warning }}</p>
  </section>
</template>
<style scoped>
.feedback {
  display: grid;
  gap: 14px;
  padding: 18px;
  margin: 12px 0;
  overflow-wrap: anywhere;
  line-height: 1.6;
  font-size: 14px;
}
.feedback h2 {
  font-size: 17px;
  margin: 0;
}
.feedback form {
  display: grid;
  gap: 9px;
}
.feedback textarea {
  box-sizing: border-box;
  width: 100%;
  padding: 12px;
  font: inherit;
  color: inherit;
  border: 1px solid #dcdedc;
  border-radius: 11px;
  resize: vertical;
}
.feedback .button {
  height: 40px;
  padding: 0 16px;
  min-width: 116px;
}
.reload {
  color: #316653;
  font-weight: 600;
}
.question,
.entry p {
  display: block;
  border-radius: 10px;
  text-align: left;
  background: #f6f4ee;
  white-space: pre-wrap;
  padding: 12px;
  color: inherit;
  font-size: 14px;
}
.entry p {
  background: #e7f1ed;
  margin: 6px 0 0;
}
.entry.own p {
  background: #f6f4ee;
}
.feedback .muted,
.entry small {
  color: #70726e;
  font-size: 12px;
}
.question > .split {
  margin-bottom: 4px;
}
.question strong {
  color: #91572e;
}
.warning {
  color: #ae301d;
}
</style>
