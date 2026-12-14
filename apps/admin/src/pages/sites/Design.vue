<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import type { MerchantApi, Profile } from '@weact/api'
import { themes, useSites, type Article } from './siteModel'
import Phone from './Phone.vue'
const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const { ready, busy, data, error, save, products, image, reload } = useSites(api, profile)
const route = useRoute(),
  router = useRouter()
const index = ref(0),
  selection = ref(0)
const areas = ['微商城', '微商城', '微官网', '微官网', '图文', '界面', '界面']
const captions = [
  ['全宽主视觉，精选商品排列在海报下方', '缩短海报高度，封面与标题并排，首屏可看更多商品'],
  ['商品图片并排陈列', '左图右文，突出品名和价格'],
  ['轮播图下方分列展示一级导航', '按顺序列出一级导航，显示中英文名'],
  ['逐行展示二级栏目', '二级栏目按图标平铺'],
  ['图片贴合屏幕边缘，正文保持边距', '图文居中，保留外层背景和内边距'],
  ['用细线区分相邻项目', '每项保留独立的圆角和间距'],
  ['深色填充，浅色文字', '浅色底，深色边框和文字'],
]
const changed = computed(() => selection.value !== data.value.template[index.value])
const preview = computed(() =>
  data.value.template.map((v, i) => (i === index.value ? selection.value : v)),
)
const sample = computed<Article | undefined>(() =>
  index.value === 4 ? Object.values(data.value.stories)[0] : undefined,
)
watch(
  () => route.query.theme,
  (value) => {
    const n = Number(value)
    if (Number.isInteger(n) && n >= 0 && n < themes.length) index.value = n
  },
  { immediate: true },
)
function reset() {
  selection.value = data.value.template[index.value]
}
watch([index, data], reset, { immediate: true, flush: 'sync' })
async function confirm() {
  const i = index.value,
    v = selection.value
  if (
    await save((db) => {
      if (!themes[i] || ![0, 1].includes(v)) throw Error('请选择本栏目对应的模板')
      db.template[i] = v
    })
  )
    ElMessage.success('已保存' + themes[i][0] + '的演示模板')
}
</script>
<template>
  <section class="we-site">
    <header class="page-head">
      <div class="title">
        <h1>商城陈列与模板</h1>
        <p>微商城、微官网及界面效果 · 选择后可在右侧试览</p>
      </div>
      <el-button :loading="busy" @click="reload">刷新</el-button>
    </header>
    <p role="alert" class="site-warn" v-if="error">{{ error }}</p>
    <div v-if="ready" class="site-grid">
      <div>
        <div class="site-card">
          <div class="site-tabs">
            <button v-for="(t, i) in themes" :key="i" :aria-pressed="index === i" @click="index = i">
              {{ t[0] }}
            </button>
          </div>
          <div class="site-tools">
            <h2>{{ areas[index] }} · {{ themes[index][0] }}</h2>
            <el-tag type="success">已保存 {{ themes[index][1 + data.template[index]] }}</el-tag>
          </div>
          <div class="site-options">
            <button
              v-for="(label, k) in themes[index].slice(1)"
              :key="label"
              :aria-pressed="selection === k"
              @click="selection = k"
            >
              <div class="layout" :class="'shape-' + index + '-' + k">
                <i v-for="n in index === 6 ? 1 : index === 4 ? 3 : 6" :key="n"></i>
              </div>
              <b>{{ label }}</b>
              <div class="site-muted">{{ captions[index][k] }}</div>
            </button>
          </div>
          <div class="site-line actions">
            <el-button type="primary" :disabled="!changed" :loading="busy" @click="confirm"
              >保存模板</el-button
            >
            <el-button :disabled="!changed || busy" @click="reset">放弃更改</el-button>
          </div>
          <p class="site-muted">
            本地演示使用虚构模板名和样式。每项独立保存，切换前请保存更改。不会修改线上商城。
          </p>
        </div>
        <div class="site-card">
          <h3>已保存的陈列方案</h3>
          <button
            class="site-outline record"
            v-for="(t, i) in themes"
            :key="i"
            :aria-pressed="index === i"
            @click="index = i"
          >
            <span>{{ t[0] }}</span
            ><span>{{ t[data.template[i] + 1] }} ›</span>
          </button>
        </div>
      </div>
      <div class="site-card">
        <div class="site-tools">
          <h2>手机预览</h2>
          <span class="site-muted">{{ changed ? '未保存' : '当前选择' }}</span>
        </div>
        <Phone
          :key="index"
          :data="data"
          :products="products"
          :image="image"
          :focus="index"
          :selection="preview"
          :article="sample"
        />
        <p class="site-muted">点击预览中的图片和栏目可查看详情。</p>
        <el-button v-if="[2, 4].includes(index)" link type="primary" @click="router.push('/microsite')"
          >管理轮播图和图文</el-button
        >
        <el-button v-if="[3, 5].includes(index)" link type="primary" @click="router.push('/navigation')"
          >管理导航</el-button
        >
      </div>
    </div>
  </section>
</template>
<style scoped>
.actions {
  margin: 20px 0 10px;
}
.record {
  display: flex;
  justify-content: space-between;
  gap: 10px;
}
.layout {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
  background: #f6f4ee;
  border-radius: 8px;
  margin-bottom: 14px;
  padding: 14px 22%;
  height: 142px;
  overflow: hidden;
}
.layout i {
  display: block;
  min-height: 10px;
  background: #c6cec4;
  border-radius: 4px;
}
.layout i:nth-child(even) {
  background: #d7cebc;
}
:is(.shape-0-0, .shape-0-1, .shape-2-0, .shape-2-1, .shape-4-0, .shape-4-1) i:first-child {
  grid-column: 1/-1;
  background: #aebead;
  min-height: 44px;
}
.shape-0-1 i:first-child {
  min-height: 22px;
}
.shape-2-0,
.shape-3-1 {
  grid-template-columns: repeat(3, 1fr);
}
.shape-1-1,
.shape-2-1,
.shape-3-0,
.shape-4-0,
.shape-4-1,
.shape-5-0,
.shape-5-1,
.shape-6-0,
.shape-6-1 {
  grid-template-columns: 1fr;
}
.shape-4-1 {
  padding: 23px 26%;
}
.shape-5-0 i {
  border-radius: 0;
}
.shape-5-1 i {
  border-radius: 12px;
}
.shape-6-0 i,
.shape-6-1 i {
  align-self: center;
  height: 29px;
  border: 2px solid #485c51;
  border-radius: 19px;
  background: #485c51;
}
.shape-6-1 i {
  background: none;
}
</style>
