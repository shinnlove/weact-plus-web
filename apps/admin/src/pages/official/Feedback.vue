<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { MerchantApi, Profile, FeedbackQuestion, FeedbackReply } from '@weact/api'
import './official.css'
const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const writable = profile.permissions.includes('support:reply')
const desk = api.feedback
const rows = ref<FeedbackQuestion[]>([]),
  replies = ref<FeedbackReply[]>([])
const active = ref<FeedbackQuestion>()
const page = ref(1),
  count = ref(0),
  cursor = ref(1),
  replyTotal = ref(0),
  trace = ref(false)
const term = ref(''),
  field = ref('question_content'),
  sort = ref('question_time'),
  direction = ref('desc')
const draft = ref(''),
  warning = ref(''),
  busy = ref(false)
const format = (value: string | number) =>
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
    warning.value = e instanceof Error ? e.message : '读取咨询失败'
  } finally {
    busy.value = false
  }
}
async function load(p = page.value): Promise<void> {
  const data = await desk.list(p, field.value, term.value.trim(), sort.value, direction.value)
  if (!data.rows.length && p > 1) return load(Math.max(1, Math.ceil(data.total / 10)))
  rows.value = data.rows
  count.value = data.total
  page.value = p
}
function refresh(p = page.value) {
  return run(() => load(p))
}
async function details(q: FeedbackQuestion, full: boolean, p = 1): Promise<void> {
  const result = full ? await desk.trace(q.question_id, p) : await desk.replies(q.question_id)
  if (!Array.isArray(result) && !result.rows.length && p > 1)
    return details(q, full, Math.max(1, Math.ceil(result.total / 10)))
  replies.value = Array.isArray(result) ? result.slice(0, 5) : result.rows
  replyTotal.value = Array.isArray(result) ? result.length : result.total
  cursor.value = p
  active.value = q
  trace.value = full
}
function open(q: FeedbackQuestion, full: boolean) {
  draft.value = ''
  return run(() => details(q, full))
}
function send(q: FeedbackQuestion) {
  if (!draft.value.trim()) {
    warning.value = '请填写答复内容'
    return
  }
  return run(async () => {
    const reply = await desk.reply(q.question_id, draft.value.trim())
    if (reply.status !== 1) throw Error('回复未保存')
    q.is_solved = reply.is_solved
    draft.value = ''
    ElMessage.success('答复已保存')
    await load()
    await details(q, true, Math.ceil((replyTotal.value + 1) / 10))
  })
}
async function remove(q: FeedbackQuestion, r?: FeedbackReply) {
  if (
    !(await ElMessageBox.confirm(
      r ? '删除这条对话后，解决状态按最后一条保留的发言更新。' : '确认删除此问题及其对话？',
      '确认操作',
      { confirmButtonText: '确认删除', cancelButtonText: '取消', type: 'warning' },
    ).then(
      () => true,
      () => false,
    ))
  )
    return
  return run(async () => {
    if (r) await desk.removeReply(r.reply_id)
    else await desk.removeQuestion(q.question_id)
    active.value = undefined
    await load()
    const changed = rows.value.find((x) => x.question_id === q.question_id)
    if (r && changed) await details(changed, true, cursor.value)
    ElMessage.success('已删除')
  })
}
function all() {
  field.value = 'question_content'
  term.value = ''
  sort.value = 'question_time'
  direction.value = 'desc'
  return refresh(1)
}
onMounted(() => {
  void refresh()
})
function toggleSort() {
  direction.value = direction.value === 'desc' ? 'asc' : 'desc'
  void refresh(1)
}
function closeDetail() {
  active.value = undefined
  warning.value = ''
}
</script>
<template>
  <section class="oa" style="margin-bottom: 20px">
    <div class="oa-panel">
      <div class="oa-bar">
        <div>
          <h2>顾客提问 · {{ count }}</h2>
          <small>回复后标记已解决。顾客追问后，问题重新进入待解决。</small>
        </div>
        <div class="oa-line">
          <RouterLink v-if="profile.permissions.includes('office:official')" to="/official?tab=text"
            >公众号自动回复</RouterLink
          ><el-button @click="refresh()" :loading="busy">刷新提问</el-button>
        </div>
      </div>
      <div class="oa-bar">
        <form class="oa-line" @submit.prevent="refresh(1)">
          <select v-model="field" @change="term = ''" aria-label="咨询查询字段">
            <option value="question_content">问题内容</option>
            <option value="question_type">问题分类</option>
            <option value="question_author">提问人</option>
            <option value="question_title">标题</option>
            <option value="is_solved">是否解决</option>
            <option value="keyword">关键字</option>
          </select>
          <select v-if="field === 'is_solved'" v-model="term" aria-label="是否解决">
            <option value="">全部状态</option>
            <option value="0">待解决</option>
            <option value="1">已解决</option>
          </select>
          <input
            v-else
            v-model="term"
            class="oa-input"
            :placeholder="field === 'question_type' ? '普通分类输入 -1' : '查找顾客提问'"
          />
          <el-button type="primary" native-type="submit" :disabled="busy">搜索提问</el-button
          ><el-button @click="all">所有问题</el-button>
        </form>
        <div class="oa-line">
          <select v-model="sort" aria-label="提问排序" @change="refresh(1)">
            <option value="question_time">提问时间</option>
            <option value="question_author">提问人</option>
            <option value="is_solved">解决状态</option>
            <option value="urgency_degree">紧急程度</option>
          </select>
          <el-button @click="toggleSort">{{ direction === 'desc' ? '降序' : '升序' }}</el-button>
        </div>
      </div>
      <p v-if="warning && !active" role="alert" class="oa-error">{{ warning }}</p>
      <div class="oa-list">
        <table>
          <thead>
            <tr>
              <th>提问人</th>
              <th>问题内容</th>
              <th>分类 / 程度</th>
              <th>提问时间</th>
              <th>是否解决</th>
              <th>处理</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="q in rows" :key="q.question_id">
              <td>{{ q.question_author }}</td>
              <td class="oa-copy">
                <strong v-if="q.question_title">{{ q.question_title }}<br /></strong
                >{{ q.question_content }}
              </td>
              <td>
                {{ q.question_type === -1 ? '普通分类' : '其他分类' }} ·
                {{ q.urgency_degree ? '紧急' : '普通' }}
              </td>
              <td>{{ format(q.question_time) }}</td>
              <td>
                <el-tag :type="q.is_solved ? 'success' : 'warning'">{{
                  q.is_solved ? '已解决' : '待解决'
                }}</el-tag>
              </td>
              <td>
                <el-button link type="primary" @click="open(q, false)">问题详情</el-button
                ><el-button link type="primary" @click="open(q, true)">客服追踪</el-button
                ><el-button v-if="writable" link type="danger" @click="remove(q)">删除问题</el-button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="oa-empty" v-if="!rows.length && !busy">暂无顾客提问</p>
      <div v-if="count > 10" class="oa-buttons">
        <el-pagination
          layout="prev, pager, next"
          :disabled="busy"
          :total="count"
          :current-page="page"
          @current-change="refresh"
        />
      </div>
    </div>
    <el-dialog
      :model-value="!!active"
      :title="trace ? '客服追踪' : '问题详情'"
      width="660px"
      @close="closeDetail"
    >
      <template v-if="active">
        <div class="oa-shade">
          <div class="oa-bar">
            <b>{{ active.question_author }} · {{ format(active.question_time) }}</b
            ><small>{{ active.is_solved ? '已解决' : '待解决' }}</small>
          </div>
          {{ active.question_content }}
        </div>
        <div class="oa-bar" style="margin-top: 12px">
          <b>对话记录 · {{ replyTotal }}</b
          ><el-button v-if="!trace" link type="primary" @click="run(() => details(active!, true))"
            >展开全部回复</el-button
          >
        </div>
        <div class="feedback-log" aria-label="提问对话">
          <div v-for="r in replies" :key="r.reply_id" class="feedback-entry">
            <div class="oa-bar">
              <small
                >{{ r.replier_name }} → {{ r.be_replied_person_name }} ·
                {{ format(r.reply_time) }}</small
              >
              <el-button v-if="writable && trace" link type="danger" @click="remove(active, r)"
                >删除回复</el-button
              >
            </div>
            {{ r.reply_content }}
          </div>
          <p v-if="!replyTotal" class="oa-empty">尚无答复</p>
        </div>
        <el-pagination
          v-if="trace && replyTotal > 10"
          small
          layout="prev, pager, next"
          :total="replyTotal"
          :disabled="busy"
          :current-page="cursor"
          @current-change="(p: number) => run(() => details(active!, true, p))"
        />
        <label v-if="writable" class="oa-field" style="margin-top: 12px"
          >答复顾客<textarea
            v-model="draft"
            maxlength="511"
            rows="3"
            placeholder="请在此输入对顾客提问的回复"
          ></textarea
          ><small>{{ draft.length }} / 511</small></label
        >
        <p v-if="warning" role="alert" class="oa-error">{{ warning }}</p>
      </template>
      <template #footer
        ><el-button @click="active = undefined">返回列表</el-button
        ><el-button v-if="writable && active" type="primary" :loading="busy" @click="send(active)"
          >确定回复</el-button
        ></template
      >
    </el-dialog>
  </section>
</template>
<style scoped>
.feedback-log {
  max-height: 32vh;
  overflow: auto;
}
.feedback-entry {
  padding: 10px 0;
  border-bottom: 1px solid #e1e9ef;
  white-space: pre-line;
}
.feedback-entry .oa-bar {
  margin-bottom: 3px;
}
</style>
