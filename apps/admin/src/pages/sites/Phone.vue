<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Product } from '@weact/api'
import { sorted, type Sites, type Article, type Entry } from './siteModel'
const props = defineProps<{
  data: Sites
  products: Product[]
  image: (key: string) => string | undefined
  focus?: number
  selection?: number[]
  article?: Article
  start?: string
}>()
const theme = computed(() => props.selection || props.data.template)
const path = ref(''),
  offset = ref(0),
  target = ref(''),
  full = ref<Product>()
const slide = computed(() => props.data.slides[offset.value] || props.data.slides[0])
const visible = computed(() => sorted(props.data.nav.filter((n) => !n.hidden)))
const branch = computed(() => visible.value.find((n) => n.id === path.value))
const article = computed(() => props.article || props.data.stories[path.value])
const nodes = computed(() => visible.value.filter((n) => n.parent === path.value))
const items = computed(() =>
  props.products
    .filter((p) => p.active && (!path.value || branch.value?.products.includes(p.id)))
    .slice(0, 6),
)
const kind = computed(() => {
  if (full.value) return 7
  if (article.value) return 4
  if (branch.value) return nodes.value.length ? 3 : 1
  return props.focus ?? 2
})
function home() {
  path.value = ''
  target.value = ''
  full.value = undefined
  if (props.focus === 3)
    path.value = visible.value.find((n) => visible.value.some((c) => c.parent === n.id))?.id || ''
}
function follow(node: Entry) {
  if (node.type === 3) {
    target.value = node.url || '链接已移除'
    return
  }
  target.value = ''
  path.value = node.id
}
watch(
  [() => props.focus, () => props.start, () => props.data],
  () => {
    home()
    if (props.start) path.value = props.start
    offset.value = 0
  },
  { immediate: true },
)
</script>
<template>
  <div class="site-mobile">
    <div class="site-bar"><span>9:41</span><span>● ● ●</span></div>
    <header>
      <button v-if="path || target || full" class="site-back" aria-label="返回预览首页" @click="home">
        ‹
      </button>
      素 川 &nbsp; SU CHUAN
    </header>
    <div class="site-display" :class="{ outlined: theme[6] }">
      <div class="notice" v-if="target">
        链接预览 · 不跳转<br />{{ target }}<button @click="target = ''">关闭</button>
      </div>
      <template v-if="kind === 7 && full">
        <img class="cover" :src="full.image" alt="" />
        <h3>{{ full.name }}</h3>
        <b>¥ {{ full.price }}</b>
        <p>{{ full.description }}</p>
      </template>
      <article v-else-if="kind === 4" :class="{ paper: theme[4] }">
        <template v-if="article">
          <h3>{{ article.title || '未填写标题' }}</h3>
          <template v-for="(b, i) in article.blocks" :key="i"
            ><img v-if="b.kind === 'image' && b.text" :src="image(b.text)" alt="" />
            <h4 v-else-if="b.kind === 'h'">{{ b.text }}</h4>
            <p v-else>{{ b.text }}</p></template
          >
        </template>
        <p v-else>当前没有图文</p>
      </article>
      <template v-else-if="kind === 2 || kind === 3 || kind === 5">
        <template v-if="kind === 2 && slide">
          <button class="banner" @click="target = slide.url === '#' ? '当前图片未设置链接' : slide.url">
            <img :src="image(slide.image)" :alt="slide.note" />
          </button>
          <div class="dots">
            <button
              v-for="(s, i) in data.slides"
              :key="s.id"
              :aria-label="'第' + (i + 1) + '张轮播图'"
              :aria-pressed="i === offset"
              @click="offset = i"
            ></button>
          </div>
        </template>
        <h3 v-if="branch">{{ branch.name }}</h3>
        <div
          :class="[
            'choices',
            { tiles: (kind === 2 && !theme[2]) || (kind === 3 && theme[3]), bubble: theme[5] },
          ]"
        >
          <button v-for="n in nodes" :key="n.id" @click="follow(n)">
            <img v-if="n.image" :src="image(n.image)" alt="" /><i v-else>{{ n.name.slice(0, 1) }}</i>
            <span
              >{{ n.name }}<small>{{ n.english }}</small></span
            >
          </button>
        </div>
        <p v-if="!nodes.length">暂无显示中的导航</p>
      </template>
      <template v-else>
        <template v-if="kind === 6">
          <img class="cover" :src="items[0]?.image" alt="" />
          <h3>{{ items[0]?.name }}</h3>
          <button class="cta" @click="full = items[0]">查看商品</button>
        </template>
        <template v-else-if="branch?.type === 1"
          ><h3>{{ branch.name }}</h3>
          <p>尚未发布图文</p></template
        >
        <template v-else>
          <button
            v-if="kind === 0 && items[0]"
            class="hero"
            :class="{ compact: theme[0] }"
            @click="full = items[0]"
          >
            <img :src="items[0].image" alt="" /><span>冬日<br />衣橱<small>WINTER</small></span>
          </button>
          <h3>{{ branch?.name || '本季精选' }}</h3>
          <div class="goods" :class="{ rows: kind === 1 && theme[1] }">
            <button v-for="p in items" :key="p.id" @click="full = p">
              <img :src="p.image" alt="" /><span
                >{{ p.name }}<strong>¥ {{ p.price }}</strong></span
              >
            </button>
          </div>
          <p v-if="!items.length">暂无展示内容</p>
        </template>
      </template>
    </div>
    <div class="handle"></div>
  </div>
