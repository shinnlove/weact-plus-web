<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useRoute, useRouter } from 'vue-router'
import type { MerchantApi, Profile } from '@weact/api'
import {
  useSites,
  clone,
  sorted,
  articleTarget,
  hasChildren,
  validURL,
  type Article,
  type Slide,
  type Block,
} from './siteModel'
import Picture from './Picture.vue'
import Phone from './Phone.vue'
const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const { data, ready, busy, error, reload, save, products, image } = useSites(api, profile)
const router = useRouter(),
  route = useRoute()
const tab = ref(0),
  visible = ref(false),
  term = ref(''),
  articleFor = ref('')
const article = ref<Article>({ title: '', blocks: [] })
const draft = ref<Slide>({ id: '', image: '', url: '', note: '', created: 0 })
const filtered = computed(() =>
  data.value.slides.filter((s) =>
    (s.note + ' ' + s.url).toLowerCase().includes(term.value.trim().toLowerCase()),
  ),
)
const leaves = computed(() =>
  sorted(data.value.nav.filter((n) => n.type === 1 && !hasChildren(data.value, n.id))),
)
const paths = computed(() =>
  leaves.value.map((n) => ({
    id: n.id,
    name: [data.value.nav.find((r) => r.id === n.parent)?.name, n.name].filter(Boolean).join(' / '),
  })),
)
const stored = computed(() => data.value.stories[articleFor.value])
const preview = computed(() => (!visible.value ? data.value : { ...data.value, slides: [draft.value] }))
function loadArticle(id: string) {
  articleFor.value = id
  article.value = clone(data.value.stories[id] || { title: '', blocks: [{ kind: 'p', text: '' }] })
}
watch(
  [ready, () => route.query.article],
  () => {
    if (!ready.value) return
    const selected = String(route.query.article || '')
    if (selected) tab.value = 1
    loadArticle(paths.value.find((n) => n.id === selected)?.id || paths.value[0]?.id || '')
  },
  { immediate: true },
)
function edit(s?: Slide) {
  draft.value = s ? clone(s) : { id: '', image: '', url: '', note: '', created: 0 }
  visible.value = true
  error.value = ''
}
async function confirmSlide() {
  const item = clone(draft.value)
  if (
    await save((db) => {
      if (!item.image) throw Error('请先选择轮播图片')
      item.url = item.url.trim() || '#'
      if (item.url !== '#' && !validURL(item.url))
        throw Error('请填写以 http 或 https 开头的完整链接，或留空。')
      if (item.note.length > 300) throw Error('备注不能超过 300 字')
      if (!item.id) db.slides.unshift({ ...item, id: crypto.randomUUID(), created: Date.now() })
      else {
        const row = db.slides.find((s) => s.id === item.id)
        if (!row) throw Error('轮播图已删除。')
        Object.assign(row, item)
      }
    })
  ) {
    visible.value = false
    term.value = ''
    ElMessage.success('已保存轮播图')
  }
}
function append(kind: Block['kind']) {
  article.value.blocks.push({ kind, text: '' })
}
function move(i: number, delta: number) {
  const rows = article.value.blocks
  if (i + delta >= 0 && i + delta < rows.length) rows.splice(i + delta, 0, ...rows.splice(i, 1))
}
async function saveArticle() {
  const id = articleFor.value,
    item = clone(article.value)
  if (
    await save((db) => {
      articleTarget(db, id)
      item.title = item.title.trim()
      if (!item.title || item.title.length > 50) throw Error('请填写 50 字以内的标题。')
      if (item.blocks.some((b) => b.kind === 'image' && !b.text))
        throw Error('请为图片段落选择图片，或删除空图片段落。')
      db.stories[id] = item
    })
  ) {
    loadArticle(id)
    ElMessage.success('图文已保存至演示微站')
  }
}
async function remove(s?: Slide) {
  const id = articleFor.value
  if (
    !(await ElMessageBox.confirm(
      s ? '将从微官网首页删除这张轮播图。' : '将删除当前图文，导航仍会保留。',
      '确认删除',
      { type: 'warning', cancelButtonText: '取消', confirmButtonText: '删除' },
    )
      .then(() => true)
      .catch(() => false))
  )
    return
  if (
    await save((db) => {
      if (s) {
        if (!db.slides.some((r) => r.id === s.id)) throw Error('轮播图已删除。')
        db.slides = db.slides.filter((r) => r.id !== s.id)
      } else {
        articleTarget(db, id)
        if (!db.stories[id]) throw Error('图文已删除。')
        delete db.stories[id]
      }
    })
  ) {
    if (!s) loadArticle(id)
    ElMessage.success('已删除')
  }
}
async function refresh() {
  const current = articleFor.value
  if (await reload())
    loadArticle(paths.value.find((n) => n.id === current)?.id || paths.value[0]?.id || '')
}
</script>
<template>
  <section class="we-site">
    <header class="page-head">
      <div class="title">
        <h1>微官网管理</h1>
        <p>轮播图与栏目图文 · 数据仅保存到本地演示</p>
      </div>
      <div class="site-line">
        <el-button :loading="busy" @click="refresh">刷新</el-button
        ><el-button @click="router.push('/storefront?theme=' + (tab === 1 ? 4 : 2))">{{
          tab === 1 ? '信息详情模板' : '微官网首页模板'
        }}</el-button>
      </div>
    </header>
    <p v-if="error && !visible" class="site-warn" role="alert">{{ error }}</p>
    <div v-if="ready" class="site-grid">
      <div class="site-card">
        <div class="site-tabs">
          <button
            v-for="(t, i) in ['轮播图', '栏目图文']"
            :key="t"
            :aria-pressed="tab === i"
            @click="tab = i"
          >
            {{ t }}
          </button>
        </div>
        <template v-if="tab === 0">
          <div class="site-tools">
            <el-input v-model="term" placeholder="搜索备注或链接" clearable /><el-button
              type="primary"
              @click="edit()"
              >添加轮播图</el-button
            >
          </div>
          <p class="site-muted">新图排在前面。点击预览中的圆点切换图片，点击图片查看目标链接。</p>
          <div v-for="s in filtered" :key="s.id" class="site-chunk">
            <img class="site-thumb wide" :src="image(s.image)" alt="" />
            <div class="site-main">
              <b>{{ s.note || '无备注' }}</b>
              <div class="site-muted">{{ s.url === '#' ? '不跳转' : s.url }}</div>
              <small>{{ new Date(s.created).toLocaleDateString('zh-CN') }}</small>
            </div>
            <div class="site-line">
              <el-button link type="primary" @click="edit(s)">编辑</el-button
              ><el-button link type="danger" :disabled="busy" @click="remove(s)">删除</el-button>
            </div>
          </div>
          <div v-if="!filtered.length" class="site-empty">暂无符合条件的轮播图</div>
        </template>
        <template v-else>
          <div class="site-tools">
            <h2>信息类末级导航</h2>
            <el-button link type="primary" @click="router.push('/navigation')">管理导航</el-button>
          </div>
          <template v-if="paths.length">
            <label class="site-field"
              >发布栏目
              <select
                aria-label="发布栏目"
                :value="articleFor"
                @change="loadArticle(($event.target as HTMLSelectElement).value)"
              >
                <option v-for="n in paths" :key="n.id" :value="n.id">
                  {{ n.name }} · {{ data.stories[n.id] ? '已有图文' : '待添加' }}
                </option>
              </select>
            </label>
            <p class="site-muted">每个栏目保留一篇图文。切换栏目之前请先保存修改。</p>
            <label class="site-field"
              >图文标题<el-input
                aria-label="图文标题"
                v-model="article.title"
                maxlength="50"
                show-word-limit
            /></label>
            <div class="site-box" v-for="(b, i) in article.blocks" :key="i + '-' + b.kind">
              <div class="site-tools">
                <b
                  >{{ i + 1 }} ·
                  {{ b.kind === 'image' ? '图片' : b.kind === 'h' ? '分标题' : '正文' }}</b
                >
                <div class="site-line">
                  <el-button link type="primary" :disabled="i === 0" @click="move(i, -1)">上移</el-button
                  ><el-button
                    link
                    type="primary"
                    :disabled="i === article.blocks.length - 1"
                    @click="move(i, 1)"
                    >下移</el-button
                  ><el-button link type="danger" @click="article.blocks.splice(i, 1)"
                    >删除段落</el-button
                  >
                </div>
              </div>
              <Picture
                v-if="b.kind === 'image'"
                v-model="b.text"
                label="选择图片"
                :products="products"
              />
              <el-input
                v-else
                v-model="b.text"
                :type="b.kind === 'h' ? 'text' : 'textarea'"
                :aria-label="'段落' + (i + 1)"
                :autosize="{ minRows: 3, maxRows: 12 }"
              />
            </div>
            <div class="site-tools">
              <div class="site-line">
                <el-button @click="append('p')">＋ 正文</el-button
                ><el-button @click="append('h')">＋ 分标题</el-button
                ><el-button @click="append('image')">＋ 图片</el-button>
              </div>
            </div>
            <div class="site-line">
              <el-button type="primary" :loading="busy" @click="saveArticle">保存图文</el-button>
              <el-button @click="loadArticle(articleFor)">放弃更改</el-button>
              <el-button type="danger" link v-if="stored" :disabled="busy" @click="remove()"
                >删除图文</el-button
              >
            </div>
          </template>
          <div v-else class="site-empty">请先创建没有下级的信息导航</div>
        </template>
      </div>
      <div class="site-card">
        <div class="site-tools">
          <h2>{{ tab === 1 ? '图文预览' : '首页预览' }}</h2>
          <span class="site-muted">{{ tab === 1 ? '编辑中' : '本地演示' }}</span>
        </div>
        <Phone
          :key="tab"
          :data="preview"
          :products="products"
          :image="image"
          :focus="tab === 1 ? 4 : 2"
          :article="tab === 1 && articleFor ? article : undefined"
        />
      </div>
    </div>
    <el-dialog
      v-model="visible"
      :title="draft.id ? '编辑轮播图' : '添加轮播图'"
      width="min(550px,95vw)"
      :close-on-click-modal="false"
    >
      <Picture :products="products" label="轮播图片" v-model="draft.image" />
      <img v-if="draft.image" class="slide-example" :src="image(draft.image)" alt="轮播图片预览" />
      <label class="site-field"
        >跳转地址<el-input
          v-model="draft.url"
          placeholder="留空不跳转，或填写完整网址"
          aria-label="跳转地址"
      /></label>
      <label class="site-field"
        >备注<el-input
          v-model="draft.note"
          type="textarea"
          maxlength="300"
          show-word-limit
          aria-label="轮播图备注"
      /></label>
      <p v-if="error" class="site-warn" role="alert">{{ error }}</p>
      <template #footer
        ><div class="site-line">
          <el-button @click="visible = false">取消</el-button
          ><el-button type="primary" :loading="busy" @click="confirmSlide">保存轮播图</el-button>
        </div></template
      >
    </el-dialog>
  </section>
</template>
<style scoped>
.slide-example {
  width: 100%;
  height: 168px;
  object-fit: cover;
  border-radius: 10px;
  margin-bottom: 12px;
}
small {
  color: #63718a;
}
</style>
