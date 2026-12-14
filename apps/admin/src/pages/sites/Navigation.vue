<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { MerchantApi, Profile } from '@weact/api'
import { useRouter } from 'vue-router'
import {
  clearNav,
  clone,
  entry,
  hasChildren,
  kinds,
  parents,
  putNav,
  sorted,
  useSites,
  type Entry,
} from './siteModel'
import Phone from './Phone.vue'
import Picture from './Picture.vue'
const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const { data, ready, busy, error, save, reload, products, image } = useSites(api, profile)
const router = useRouter()
const term = ref(''),
  kind = ref(0),
  form = ref(entry()),
  show = ref(false),
  preview = ref('')
const rows = computed(() => {
  const nav = sorted(data.value.nav)
  const hit = (n: Entry) =>
    (kind.value === 0 || n.type === kind.value) &&
    [n.name, n.english].join(' ').toLowerCase().includes(term.value.trim().toLowerCase())
  return nav
    .filter((n) => !n.parent)
    .flatMap((n) => {
      const children = nav.filter((c) => c.parent === n.id)
      return hit(n) ? [n, ...children] : children.some(hit) ? [n, ...children.filter(hit)] : []
    })
})
function content(n: Entry) {
  if (n.type === 3) return n.url
  if (n.type === 1) return data.value.stories[n.id]?.title
  if (n.products.length) return n.products.length + ' 件商品'
  return ''
}
const hasKids = (id: string) => hasChildren(data.value, id)
const choices = computed(() => parents(data.value, form.value))
const canAdd = (n: Entry) => !n.parent && n.type !== 3 && !content(n)
function edit(n?: Entry, parent?: Entry) {
  form.value = n ? clone(n) : entry('', parent?.type || 1, 0, '', parent?.id)
  show.value = true
  error.value = ''
}
async function commit() {
  const value = clone(form.value)
  if (await save((db) => putNav(db, value))) {
    show.value = false
    ElMessage.success('已保存导航')
  }
}
async function clear(n?: Entry, remove = false) {
  const title = !n ? '删除所有导航' : remove ? '删除导航' : '移除内容'
  const message = !n
    ? '将清除本演示中的全部导航及关联图文，商品移回未分类。该操作无法撤回。'
    : remove
      ? '确定删除「' + n.name + '」？'
      : '移除「' + n.name + '」下的内容？图文会被删除，商品仅解除栏目关联，链接将清空。'
  if (
    !(await ElMessageBox.confirm(message, title, {
      type: 'warning',
      confirmButtonText: title,
      cancelButtonText: '取消',
    })
      .then(() => true)
      .catch(() => false))
  )
    return
  if (
    await save((db) => {
      if (!n) {
        db.nav = []
        db.stories = {}
        return
      }
      clearNav(db, n.id, remove)
    })
  ) {
    preview.value = ''
    ElMessage.success('已更新导航')
  }
}
function view(n: Entry) {
  if (n.type === 3) {
    ElMessage.info(n.url || '链接已清空')
    return
  }
  preview.value = preview.value === n.id ? '' : n.id
}
</script>
<template>
  <section class="we-site">
    <header class="page-head">
      <div class="title">
        <h1>微站导航</h1>
        <p>一级与二级导航 · 排序数字较小的排在前面</p>
      </div>
      <div class="site-line">
        <el-button :loading="busy" @click="reload">刷新</el-button
        ><el-button type="primary" :disabled="!ready" @click="edit()">添加导航</el-button>
      </div>
    </header>
    <p v-if="error && !show" role="alert" class="site-warn">{{ error }}</p>
    <div class="site-grid" v-if="ready">
      <div class="site-card">
        <div class="site-tools">
          <div class="site-line">
            <el-input placeholder="按中文或英文名称查找" clearable v-model="term" /><select
              v-model="kind"
              aria-label="导航类型筛选"
            >
              <option v-for="(t, i) in kinds" :value="i" :key="i">{{ t || '全部类型' }}</option>
            </select>
          </div>
          <el-button link type="primary" @click="router.push('/storefront?theme=3')"
            >二级导航模板</el-button
          >
        </div>
        <div v-for="n in rows" :key="n.id" class="site-chunk" :class="{ nested: n.parent }">
          <span class="index">{{ n.position }}</span>
          <img v-if="n.image" :src="image(n.image)" class="site-thumb" alt="" />
          <div class="site-main">
            <div class="site-line">
              <b>{{ n.name }}</b><el-tag size="small" :type="n.hidden ? 'warning' : 'info'">{{
                n.hidden ? '已停用' : kinds[n.type]
              }}</el-tag
              ><small v-if="n.center">中部显示</small>
            </div>
            <div class="site-muted">
              {{ n.english }}
              {{
                hasKids(n.id)
                  ? data.nav.filter((c) => c.parent === n.id).length + ' 个下级'
                  : content(n) || '暂无内容'
              }}
            </div>
          </div>
          <div class="site-line">
            <el-button
              link
              type="primary"
              @click="view(n)"
              :disabled="n.hidden || !!data.nav.find((p) => p.id === n.parent)?.hidden"
              >预览</el-button
            >
            <el-button link type="primary" @click="edit(n)">编辑</el-button>
            <el-button link type="primary" v-if="canAdd(n)" @click="edit(undefined, n)"
              >添加下级</el-button
            >
            <el-button
              link
              type="primary"
              v-if="!hasKids(n.id) && n.type === 1"
              @click="router.push({ path: '/microsite', query: { article: n.id } })"
              >图文</el-button
            >
            <el-button link v-if="content(n)" :disabled="busy" @click="clear(n)">移除内容</el-button>
            <el-button link type="danger" :disabled="hasKids(n.id) || busy" @click="clear(n, true)"
              >删除</el-button
            >
          </div>
        </div>
        <div v-if="!rows.length" class="site-empty">暂无符合条件的导航</div>
        <div class="site-tools bottom">
          <span class="site-muted"
            >{{ data.nav.filter((n) => !n.parent).length }} 个一级导航 ·
            {{ data.nav.filter((n) => n.parent).length }} 个二级导航</span
          >
          <el-button type="danger" link :disabled="!data.nav.length || busy" @click="clear()"
            >删除所有导航</el-button
          >
        </div>
      </div>
      <div class="site-card">
        <div class="site-tools">
          <h2>微站预览</h2>
          <el-button link @click="preview = ''">回到首页</el-button>
        </div>
        <Phone :data="data" :products="products" :image="image" :start="preview" />
        <p class="site-muted">已停用的栏目不在首页显示。预览仅使用本地内容。</p>
      </div>
    </div>
    <el-dialog
      v-model="show"
      :title="form.id ? '编辑导航' : '添加导航'"
      width="min(600px,95vw)"
      :close-on-click-modal="false"
    >
      <div class="site-two">
        <label class="site-field"
          >类型<select
            aria-label="导航类型"
            v-model="form.type"
            :disabled="!!form.id"
            @change="form.parent = ''"
          >
            <option v-for="(n, i) in kinds.slice(1)" :key="n" :value="i + 1">{{ n }}</option>
          </select></label
        >
        <label class="site-field"
          >上级导航<select
            v-model="form.parent"
            :disabled="!!form.id && hasKids(form.id)"
            aria-label="上级导航"
          >
            <option value="">无 · 作为一级导航</option>
            <option v-for="n in choices" :key="n.id" :value="n.id">{{ n.name }}</option>
          </select></label
        >
        <label class="site-field"
          >导航名称<el-input v-model="form.name" maxlength="50" aria-label="导航名称"
        /></label>
        <label class="site-field">英文名称<el-input v-model="form.english" /></label>
      </div>
      <label class="site-field" v-if="form.type === 3"
        >超链接<el-input v-model="form.url" aria-label="超链接" placeholder="https://"
      /></label>
      <Picture :products="products" label="导航图片（选填）" v-model="form.image" />
      <label class="site-field"
        >分享描述<el-input type="textarea" v-model="form.description" :rows="2"
      /></label>
      <div class="site-two">
        <label class="site-field"
          >同级排序<el-input-number v-model="form.position" :min="0" :precision="0"
        /></label>
        <div>
          <el-switch v-model="form.hidden" active-text="临时停用" /><br /><el-switch
            v-if="!form.parent"
            v-model="form.center"
            active-text="四格主页居中显示"
          />
        </div>
      </div>
      <p class="site-muted">
        只能添加至同类型、未放置内容的一级导航。切换上级和图文等扩展编辑仅在本地模拟。
      </p>
      <p v-if="error" class="site-warn" role="alert">{{ error }}</p>
      <template #footer
        ><div class="site-line">
          <el-button @click="show = false">取消</el-button
          ><el-button type="primary" :loading="busy" @click="commit">保存导航</el-button>
        </div></template
      >
    </el-dialog>
  </section>
</template>
<style scoped>
.nested {
  margin-left: 21px;
  border-left: 2px solid #dfe6f2;
  padding-left: 13px;
}
.index {
  font:
    13px ui-monospace,
    monospace;
  color: #7d8da6;
}
.bottom {
  margin-top: 20px;
  margin-bottom: 0;
}
</style>