</template>
<style scoped>
.site-mobile {
  width: 100%;
  max-width: 305px;
  position: sticky;
  top: 12px;
  margin: auto;
  color: #2c3731;
  background: #faf9f5;
  border: 6px solid #273331;
  box-shadow: 0 15px 28px #12252919;
  border-radius: 30px;
  overflow: hidden;
  font-size: 14px;
}
.site-mobile button {
  border: 0;
  padding: 0;
  background: none;
  color: inherit;
  cursor: pointer;
  border-radius: 0;
  font-size: inherit;
  font-family: inherit;
}
.site-mobile button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.site-mobile header,
.site-bar {
  background: white;
  text-align: center;
  padding: 12px;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 1px;
}
.site-mobile header {
  position: relative;
}
.site-bar {
  display: flex;
  justify-content: space-between;
  font-size: 10px;
  padding: 10px 19px 0;
}
.site-mobile .site-back {
  position: absolute;
  font-size: 24px;
  left: 12px;
  top: 3px;
  width: 28px;
}
.site-display {
  height: 430px;
  overflow: auto;
  overflow-wrap: anywhere;
  scrollbar-width: thin;
  line-height: 1.6;
  text-align: center;
}
.handle {
  height: 4px;
  width: 80px;
  background: #293634;
  border-radius: 8px;
  margin: 9px auto;
}
.site-mobile img {
  display: block;
  object-fit: cover;
  width: 100%;
}
.site-mobile h3 {
  font-size: 17px;
  margin: 14px 8px;
}
.site-mobile p {
  margin: 10px 12px;
  font-size: 13px;
  text-align: left;
  color: #58635b;
  white-space: pre-wrap;
}
.site-mobile .paper {
  margin: 14px 10px;
  background: white;
  padding: 10px;
  border-radius: 14px;
}
.site-mobile .cover {
  height: 265px;
}
.site-mobile .banner {
  display: block;
  width: 100%;
}
.banner img {
  height: 180px;
}
.site-mobile .dots {
  display: flex;
  gap: 6px;
  justify-content: center;
  margin: 11px 0;
}
.dots button {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #d1d3cb;
}
.dots button[aria-pressed='true'] {
  background: #385246;
}
.choices {
  padding: 9px;
}
.choices button {
  width: 100%;
  min-height: 60px;
  padding: 11px;
  display: flex;
  align-items: center;
  gap: 10px;
  text-align: left;
  background: white;
  border-bottom: 1px solid #eee;
}
.choices.bubble button {
  margin-bottom: 8px;
  border-radius: 14px;
}
.choices i,
.choices img {
  display: grid;
  place-items: center;
  width: 37px;
  height: 37px;
  font-size: 18px;
  border-radius: 50%;
  background: #eef1e7;
  color: #496450;
  font-family: serif;
  font-style: normal;
}
.choices button:nth-child(even) i {
  background: #f6ecdf;
  color: #907041;
}
.choices small,
.hero small {
  display: block;
  font-size: 9px;
  letter-spacing: 0.08em;
  opacity: 0.7;
}
.choices.tiles {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
}
.tiles button {
  font-size: 12px;
  flex-direction: column;
  gap: 5px;
  padding: 12px 1px;
  text-align: center;
}
.site-mobile .notice {
  position: sticky;
  top: 0;
  background: #e4eedf;
  color: #385246;
  padding: 15px;
  font-size: 13px;
  z-index: 1;
}
.notice button {
  display: block;
  margin: 8px auto;
  color: #284b38;
  text-decoration: underline;
}
.site-mobile .cta {
  background: #224335;
  border: 1px solid #224335;
  color: white;
  padding: 10px 30px;
  border-radius: 23px;
}
.outlined .cta {
  background: transparent;
  color: #224335;
}
.site-mobile .hero {
  position: relative;
  display: block;
  width: 100%;
  background: #e2dacb;
}
.hero img {
  height: 224px;
}
.hero span {
  position: absolute;
  top: 20px;
  left: 14px;
  background: #fbfbf3df;
  font-size: 23px;
  font-family: serif;
  letter-spacing: 3px;
  padding: 10px;
}
.hero.compact {
  display: flex;
  align-items: center;
  justify-content: space-around;
  padding: 8px;
}
.hero.compact img {
  height: 126px;
  width: 50%;
}
.hero.compact span {
  position: static;
  background: none;
}
.goods {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  padding: 0 10px 12px;
}
.goods img {
  height: 134px;
}
.goods button {
  text-align: left;
  font-size: 12px;
}
.goods strong {
  display: block;
}
.goods.rows {
  grid-template-columns: 1fr;
}
.rows button {
  display: flex;
  align-items: center;
  gap: 14px;
}
.rows img {
  width: 77px;
  height: 86px;
}
</style>
