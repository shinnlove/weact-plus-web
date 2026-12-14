<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { MerchantApi, Profile } from '@weact/api'
import { useOffice } from '@weact/ui/useOffice'
import {
  seedPromos,
  emptyGame,
  copy,
  phase,
  editable,
  storeGame,
  validateGame,
  textDate,
  games,
  levels,
  type Game,
  type GameKind,
  type Question,
  type Win,
} from './model'
import Picture from './Picture.vue'
import QuestionBank from './QuestionBank.vue'
import Pager from './Pager.vue'
import './promo.css'
const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const { data, save, ready, error, busy, reload } = useOffice(api, profile, 'promos', seedPromos)
const tab = ref<GameKind>(games[0]),
  query = ref(''),
  searchBy = ref<'key' | 'name' | 'brief'>('name')
const opened = ref(false),
  form = ref(emptyGame(games[0])),
  mode = ref<'view' | 'edit' | 'quiz' | 'wins'>('view')
const page = ref(1),
  winPage = ref(1),
  winSearch = ref(''),
  sent = ref('')
const quiz = computed(() => tab.value === games[2])
const current = computed(() =>
  data.value.games.find((g) => g.kind === tab.value && phase(g) === '进行中'),
)
const found = computed(() =>
  data.value.games.filter(
    (g) =>
      g.kind === tab.value && g[searchBy.value].toLowerCase().includes(query.value.trim().toLowerCase()),
  ),
)
const won = (id: string) => data.value.wins.filter((w) => w.gameId === id && !w.deleted)
const wins = computed(() =>
  won(form.value.id).filter(
    (w) =>
      (!sent.value || sent.value === (w.sent ? 'sent' : 'waiting')) &&
      [w.sn, w.name, w.customer, w.phone, w.memberId]
        .join(' ')
        .toLowerCase()
        .includes(winSearch.value.trim().toLowerCase()),
  ),
)
const title = computed(() =>
  mode.value === 'view'
    ? '活动详情'
    : mode.value === 'quiz'
      ? '活动题目'
      : mode.value === 'wins'
        ? '中奖结果'
        : (form.value.id ? '编辑' : '新建') + tab.value,
)
watch(tab, () => {
  query.value = ''
  error.value = ''
  page.value = 1
})
watch([searchBy, query], () => (page.value = 1))
watch([sent, winSearch], () => (winPage.value = 1))
function open(next: typeof mode.value, g?: Game) {
  error.value = ''
  mode.value = next
  form.value = g ? copy(g) : emptyGame(tab.value)
  sent.value = ''
  winSearch.value = ''
  winPage.value = 1
  opened.value = true
}
function selectQuestions() {
  try {
    validateGame(form.value)
    error.value = ''
    mode.value = 'quiz'
  } catch (e) {
    error.value = (e as Error).message
  }
}
async function addQuestion(q: Question) {
  return save((draft) => {
    if (
      !q.title ||
      !q.group ||
      q.options.length < 2 ||
      q.options.length > 6 ||
      q.options.some((o) => !o) ||
      !q.options[q.answer]
    )
      throw Error('题目或选项不完整')
    draft.questions.unshift(copy(q))
  })
}
async function submit() {
  const game = copy(form.value)
  if (quiz.value && !game.questions.length && game.id) {
    if (!(await confirmAction('清空活动题单', '仅清空本场的全部问题，题库保留。'))) return
  }
  if (await save((d) => storeGame(d, game))) {
    opened.value = false
    query.value = ''
    page.value = 1
    ElMessage.success('演示活动已保存')
  }
}
async function confirmAction(title: string, text: string) {
  return !!(await ElMessageBox.confirm(text, title, {
    confirmButtonText: '确认' + title,
    cancelButtonText: '取消',
  }).catch(() => false))
}
async function terminate(g: Game) {
  if (!(await confirmAction('终止', '终止「' + g.name + '」后无法继续参与，保留活动记录。'))) return
  await save((d) => {
    const item = d.games.find((row) => row.id === g.id)
    if (!item || phase(item) !== '进行中') throw Error('只能终止进行中的活动')
    item.ended = true
  })
}
async function handle(record: Win, remove = false) {
  if (
    !(await confirmAction(
      remove ? '删除' : '发奖',
      remove
        ? '删除这条中奖记录？'
        : '为 ' + record.customer + ' 标记已发放「' + record.name + '」？不会实际发货。',
    ))
  )
    return
  await save((d) => {
    const w = d.wins.find(
      (item) => item.gameId === form.value.id && item.sn === record.sn && !item.deleted,
    )
    if (!w) throw Error('记录不存在')
    if (remove) w.deleted = true
    else {
      if (w.sent) throw Error('已经发过奖品')
      w.sent = true
    }
  })
}
</script>
<template>
  <section class="promo-area">
    <div class="toolbar">
      <div>
        <h1>互动插件</h1>
        <p>云总店 · 管理活动、题单和中奖名单，所有发奖操作仅作演示</p>
      </div>
      <div class="pm-inline">
        <el-button :disabled="busy" @click="reload">刷新</el-button>
        <el-button type="primary" :disabled="busy || !ready || !!current" @click="open('edit')"
          >新建{{ tab }}</el-button
        >
      </div>
    </div>
    <section class="pm-block">
      <div class="tabs">
        <button v-for="item in games" :key="item" :aria-pressed="tab === item" @click="tab = item">
          {{ item }}
        </button>
      </div>
      <div v-if="error && !opened" role="alert" class="pm-alert">{{ error }}</div>
      <div v-if="current" class="pm-note">
        「{{ current.name }}」正在进行，结束或终止后可开设同类活动。
      </div>
      <div class="control-bar">
        <select aria-label="搜索条件" v-model="searchBy" class="pm-select">
          <option value="name">活动名称</option>
          <option value="key">关键词</option>
          <option value="brief">活动简介</option>
        </select>
        <input type="search" v-model="query" aria-label="查询活动" placeholder="输入内容筛选活动" />
      </div>
      <div class="pm-cards" v-if="ready">
        <article v-for="g in found.slice((page - 1) * 6, page * 6)" :key="g.id" class="pm-card">
          <div class="banner">
            <div class="bar-end">
              <h3>{{ g.name }}</h3>
              <span class="pm-chip" :class="{ live: phase(g) === '进行中', past: !editable(g) }">{{
                phase(g)
              }}</span>
            </div>
            <img v-if="g.startImage" :src="g.startImage" class="cover" alt="开始图" />
            <p>{{ g.brief || g.description }}</p>
            <b>关键词 · {{ g.key }}</b>
          </div>
          <p>{{ textDate(g.start) }} 至 {{ textDate(g.end) }}</p>
          <div class="field-row" v-if="quiz">
            <span class="pm-chip">{{ g.questions.length }} 道题目</span>
          </div>
          <div class="field-row" v-else>
            <span class="pm-chip">{{ g.prizes.filter((p) => p.name).length }} 个奖项</span
            ><span class="pm-chip">{{ won(g.id).length }} 条中奖记录</span>
            <span class="pm-chip live">{{ won(g.id).filter((w) => !w.sent).length }} 份待发</span>
          </div>
          <div class="pm-inline card-actions">
            <el-button link type="primary" @click="open('view', g)">详情</el-button>
            <el-button v-if="!quiz" type="primary" link @click="open('wins', g)">中奖结果</el-button>
            <template v-if="editable(g)">
              <el-button type="primary" link @click="open('edit', g)">编辑</el-button>
              <el-button v-if="quiz" type="primary" link @click="open('quiz', g)">管理题目</el-button>
              <el-button
                v-if="phase(g) === '进行中'"
                type="danger"
                link
                :disabled="busy"
                @click="terminate(g)"
                >终止</el-button
              >
            </template>
          </div>
        </article>
      </div>
      <p v-if="ready && !found.length" class="pm-blank">没有匹配的活动</p>
      <Pager v-model="page" :total="found.length" :size="6" />
    </section>
    <el-dialog
      v-model="opened"
      :title="title"
      :close-on-click-modal="false"
      width="min(880px,94vw)"
      destroy-on-close
    >
      <section class="promo-area">
        <div v-if="mode !== 'edit'" class="banner">
          <div class="bar-end">
            <h3>{{ form.name }}</h3>
            <span class="pm-chip">{{ form.kind }} · {{ form.key }}</span>
          </div>
          <p>{{ textDate(form.start) }} 至 {{ textDate(form.end) }}</p>
          <p>{{ form.brief }}</p>
          <p v-if="mode === 'view'">{{ form.description }}</p>
        </div>
        <template v-if="mode === 'wins'">
          <div class="control-bar">
            <input
              v-model="winSearch"
              aria-label="查找中奖人"
              type="search"
              placeholder="姓名、SN 码、奖品或电话"
            />
            <select v-model="sent" class="pm-select" aria-label="发奖筛选">
              <option value="">全部记录</option>
              <option value="waiting">待发奖</option>
              <option value="sent">已发奖</option>
            </select>
          </div>
          <div class="table-wrap">
            <table class="pm-table">
              <thead>
                <tr>
                  <th>顾客 / 会员号</th>
                  <th>电话</th>
                  <th>奖次 / 奖品</th>
                  <th>SN 码 / 中奖时间</th>
                  <th>领取</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="w in wins.slice((winPage - 1) * 8, winPage * 8)" :key="w.sn">
                  <td>
                    {{ w.customer }}<small>{{ w.memberId }}</small>
                  </td>
                  <td>{{ w.phone }}</td>
                  <td>
                    {{ w.level }}<small>{{ w.name }}</small>
                  </td>
                  <td>
                    {{ w.sn }}<small>{{ textDate(w.at) }}</small>
                  </td>
                  <td>{{ w.received ? '已领取' : '未领取' }}</td>
                  <td>
                    <div class="pm-inline">
                      <span v-if="w.sent" class="pm-chip live">已发奖</span
                      ><el-button v-else link type="primary" :disabled="busy" @click="handle(w)"
                        >发奖</el-button
                      >
                      <el-button type="danger" link :disabled="busy" @click="handle(w, true)"
                        >删除</el-button
                      >
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="!wins.length" class="pm-blank">没有匹配的中奖记录</p>
          <Pager :total="wins.length" :size="8" v-model="winPage" />
        </template>
        <template v-if="mode === 'view'">
          <div class="pm-inline">
            <img class="cover" v-if="form.startImage" :src="form.startImage" alt="开始图片" /><img
              class="cover"
              v-if="form.endImage"
              :src="form.endImage"
              alt="结束图片"
            />
          </div>
          <div class="pm-fields" v-if="!quiz">
            <h3 class="wide">奖品设置</h3>
            <div v-for="(prize, i) in form.prizes" v-show="prize.name" :key="i">
              <span class="pm-chip">{{ levels[i] }}</span> {{ prize.name }} × {{ prize.count }}
            </div>
            <p class="wide">
              预计 {{ form.participants }} 人 · 每人{{ form.daily ? '每日' : '总计' }}
              {{ form.attempts }} 次 · {{ form.hide ? '隐藏' : '显示' }}奖品数量 · 关注后{{
                form.follow ? '' : '不'
              }}弹出
            </p>
            <p class="wide pm-break">
              兑奖说明 · {{ form.tip }}<br />重复抽奖 · {{ form.repeat }}<br />结束提示 ·
              {{ form.endTitle }} {{ form.endMessage }}
            </p>
          </div>
        </template>
        <div v-if="mode === 'edit'" class="pm-fields">
          <label class="pm-field">活动名称<input v-model.trim="form.name" /></label>
          <label class="pm-field">关键词<input v-model.trim="form.key" /></label>
          <label class="pm-field">开始时间<input type="datetime-local" v-model="form.start" /></label>
          <label class="pm-field">结束时间<input type="datetime-local" v-model="form.end" /></label>
          <label class="pm-field">活动简介<textarea v-model.trim="form.brief"></textarea></label>
          <label class="pm-field">活动详情<textarea v-model.trim="form.description"></textarea></label>
          <Picture v-model="form.startImage" :label="quiz ? '活动背景图（必填）' : '开始图片'" />
          <template v-if="!quiz">
            <Picture v-model="form.endImage" label="结束图片" />
            <h3 class="wide">兑奖及结束提示</h3>
            <label class="pm-field"
              >兑奖信息 · {{ form.tip.length }} / 100<input
                v-model.trim="form.tip"
                maxlength="100"
                aria-label="兑奖信息"
            /></label>
            <label class="pm-field">重复抽奖回复<input v-model.trim="form.repeat" /></label>
            <label class="pm-field">活动结束标题<input v-model.trim="form.endTitle" /></label>
            <label class="pm-field">活动结束说明<input v-model.trim="form.endMessage" /></label>
            <h3 class="wide">奖品与抽奖限制</h3>
            <div class="field-row" v-for="(item, i) in form.prizes" :key="i">
              <label class="pm-field"
                >{{ levels[i] }}奖品<input v-model.trim="item.name" :placeholder="i ? '选填' : '必填'"
              /></label>
              <label class="pm-field"
                >{{ levels[i] }}数量<input v-model.number="item.count" type="number" min="0"
              /></label>
            </div>
            <label class="pm-field"
              >预计活动人数<input v-model.number="form.participants" type="number" min="1"
            /></label>
            <label class="pm-field"
              >每人最多抽奖次数<select class="pm-select" v-model="form.attempts">
                <option v-for="i in 5" :key="i" :value="i">{{ i }} 次</option>
              </select></label
            >
            <div class="pm-inline wide">
              <label class="pm-tick"><input type="checkbox" v-model="form.hide" />不显示奖品数量</label>
              <label class="pm-tick"><input type="checkbox" v-model="form.daily" />每天可抽奖</label>
              <label class="pm-tick"
                ><input type="checkbox" v-model="form.follow" />关注后即弹出本活动</label
              >
            </div>
          </template>
        </div>
        <QuestionBank
          v-if="quiz && (mode === 'quiz' || mode === 'view')"
          v-model="form.questions"
          :questions="data.questions"
          :busy="busy"
          :add="addQuestion"
          :readonly="mode === 'view'"
        />
        <div v-if="error && opened" role="alert" class="pm-alert">{{ error }}</div>
        <div class="pm-foot pm-inline">
          <el-button :disabled="busy" @click="opened = false">{{
            mode === 'view' || mode === 'wins' ? '返回活动列表' : '取消'
          }}</el-button>
          <el-button v-if="mode === 'quiz'" :disabled="busy" @click="mode = 'edit'">活动资料</el-button>
          <el-button v-if="mode === 'edit' && quiz" type="primary" @click="selectQuestions"
            >下一步，选择题目</el-button
          >
          <el-button
            v-else-if="mode === 'edit' || mode === 'quiz'"
            type="primary"
            :loading="busy"
            @click="submit"
            >保存活动</el-button
          >
        </div>
      </section>
    </el-dialog>
  </section>
</template>
