<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { MerchantApi, Profile } from '@weact/api'
import {
  blankArticle,
  duplicate,
  stamp,
  choosePicture,
  references,
  validateArticle,
  useOfficial,
  type Material,
} from './model'
const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const { data, save, busy, ready, error, reload } = useOfficial(props.api, props.profile)
const term = ref(''),
  mode = ref('全部')
const modes = ['全部', '单图文', '多图文']
const shown = computed(() =>
  data.value.materials.filter(
    (m) =>
      (mode.value === '全部' || (m.articles.length === 1 ? '单图文' : '多图文') === mode.value) &&
      m.articles.some((a) => (a.title + a.summary).includes(term.value)),
  ),
)
const draft = ref<Material>(),
  preview = ref<Material>(),
  current = ref(0),
  warning = ref('')
const article = computed(() => draft.value?.articles[current.value])
const multi = computed(() => !!draft.value && draft.value.articles.length > 1)
function edit(m?: Material, amount = 1) {
  warning.value = ''
  current.value = 0
  draft.value = m
    ? duplicate(m)
    : { id: '', time: '', articles: Array.from({ length: amount }, blankArticle) }
}
function reorder(offset: number) {
  const group = draft.value?.articles
  if (!group) return
  const k = current.value,
    n = k + offset
  if (!group[n]) return
  ;[group[k], group[n]] = [group[n], group[k]]
  current.value = n
}
function change(add: boolean) {
  const group = draft.value?.articles
  if (!group || !multi.value) return
  if (add && group.length < 8) {
    group.push(blankArticle())
    current.value = group.length - 1
  }
  if (!add && group.length > 2) {
    group.splice(current.value, 1)
    current.value = Math.min(current.value, group.length - 1)
  }
}
async function submit() {
  if (!draft.value) return
  const row = duplicate(draft.value)
  for (const [index, a] of row.articles.entries()) {
    try {
      validateArticle(a, index)
    } catch (e) {
      current.value = index
      warning.value = (e as Error).message
      return
    }
  }
  const ok = await save((s) => {
    if (!row.articles.length || row.articles.length > 8) throw Error('多图文限 2 至 8 篇')
    if (!row.id && s.materials.length >= 300) throw Error('商家已有 300 组图文')
    row.articles.forEach(validateArticle)
    row.time = stamp()
    if (row.id) {
      const i = s.materials.findIndex((m) => m.id === row.id)
      if (i < 0) throw Error('图文已删除，请刷新后重试')
      s.materials.splice(i, 1, row)
    } else s.materials.unshift({ ...row, id: crypto.randomUUID() })
  })
  if (!ok) {
    warning.value = error.value
    return
  }
  draft.value = undefined
  mode.value = '全部'
  term.value = ''
  ElMessage.success('图文已保存')
}
async function remove(m: Material) {
  if (
    !(await ElMessageBox.confirm('删除图文「' + m.articles[0].title + '」及全部明细？', '删除图文', {
      confirmButtonText: '确认删除',
      cancelButtonText: '取消',
      type: 'warning',
    }).then(
      () => true,
      () => false,
    ))
  )
    return
  if (
    await save((s) => {
      const refs = references(s, m.id)
      if (refs.length) throw Error('图文仍用于' + refs.join('、') + '，请先解除关联')
      s.materials = s.materials.filter((i) => i.id !== m.id)
    })
  )
    ElMessage.success('图文已删除')
}
function selectArticle(index: number) {
  current.value = index
  warning.value = ''
}
</script>
<template>
  <div class="oa">
    <header class="page-head">
      <div>
        <h1>图文素材</h1>
        <p>{{ profile.brand }} · {{ data.materials.length }} 组素材，可用于公众号菜单和自动回复</p>
      </div>
      <div v-if="!draft" class="oa-line">
        <el-button @click="reload()">刷新</el-button
        ><el-button :disabled="!ready" @click="edit(undefined, 2)">新建多图文</el-button
        ><el-button type="primary" :disabled="!ready" @click="edit()">新建单图文</el-button>
      </div>
    </header>
    <p role="alert" v-if="error && !draft" class="oa-error">{{ error }}</p>
    <template v-if="ready">
      <div v-if="draft && article" class="oa-split">
        <aside class="oa-panel">
          <div class="oa-bar">
            <b>{{ multi ? '多图文' : '单图文' }} · {{ draft.articles.length }} 篇</b
            ><el-button @click="preview = duplicate(draft)" link type="primary">整组预览</el-button>
          </div>
          <button
            v-for="(a, i) in draft.articles"
            class="oa-item"
            :key="i"
            :class="{ active: i === current }"
            @click="selectArticle(i)"
          >
            <span>{{ i + 1 }}　{{ a.title || '未填写标题' }}</span
            ><small v-if="i === 0">头条</small>
          </button>
          <div v-if="multi" class="oa-buttons">
            <el-button type="primary" plain :disabled="draft.articles.length >= 8" @click="change(true)"
              >添加文章</el-button
            >
          </div>
          <p class="oa-tip">仅在本机保存。图片使用示例图，或选择不含隐私信息的本地图片。</p>
        </aside>
        <section class="oa-panel">
          <div class="oa-bar">
            <h2>第 {{ current + 1 }} 篇</h2>
            <div class="oa-line" v-if="multi">
              <el-button @click="reorder(-1)" :disabled="current === 0">上移</el-button
              ><el-button @click="reorder(1)" :disabled="current === draft.articles.length - 1"
                >下移</el-button
              ><el-button
                type="danger"
                plain
                @click="change(false)"
                :disabled="draft.articles.length <= 2"
                >移除本篇</el-button
              >
            </div>
          </div>
          <p role="alert" class="oa-error" v-if="warning">{{ warning }}</p>
          <label class="oa-field"
            >图文标题<input maxlength="36" placeholder="标题，最多 36 字" v-model.trim="article.title"
          /></label>
          <div class="oa-twocol">
            <label class="oa-field"
              >封面图<input
                type="file"
                accept="image/png,image/jpeg,image/gif"
                @change="
                  choosePicture($event, (v) => {
                    if (article) article.cover = v
                  })
                "
              /><small>JPG / PNG / GIF，最大 200 KB</small>
            </label>
            <div class="oa-line">
              <el-button @click="article.cover = 'forest'">使用山林封面</el-button
              ><el-button @click="article.cover = 'clay'">使用暖棕封面</el-button
              ><el-button v-if="article.cover" type="danger" link @click="article.cover = ''"
                >移除</el-button
              >
            </div>
          </div>
          <div
            v-if="article.cover"
            class="oa-cover"
            :class="article.cover === 'clay' ? 'clay' : ''"
            style="margin-bottom: 14px"
          >
            <img
              v-if="article.cover.startsWith('data:image/')"
              :src="article.cover"
              alt="上传的封面"
            /><strong>{{ article.title || '封面预览' }}</strong>
          </div>
          <label v-if="!multi" class="oa-field"
            >摘要<textarea
              rows="2"
              maxlength="100"
              v-model="article.summary"
              placeholder="最多 100 字"
            ></textarea>
          </label>
          <label class="oa-field"
            >正文<textarea
              rows="6"
              maxlength="10000"
              v-model="article.content"
              placeholder="正文或外链至少填一项"
            ></textarea
            ><small>{{ article.content.length }} / 10000</small></label
          >
          <label class="oa-field"
            >添加正文图片<input
              type="file"
              accept="image/png,image/jpeg,image/gif"
              @change="choosePicture($event, (v) => article?.images.push(v))"
          /></label>
          <div class="oa-line">
            <button
              v-for="(image, i) in article.images"
              :key="i"
              class="oa-image"
              @click="article.images.splice(i, 1)"
            >
              <img :src="image" alt="正文图片" />移除
            </button>
          </div>
          <div class="oa-twocol">
            <label class="oa-field"
              >外部链接<input v-model.trim="article.link" placeholder="https://" /></label
            ><label class="oa-field"
              >原文链接<input v-model.trim="article.source" placeholder="https://"
            /></label>
          </div>
          <div class="oa-buttons">
            <el-button :disabled="busy" @click="draft = undefined">取消</el-button
            ><el-button type="primary" :loading="busy" @click="submit">保存图文</el-button>
          </div>
        </section>
      </div>
      <template v-else>
        <div class="oa-bar">
          <div class="oa-line">
            <el-button
              v-for="m in modes"
              :key="m"
              :type="mode === m ? 'primary' : 'default'"
              @click="mode = m"
              >{{ m }}</el-button
            >
          </div>
          <input v-model.trim="term" type="search" class="oa-input" placeholder="搜索图文标题或摘要" />
        </div>
        <div class="oa-grid">
          <article v-for="m in shown" :key="m.id" class="oa-panel">
            <div class="oa-bar">
              <small>{{ m.time }}</small><span class="oa-chip">{{
                m.articles.length === 1 ? '单图文' : '多图文 · ' + m.articles.length + ' 篇'
              }}</span>
            </div>
            <div class="oa-cover" :class="m.articles[0].cover === 'clay' ? 'clay' : ''">
              <img
                v-if="m.articles[0].cover.startsWith('data:image/')"
                :src="m.articles[0].cover"
                alt=""
              /><strong>{{ m.articles[0].title }}</strong>
            </div>
            <p v-if="m.articles[0].summary" class="oa-muted" style="margin-top: 10px">
              {{ m.articles[0].summary }}
            </p>
            <p class="oa-sub" v-for="(a, i) in m.articles.slice(1)" :key="i">{{ a.title }}</p>
            <p class="oa-muted" style="margin-top: 8px">
              {{ references(data, m.id).join('、') || '未关联回复或菜单' }}
            </p>
            <div class="oa-buttons">
              <el-button link type="primary" @click="preview = m">预览</el-button
              ><el-button link type="primary" @click="edit(m)">编辑</el-button
              ><el-button link type="danger" @click="remove(m)">删除</el-button>
            </div>
          </article>
        </div>
        <p v-if="!shown.length" class="oa-empty">没有符合条件的图文</p>
      </template>
      <el-dialog :model-value="!!preview" title="图文预览" width="490px" @close="preview = undefined">
        <section class="oa-sub" v-for="(a, i) in preview?.articles" :key="i">
          <div class="oa-cover" :class="a.cover === 'clay' ? 'clay' : ''">
            <img v-if="a.cover.startsWith('data:image/')" :src="a.cover" alt="" /><strong>{{
              a.title || '未填写标题'
            }}</strong>
          </div>
          <p v-if="a.summary" class="oa-muted">{{ a.summary }}</p>
          <p class="oa-preview">{{ a.content }}</p>
          <img
            v-for="(image, index) in a.images"
            :key="index"
            :src="image"
            alt="正文图片"
            style="max-width: 100%"
          />
          <p v-if="a.link">外链　{{ a.link }}</p>
          <p v-if="a.source">原文　{{ a.source }}</p>
        </section></el-dialog
      ></template
    >
  </div>
</template>
<style scoped>
.oa-sub {
  border-top: 1px solid var(--oa-edge);
  padding: 12px 0;
}
.oa-image {
  display: flex;
  align-items: center;
  gap: 6px;
  background: none;
  border: 0;
  color: #af3226;
}
.oa-image img {
  height: 60px;
}
</style>
