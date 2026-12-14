<script setup lang="ts">
import { ref, computed } from 'vue'
import type { Question } from './model'
const props = defineProps<{
  questions: Question[]
  readonly?: boolean
  busy: boolean
  add: (q: Question) => Promise<boolean>
}>()
const ids = defineModel<string[]>({ required: true })
const creating = ref(false),
  keyword = ref(''),
  group = ref(''),
  error = ref('')
const blank = (): Question => ({
  title: '',
  group: '',
  id: '',
  answer: 0,
  options: ['', ''],
  reason: '',
})
const row = ref(blank())
const letters = 'ABCDEF'
const groups = computed(() => Array.from(new Set(props.questions.map((q) => q.group))))
const bank = computed(() =>
  props.questions.filter(
    (q) => (!group.value || q.group === group.value) && q.title.includes(keyword.value.trim()),
  ),
)
const selected = computed(() =>
  ids.value.map((id) => props.questions.find((q) => q.id === id)).filter((q): q is Question => !!q),
)
async function save() {
  const q = row.value
  if (!q.title || !q.group || q.options.some((o) => !o) || !q.options[q.answer]) {
    error.value = '请填写题组、题目、全部选项并选择正确答案'
    return
  }
  const next = { ...q, id: crypto.randomUUID() }
  if (await props.add(next)) {
    ids.value = [...ids.value, next.id]
    row.value = blank()
    creating.value = false
    keyword.value = ''
    group.value = ''
  }
}
</script>
<template>
  <div>
    <div class="bar-end">
      <h3>活动题单 · {{ selected.length }} 题</h3>
      <div class="pm-inline" v-if="!readonly">
        <el-button :disabled="!ids.length || busy" @click="ids = []">清空题单</el-button>
        <el-button
          type="primary"
          plain
          :disabled="busy"
          @click="
            () => {
              creating = !creating
              error = ''
            }
          "
          >{{ creating ? '收起录题' : '新增题目' }}</el-button
        >
      </div>
    </div>
    <p v-if="!readonly">按勾选顺序加入题单。移除或清空只改变本场活动，保存后生效。</p>
    <div v-for="(q, index) of selected" :key="q.id" class="pm-card" style="margin: 10px 0">
      <div class="bar-end">
        <b>{{ index + 1 }}. {{ q.title }}</b
        ><el-button v-if="!readonly" link type="danger" @click="ids = ids.filter((id) => id !== q.id)"
          >移除题目</el-button
        >
      </div>
      <div class="field-row">
        <span
          class="pm-chip"
          :class="{ live: i === q.answer, past: i !== q.answer }"
          v-for="(option, i) of q.options"
          :key="i"
          >{{ letters[i] }}. {{ option }} {{ i === q.answer ? '✓' : '' }}</span
        >
      </div>
      <p v-if="q.reason">解析 · {{ q.reason }}</p>
    </div>
    <p v-if="!selected.length" class="pm-note">还没有选题</p>
    <template v-if="!readonly">
      <div v-if="creating" class="banner pm-fields">
        <label class="pm-field"
          >题组<input aria-label="题组" v-model.trim="row.group" list="pm-question-groups" /><datalist
            id="pm-question-groups"
          >
            <option v-for="name in groups" :key="name">{{ name }}</option>
          </datalist></label
        >
        <label class="pm-field">题目<input v-model.trim="row.title" /></label>
        <div class="bar-end wide">
          <b>选项与正确答案</b>
          <div class="pm-inline">
            <el-button :disabled="row.options.length === 6" @click="row.options.push('')"
              >增加选项</el-button
            >
            <el-button
              :disabled="row.options.length === 2"
              @click="
                () => {
                  row.options.pop()
                  if (row.answer >= row.options.length) row.answer = 0
                }
              "
              >减少选项</el-button
            >
          </div>
        </div>
        <div class="pm-inline" v-for="(_, i) in row.options" :key="i">
          <label class="pm-tick"
            ><input type="radio" :value="i" v-model="row.answer" />{{ letters[i] }}</label
          >
          <input
            style="flex: 1 1 100px"
            :aria-label="'选项' + letters[i]"
            v-model.trim="row.options[i]"
          />
        </div>
        <label class="pm-field wide">答案解析<textarea v-model.trim="row.reason"></textarea></label>
        <div v-if="error" class="pm-alert wide" role="alert">{{ error }}</div>
        <div class="wide">
          <el-button type="primary" :loading="busy" @click="save">保存到题库并选用</el-button>
          <p>新题立即保存在演示题库中，取消活动不会删除该题。</p>
        </div>
      </div>
      <div class="control-bar" style="margin-top: 16px">
        <h3>我的题库</h3>
        <select class="pm-select" v-model="group" aria-label="按题组筛选">
          <option value="">全部题组</option>
          <option v-for="name in groups" :key="name">{{ name }}</option>
        </select>
        <input v-model.trim="keyword" type="search" aria-label="搜索题目" placeholder="搜索题目" />
      </div>
      <div class="table-wrap">
        <table class="pm-table">
          <thead>
            <tr>
              <th>选取</th>
              <th>题组</th>
              <th>题目</th>
              <th>正确答案</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="q in bank" :key="q.id">
              <td>
                <input type="checkbox" :aria-label="'选择题目' + q.title" :value="q.id" v-model="ids" />
              </td>
              <td class="pm-break">{{ q.group }}</td>
              <td class="pm-break">{{ q.title }}</td>
              <td>{{ letters[q.answer] }}. {{ q.options[q.answer] }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="pm-blank" v-if="!bank.length">没有匹配的题目</p>
    </template>
  </div>
</template>
